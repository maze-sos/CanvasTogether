import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import type { AccessClaims } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import type { RedisService } from "../redis/redis.service";
import type { CreateRoomDto } from "./dto";
import type { RoomsService } from "./rooms.service";

@Controller("rooms")
export class RoomsController {
  constructor(
    private readonly rooms: RoomsService,
    private readonly redis: RedisService,
  ) {}

  @Post()
  async create(
    @Body() dto: CreateRoomDto,
    @CurrentUser() user: AccessClaims,
    @Headers("idempotency-key") idemKey?: string,
  ) {
    // Client retries (flaky network) must not create duplicate rooms.
    if (idemKey) {
      const cacheKey = `idem:room:${user.sub}:${idemKey}`;
      const existing = await this.redis.idempotent(cacheKey, "pending", 3600);
      if (existing === "pending") {
        // A concurrent request with the same key is mid-flight — wait for its
        // result instead of creating a duplicate room.
        const settled = await this.redis.awaitPending(cacheKey);
        if (settled) return JSON.parse(settled);
        // Holder never published (crashed?) — fall through and create.
      } else if (existing) {
        return JSON.parse(existing);
      }
      const room = await this.rooms.create(dto.name.trim(), user.sub);
      await this.redis.client
        .set(cacheKey, JSON.stringify(room), "EX", 3600)
        .catch(() => undefined);
      return room;
    }
    return this.rooms.create(dto.name.trim(), user.sub);
  }

  @Get(":slug")
  get(@Param("slug") slug: string) {
    return this.rooms.getBySlug(slug);
  }

  @Get(":slug/history")
  history(@Param("slug") slug: string, @Query("cursor") cursor?: string) {
    return this.rooms.history(slug, cursor);
  }
}
