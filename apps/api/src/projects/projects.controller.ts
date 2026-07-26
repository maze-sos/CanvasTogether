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
import {
  AddMemberDto,
  CreateFileDto,
  CreateProjectDto,
  RenameProjectDto,
  UpdateMemberDto,
} from "./dto";
import { ProjectsService } from "./projects.service";

@Controller("projects")
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@CurrentUser() user: AccessClaims) {
    return this.projects.list(user.sub);
  }

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  create(@Body() dto: CreateProjectDto, @CurrentUser() user: AccessClaims) {
    return this.projects.create(user.sub, dto.name.trim());
  }

  @Get(":id")
  detail(@Param("id") id: string, @CurrentUser() user: AccessClaims) {
    return this.projects.detail(id, user.sub);
  }

  @Patch(":id")
  rename(
    @Param("id") id: string,
    @Body() dto: RenameProjectDto,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.rename(id, user.sub, dto.name.trim());
  }

  @Delete(":id")
  @HttpCode(204)
  remove(@Param("id") id: string, @CurrentUser() user: AccessClaims) {
    return this.projects.remove(id, user.sub);
  }

  @Post(":id/files")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  createFile(
    @Param("id") id: string,
    @Body() dto: CreateFileDto,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.createFile(id, user.sub, dto.name.trim());
  }

  @Post(":id/members")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  addMember(
    @Param("id") id: string,
    @Body() dto: AddMemberDto,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.addMember(id, user.sub, dto.email, dto.role);
  }

  @Patch(":id/members/:userId")
  updateMember(
    @Param("id") id: string,
    @Param("userId") targetUserId: string,
    @Body() dto: UpdateMemberDto,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.updateMember(id, user.sub, targetUserId, dto.role);
  }

  @Delete(":id/members/:userId")
  @HttpCode(204)
  removeMember(
    @Param("id") id: string,
    @Param("userId") targetUserId: string,
    @CurrentUser() user: AccessClaims,
  ) {
    return this.projects.removeMember(id, user.sub, targetUserId);
  }
}
