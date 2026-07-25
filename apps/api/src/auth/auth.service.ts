import { Injectable, UnauthorizedException } from "@nestjs/common";
import { prisma } from "@rcic/db";
import type { AuthResponse, AuthUser } from "@rcic/shared";
import { USER_COLORS } from "@rcic/shared";
import * as jwt from "jsonwebtoken";
import { env } from "../env";

const ACCESS_TTL = "1h";
const REFRESH_TTL = "30d";

export interface AccessClaims {
  sub: string;
  username: string;
  color: string;
}

@Injectable()
export class AuthService {
  async createGuest(username: string): Promise<AuthResponse> {
    const color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
    const user = await prisma.user.create({
      data: { username, color, isGuest: true },
    });
    return this.issueFor({
      id: user.id,
      username: user.username,
      color: user.color,
    });
  }

  async refresh(refreshToken: string): Promise<AuthResponse> {
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedException("Invalid refresh token");
    }
    if (payload.type !== "refresh" || typeof payload.sub !== "string") {
      throw new UnauthorizedException("Invalid refresh token");
    }
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) throw new UnauthorizedException("User no longer exists");
    return this.issueFor({
      id: user.id,
      username: user.username,
      color: user.color,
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

  private issueFor(user: AuthUser): AuthResponse {
    const accessToken = jwt.sign(
      { sub: user.id, username: user.username, color: user.color },
      env.JWT_ACCESS_SECRET,
      { expiresIn: ACCESS_TTL },
    );
    const refreshToken = jwt.sign(
      { sub: user.id, type: "refresh" },
      env.JWT_REFRESH_SECRET,
      {
        expiresIn: REFRESH_TTL,
      },
    );
    return { accessToken, refreshToken, user };
  }
}
