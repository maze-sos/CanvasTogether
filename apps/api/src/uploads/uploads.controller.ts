import {
  BadRequestException,
  Body,
  Controller,
  NotFoundException,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { prisma } from "@rcic/db";
import type { PresignResponse } from "@rcic/shared";
import { validateUpload } from "@rcic/shared";
import type { AccessClaims } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import { AccessService } from "../authz/access.service";
import { randomId } from "../lib/ids";
import { rejectUnknownActor } from "../lib/prisma-errors";
// Value import: ValidationPipe reads the class out of design:paramtypes, which
// `import type` erases — every property then fails the whitelist check.
import { PresignDto, UploadCompleteDto } from "./dto";
import { StorageService } from "./storage.service";

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

@Controller("uploads")
export class UploadsController {
  constructor(
    private readonly storage: StorageService,
    private readonly access: AccessService,
  ) {}

  @Post("presign")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async presign(
    @Body() dto: PresignDto,
    @CurrentUser() user: AccessClaims,
  ): Promise<PresignResponse> {
    // MIME/size validated BEFORE any presigned URL exists.
    const problem = validateUpload(dto);
    if (problem) throw new BadRequestException(problem);

    // Uploading is an edit: a viewer must not be able to put objects in the
    // bucket, and a stranger must not be able to attach assets to any slug they
    // happen to know.
    const { room } = await this.access.requireFileAccess(
      dto.roomSlug,
      user.sub,
      "editor",
      dto.shareToken,
    );

    const key = `rooms/${room.id}/${randomId(16)}.${EXT[dto.mime] ?? "bin"}`;

    // Record the intent *before* handing out an upload URL. The other order
    // meant a failure here left the caller holding a valid presigned PUT with no
    // row to track it — an object nothing knows about. The row starts `pending`
    // and is either confirmed below or garbage-collected by the worker.
    await prisma.asset
      .create({
        data: {
          roomId: room.id,
          uploaderId: user.sub, // from the verified token, never the client
          kind: dto.kind,
          key,
          mime: dto.mime,
          size: dto.size,
          status: "pending",
        },
      })
      .catch(rejectUnknownActor);

    const uploadUrl = await this.storage.presignPut(key, dto.mime, dto.size);
    return { uploadUrl, publicUrl: this.storage.publicUrl(key), key };
  }

  /**
   * Called by the client once the presigned PUT succeeds. Verified against the
   * bucket rather than trusted, so "complete" always means the object is there.
   */
  @Post("complete")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async complete(
    @Body() dto: UploadCompleteDto,
    @CurrentUser() user: AccessClaims,
  ): Promise<{ status: "ready"; size: number }> {
    const asset = await prisma.asset.findUnique({
      where: { key: dto.key },
      select: { id: true, uploaderId: true, status: true },
    });
    if (!asset || asset.uploaderId !== user.sub)
      throw new NotFoundException("Upload not found");

    const head = await this.storage.head(dto.key);
    if (!head) throw new BadRequestException("Object was not uploaded");

    await prisma.asset.update({
      where: { id: asset.id },
      data: { status: "ready", size: head.size },
    });
    return { status: "ready", size: head.size };
  }
}
