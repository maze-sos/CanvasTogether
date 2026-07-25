import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "@rcic/db";
import type { HistoryResponse, RoomResponse } from "@rcic/shared";
import { LIMITS } from "@rcic/shared";
import { randomId } from "../lib/ids";
import { rejectUnknownActor } from "../lib/prisma-errors";

@Injectable()
export class RoomsService {
  async create(name: string, createdById: string): Promise<RoomResponse> {
    const room = await prisma.room
      .create({
        data: { name, slug: randomId(20), createdById },
      })
      .catch(rejectUnknownActor);
    return this.toResponse(room);
  }

  async getBySlug(slug: string): Promise<RoomResponse> {
    const room = await prisma.room.findUnique({ where: { slug } });
    if (!room) throw new NotFoundException("Room not found");
    return this.toResponse(room);
  }

  /**
   * Pages the append-only Yjs update log (time-travel source / audit log).
   * Cursor is the last seen UpdateLog id.
   */
  async history(slug: string, cursor?: string): Promise<HistoryResponse> {
    const room = await prisma.room.findUnique({ where: { slug } });
    if (!room) throw new NotFoundException("Room not found");

    let cursorId: bigint | undefined;
    if (cursor !== undefined) {
      // BigInt() is lax — it accepts "", " 12 " and negatives — and query params
      // have no DTO, so the global ValidationPipe never sees this. Check the
      // shape explicitly rather than relying on the constructor to throw.
      if (!/^\d+$/.test(cursor)) {
        throw new BadRequestException("Invalid cursor");
      }
      cursorId = BigInt(cursor);
    }

    const entries = await prisma.updateLog.findMany({
      where: {
        roomId: room.id,
        ...(cursorId !== undefined ? { id: { gt: cursorId } } : {}),
      },
      orderBy: { id: "asc" },
      take: LIMITS.HISTORY_PAGE_SIZE,
      include: { actor: { select: { username: true } } },
    });

    return {
      entries: entries.map((e) => ({
        id: e.id.toString(),
        actorId: e.actorId,
        actorName: e.actor?.username ?? null,
        createdAt: e.createdAt.toISOString(),
        update: Buffer.from(e.update).toString("base64"),
      })),
      nextCursor:
        entries.length === LIMITS.HISTORY_PAGE_SIZE
          ? entries[entries.length - 1].id.toString()
          : null,
    };
  }

  private toResponse(room: {
    id: string;
    slug: string;
    name: string;
    createdAt: Date;
  }): RoomResponse {
    return {
      id: room.id,
      slug: room.slug,
      name: room.name,
      createdAt: room.createdAt.toISOString(),
    };
  }
}
