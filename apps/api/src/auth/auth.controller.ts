import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Patch,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { AuthUser } from "@rcic/shared";
import { AuthService } from "./auth.service";
import type { AccessClaims } from "./auth.service";
import { CurrentUser } from "./current-user.decorator";
import {
  ChangePasswordDto,
  GuestDto,
  LoginDto,
  RefreshDto,
  RegisterDto,
  UpdateProfileDto,
} from "./dto";
import { Public } from "./public.decorator";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // Abuse target #1 — throttled hardest.
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post("guest")
  guest(@Body() dto: GuestDto) {
    return this.auth.createGuest(dto.username.trim());
  }

  /**
   * If the caller already has a guest session, their bearer token upgrades that
   * account instead of creating a second one — otherwise the rooms and uploads
   * they made as a guest would be stranded behind an identity they can no
   * longer sign in as.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post("register")
  register(
    @Body() dto: RegisterDto,
    @Headers("authorization") authorization?: string,
  ) {
    return this.auth.register({
      email: dto.email,
      username: dto.username.trim(),
      password: dto.password,
      guestUserId: this.subjectOf(authorization),
    });
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(200)
  @Post("login")
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @HttpCode(200)
  @Post("refresh")
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Public()
  @HttpCode(204)
  @Post("logout")
  async logout(@Body() dto: RefreshDto): Promise<void> {
    await this.auth.logout(dto.refreshToken);
  }

  @Get("me")
  me(@CurrentUser() user: AccessClaims): Promise<AuthUser> {
    return this.auth.me(user.sub);
  }

  @Patch("me")
  updateProfile(
    @Body() dto: UpdateProfileDto,
    @CurrentUser() user: AccessClaims,
  ): Promise<AuthUser> {
    return this.auth.updateProfile(user.sub, {
      username: dto.username?.trim(),
      color: dto.color,
    });
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @HttpCode(204)
  @Post("me/password")
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AccessClaims,
  ): Promise<void> {
    await this.auth.changePassword(
      user.sub,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  /** Best-effort read of the bearer subject; an invalid token is simply absent. */
  private subjectOf(authorization?: string): string | undefined {
    if (!authorization?.startsWith("Bearer ")) return undefined;
    try {
      return this.auth.verifyAccess(authorization.slice(7)).sub;
    } catch {
      return undefined;
    }
  }
}
