import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AuthService } from "./auth.service";
// Value imports: the DTO classes must exist at runtime for ValidationPipe.
import { GuestDto, RefreshDto } from "./dto";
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

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @HttpCode(200)
  @Post("refresh")
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }
}
