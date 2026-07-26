import {
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Logger,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { RoomResponse } from "@rcic/shared";
import type { AccessClaims } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import { RedisService } from "../redis/redis.service";
import { CreateRoomDto } from "./dto";
import { RoomsService } from "./rooms.service";

const IDEM_TTL_SECONDS = 3600;

@Controller("rooms")
export class RoomsController {
  private readonly logger = new Logger(RoomsController.name);

  constructor(
    private readonly rooms: RoomsService,
    private readonly redis: RedisService,
  ) {}

  @Post()
  async create(
    @Body() dto: CreateRoomDto,
    @CurrentUser() user: AccessClaims,
    @Headers("idempotency-key") idemKey?: string,
  ): Promise<RoomResponse> {
    const name = dto.name.trim();
    if (!idemKey) return this.rooms.create(name, user.sub);

    const cacheKey = `idem:room:${user.sub}:${idemKey}`;
    const claim = await this.redis.claim(cacheKey, "pending", IDEM_TTL_SECONDS);

    if (claim.state === "unavailable") {
      // Explicit degraded mode: without Redis there is nowhere to record the
      // key, so a client retry can duplicate. Better than refusing to create
      // rooms at all, but it is a real gap and should be visible in the logs.
      this.logger.warn("creating room without idempotency (Redis unavailable)");
      return this.rooms.create(name, user.sub);
    }

    if (claim.state === "existing") {
      if (claim.value !== "pending") return JSON.parse(claim.value);
      // A concurrent request with the same key is still working. Wait for its
      // result; if it doesn't publish in time, tell the client to retry rather
      // than creating a second room — which is what this code used to do.
      const settled = await this.redis.awaitPending(cacheKey);
      if (settled) return JSON.parse(settled);
      throw new ConflictException(
        "A room creation with this Idempotency-Key is still in progress — retry shortly",
      );
    }

    const room = await this.rooms.create(name, user.sub);
    await this.redis.client
      .set(cacheKey, JSON.stringify(room), "EX", IDEM_TTL_SECONDS)
      .catch(() => undefined);
    return room;
  }

  @Get(":slug")
  get(
    @Param("slug") slug: string,
    @CurrentUser() user: AccessClaims,
    @Query("share") shareToken?: string,
  ) {
    return this.rooms.getBySlug(slug, user.sub, shareToken);
  }

  // Each page carries up to HISTORY_PAGE_SIZE base64 Yjs updates, so this is the
  // heaviest read in the API — throttled well below the global default.
  @Get(":slug/history")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  history(
    @Param("slug") slug: string,
    @CurrentUser() user: AccessClaims,
    @Query("cursor") cursor?: string,
    @Query("share") shareToken?: string,
  ) {
    return this.rooms.history(slug, user.sub, cursor, shareToken);
  }
}
