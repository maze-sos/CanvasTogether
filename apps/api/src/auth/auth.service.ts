import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { prisma } from "@rcic/db";
import type { AuthResponse, AuthUser } from "@rcic/shared";
import { USER_COLORS } from "@rcic/shared";
import * as bcrypt from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import * as jwt from "jsonwebtoken";
import { env } from "../env";

const ACCESS_TTL_SECONDS = 60 * 60; // 1h
const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30d
const BCRYPT_ROUNDS = 11;

export interface AccessClaims {
  sub: string;
  username: string;
  color: string;
}

interface UserRow {
  id: string;
  username: string;
  color: string;
  email: string | null;
  isGuest: boolean;
}

const USER_FIELDS = {
  id: true,
  username: true,
  color: true,
  email: true,
  isGuest: true,
} as const;

function toAuthUser(user: UserRow): AuthUser {
  return {
    id: user.id,
    username: user.username,
    color: user.color,
    email: user.email,
    isGuest: user.isGuest,
  };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

@Injectable()
export class AuthService {
  // --- registration & login ------------------------------------------------

  async createGuest(username: string): Promise<AuthResponse> {
    const color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
    const user = await prisma.user.create({
      data: { username, color, isGuest: true },
      select: USER_FIELDS,
    });
    return this.issueFor(user);
  }

  /**
   * Registration, optionally upgrading the caller's existing guest account.
   *
   * Upgrading in place matters: a guest may already have created rooms and
   * uploaded assets, and those rows point at their user id. Creating a second
   * account would silently orphan all of it behind an identity they can no
   * longer reach.
   */
  async register(input: {
    email: string;
    username: string;
    password: string;
    guestUserId?: string;
  }): Promise<AuthResponse> {
    const email = input.email.toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing)
      throw new ConflictException("That email is already registered");

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

    const guest = input.guestUserId
      ? await prisma.user.findUnique({
          where: { id: input.guestUserId },
          select: { id: true, isGuest: true },
        })
      : null;

    if (guest?.isGuest) {
      const upgraded = await prisma.user.update({
        where: { id: guest.id },
        data: {
          email,
          passwordHash,
          username: input.username,
          isGuest: false,
        },
        select: USER_FIELDS,
      });
      return this.issueFor(upgraded);
    }

    const color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        username: input.username,
        color,
        isGuest: false,
      },
      select: USER_FIELDS,
    });
    return this.issueFor(user);
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { ...USER_FIELDS, passwordHash: true },
    });

    // Compare against a dummy hash when the account doesn't exist so the
    // response time doesn't reveal which emails are registered.
    const hash =
      user?.passwordHash ??
      "$2a$11$0000000000000000000000000000000000000000000000000000";
    const ok = await bcrypt.compare(password, hash);
    if (!user?.passwordHash || !ok) {
      throw new UnauthorizedException("Incorrect email or password");
    }
    return this.issueFor(user);
  }

  // --- profile -------------------------------------------------------------

  async me(userId: string): Promise<AuthUser> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: USER_FIELDS,
    });
    if (!user) throw new UnauthorizedException("Account no longer exists");
    return toAuthUser(user);
  }

  async updateProfile(
    userId: string,
    patch: { username?: string; color?: string },
  ): Promise<AuthUser> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(patch.username ? { username: patch.username } : {}),
        ...(patch.color ? { color: patch.color } : {}),
      },
      select: USER_FIELDS,
    });
    return toAuthUser(user);
  }

  /**
   * Changing a password revokes every other session — the usual reason people
   * change one is that they think someone else has it.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!user?.passwordHash) {
      throw new BadRequestException("This account has no password set");
    }
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new UnauthorizedException("Current password is incorrect");
    }
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(newPassword, BCRYPT_ROUNDS) },
    });
    await this.revokeAllSessions(userId);
  }

  // --- tokens --------------------------------------------------------------

  /**
   * Rotating refresh with reuse detection.
   *
   * Each refresh token is a row keyed by its own `jti`, storing only a hash.
   * Spending one revokes it and records the successor. Presenting a token that
   * was already spent therefore means a copy leaked — the honest holder and the
   * attacker cannot both have it — so the entire family is revoked and both are
   * forced to log in again. Previously any refresh token stayed valid for its
   * full 30 days no matter how many times it was used or by whom.
   */
  async refresh(refreshToken: string): Promise<AuthResponse> {
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedException("Invalid refresh token");
    }
    if (
      payload.type !== "refresh" ||
      typeof payload.sub !== "string" ||
      typeof payload.jti !== "string"
    ) {
      throw new UnauthorizedException("Invalid refresh token");
    }

    const stored = await prisma.refreshToken.findUnique({
      where: { id: payload.jti },
    });
    if (!stored || stored.tokenHash !== hashToken(refreshToken)) {
      throw new UnauthorizedException("Invalid refresh token");
    }
    if (stored.revokedAt) {
      await this.revokeAllSessions(stored.userId);
      throw new UnauthorizedException(
        "This session was already refreshed elsewhere — please sign in again",
      );
    }
    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException("Refresh token expired");
    }

    const user = await prisma.user.findUnique({
      where: { id: stored.userId },
      select: USER_FIELDS,
    });
    if (!user) throw new UnauthorizedException("Account no longer exists");

    const issued = await this.issueSession(user);
    const result = await prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedById: issued.refreshTokenId },
    });

    if (result.count === 0) {
      // Clean up the unused session we just generated
      await prisma.refreshToken.update({
        where: { id: issued.refreshTokenId },
        data: { revokedAt: new Date() },
      }).catch(() => undefined);
      throw new UnauthorizedException(
        "A concurrent refresh request is already processing — please retry",
      );
    }
    return issued.response;
  }

  async logout(refreshToken: string): Promise<void> {
    try {
      const payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
      if (typeof payload.jti !== "string") return;
      await prisma.refreshToken.updateMany({
        where: { id: payload.jti, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {
      // An invalid token is already unusable; logging out is idempotent.
    }
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  verifyAccess(token: string): AccessClaims {
    try {
      const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
      if (typeof payload.sub !== "string") throw new Error("bad sub");
      // Refresh tokens are signed with a different secret, so this is belt and
      // braces — but if the two secrets were ever configured the same, a 30-day
      // refresh token would otherwise pass as an access token.
      if (payload.type) throw new Error("wrong token type");
      return {
        sub: payload.sub,
        username: payload.username as string,
        color: payload.color as string,
      };
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }
  }

  private async issueFor(user: UserRow): Promise<AuthResponse> {
    return (await this.issueSession(user)).response;
  }

  private async issueSession(
    user: UserRow,
  ): Promise<{ response: AuthResponse; refreshTokenId: string }> {
    const accessToken = jwt.sign(
      { sub: user.id, username: user.username, color: user.color },
      env.JWT_ACCESS_SECRET,
      { expiresIn: ACCESS_TTL_SECONDS, algorithm: "HS256" },
    );

    const jti = randomBytes(16).toString("hex");
    const refreshToken = jwt.sign(
      { sub: user.id, type: "refresh", jti },
      env.JWT_REFRESH_SECRET,
      { expiresIn: REFRESH_TTL_SECONDS, algorithm: "HS256" },
    );
    await prisma.refreshToken.create({
      data: {
        id: jti,
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
      },
    });

    const response: AuthResponse = {
      accessToken,
      refreshToken,
      user: toAuthUser(user),
    };
    return { response, refreshTokenId: jti };
  }
}
