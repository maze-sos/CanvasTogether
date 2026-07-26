import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { AccessClaims } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import { AdoptFileDto, CreateShareLinkDto, RenameFileDto } from "./dto";
import { ProjectsService } from "./projects.service";

/**
 * File-scoped operations. A "file" is a Room row — see the model comment in
 * schema.prisma for why the table kept its original name.
 */
@Controller("files")
export class FilesController {
  constructor(private readonly projects: ProjectsService) {}

  /** Canvases the caller created before projects existed. */
  @Get("legacy")
  legacy(@CurrentUser() user: AccessClaims) {
    return this.projects.listLegacyFiles(user.sub);
  }

  @Patch(":id")
  rename(
    @Param("id") id: string,
    @Body() dto: RenameFileDto,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.renameFile(id, user.sub, dto.name.trim());
  }

  @Delete(":id")
  @HttpCode(204)
  remove(@Param("id") id: string, @CurrentUser() user: AccessClaims) {
    return this.projects.deleteFile(id, user.sub);
  }

  @Post(":id/adopt")
  adopt(
    @Param("id") id: string,
    @Body() dto: AdoptFileDto,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.adoptFile(id, user.sub, dto.projectId);
  }

  @Get(":id/share-links")
  listLinks(@Param("id") id: string, @CurrentUser() user: AccessClaims) {
    return this.projects.listShareLinks(id, user.sub);
  }

  @Post(":id/share-links")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  createLink(
    @Param("id") id: string,
    @Body() dto: CreateShareLinkDto,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.createShareLink(id, user.sub, dto.permission);
  }

  @Delete("share-links/:linkId")
  @HttpCode(204)
  revokeLink(
    @Param("linkId") linkId: string,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.revokeShareLink(linkId, user.sub);
  }
}
