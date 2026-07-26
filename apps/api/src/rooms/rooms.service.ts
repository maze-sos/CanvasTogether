import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "@rcic/db";
import type { AccessLevel, HistoryResponse, RoomResponse } from "@rcic/shared";
import { LIMITS } from "@rcic/shared";
import { AccessService } from "../authz/access.service";
import { randomId } from "../lib/ids";
import { rejectUnknownActor } from "../lib/prisma-errors";

@Injectable()
export class RoomsService {
  constructor(private readonly access: AccessService) {}

  /**
   * Quick-create from the landing page: a canvas with no project, reachable by
   * anyone who has the slug. Files created inside a project go through
   * ProjectsService.createFile instead and are governed by membership.
   */
  async create(name: string, createdById: string): Promise<RoomResponse> {
    const room = await prisma.room
      .create({
        data: { name, slug: randomId(20), createdById },
      })
      .catch(rejectUnknownActor);
    return this.toResponse(room, "editor");
  }

  async getBySlug(
    slug: string,
    userId: string,
    shareToken?: string,
  ): Promise<RoomResponse> {
    const { room, access } = await this.access.fileAccess(
      slug,
      userId,
      shareToken,
    );
    // Not "403": whether a canvas exists behind a slug is itself information.
    if (access === "none") throw new NotFoundException("Room not found");

    const full = await prisma.room.findUnique({
      where: { id: room.id },
      select: {
        id: true,
        slug: true,
        name: true,
        createdAt: true,
        projectId: true,
        project: { select: { name: true } },
      },
    });
    if (!full) throw new NotFoundException("Room not found");
    return {
      ...this.toResponse(full, access),
      projectName: full.project?.name ?? null,
    };
  }

  /**
   * Pages the append-only Yjs update log (time-travel source / audit log).
   * Cursor is the last seen UpdateLog id. Requires at least view access.
   */
  async history(
    slug: string,
    userId: string,
    cursor?: string,
    shareToken?: string,
  ): Promise<HistoryResponse> {
    const { room } = await this.access.requireFileAccess(
      slug,
      userId,
      "viewer",
      shareToken,
    );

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

  private toResponse(
    room: {
      id: string;
      slug: string;
      name: string;
      createdAt: Date;
      projectId?: string | null;
    },
    access: AccessLevel,
  ): RoomResponse {
    return {
      id: room.id,
      slug: room.slug,
      name: room.name,
      createdAt: room.createdAt.toISOString(),
      projectId: room.projectId ?? null,
      access,
    };
  }
}
