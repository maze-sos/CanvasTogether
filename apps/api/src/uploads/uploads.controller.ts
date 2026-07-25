import {
  BadRequestException,
  Body,
  Controller,
  NotFoundException,
  Post,
} from "@nestjs/common";
import { prisma } from "@rcic/db";
import type { PresignResponse } from "@rcic/shared";
import { validateUpload } from "@rcic/shared";
import type { AccessClaims } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import { randomId } from "../lib/ids";
import type { PresignDto } from "./dto";
import type { StorageService } from "./storage.service";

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
  constructor(private readonly storage: StorageService) {}

  @Post("presign")
  async presign(
    @Body() dto: PresignDto,
    @CurrentUser() user: AccessClaims,
  ): Promise<PresignResponse> {
    // MIME/size validated BEFORE any presigned URL exists.
    const problem = validateUpload(dto);
    if (problem) throw new BadRequestException(problem);

    const room = await prisma.room.findUnique({
      where: { slug: dto.roomSlug },
    });
    if (!room) throw new NotFoundException("Room not found");

    const key = `rooms/${room.id}/${randomId(16)}.${EXT[dto.mime] ?? "bin"}`;
    const uploadUrl = await this.storage.presignPut(key, dto.mime, dto.size);

    await prisma.asset.create({
      data: {
        roomId: room.id,
        uploaderId: user.sub, // from the verified token, never the client
        kind: dto.kind,
        key,
        mime: dto.mime,
        size: dto.size,
      },
    });

    return { uploadUrl, publicUrl: this.storage.publicUrl(key), key };
  }
}
