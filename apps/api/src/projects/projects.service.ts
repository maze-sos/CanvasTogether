import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "@rcic/db";
import type {
  FileSummary,
  ProjectDetail,
  ProjectMemberSummary,
  ProjectRole,
  ProjectSummary,
  RoomResponse,
  ShareLinkSummary,
  SharePermission,
} from "@rcic/shared";
import { AccessService } from "../authz/access.service";
import { randomId } from "../lib/ids";
import { rejectUnknownActor } from "../lib/prisma-errors";

@Injectable()
export class ProjectsService {
  constructor(private readonly access: AccessService) {}

  // --- projects ------------------------------------------------------------

  async list(userId: string): Promise<ProjectSummary[]> {
    const memberships = await prisma.projectMember.findMany({
      where: { userId },
      select: {
        role: true,
        project: {
          select: {
            id: true,
            name: true,
            createdAt: true,
            updatedAt: true,
            _count: { select: { files: true, members: true } },
          },
        },
      },
      orderBy: { project: { updatedAt: "desc" } },
    });

    return memberships.map((m) => ({
      id: m.project.id,
      name: m.project.name,
      role: m.role as ProjectRole,
      fileCount: m.project._count.files,
      memberCount: m.project._count.members,
      createdAt: m.project.createdAt.toISOString(),
      updatedAt: m.project.updatedAt.toISOString(),
    }));
  }

  /**
   * The owner is written as a ProjectMember row as well as `ownerId`, so every
   * permission check is one membership lookup with no special case for owners.
   */
  async create(userId: string, name: string): Promise<ProjectSummary> {
    const project = await prisma
      .$transaction(async (tx) => {
        const created = await tx.project.create({
          data: { name, ownerId: userId },
        });
        await tx.projectMember.create({
          data: { projectId: created.id, userId, role: "owner" },
        });
        return created;
      })
      .catch(rejectUnknownActor);

    return {
      id: project.id,
      name: project.name,
      role: "owner",
      fileCount: 0,
      memberCount: 1,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
    };
  }

  async detail(projectId: string, userId: string): Promise<ProjectDetail> {
    const role = await this.access.requireProjectRole(
      projectId,
      userId,
      "viewer",
    );
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        createdAt: true,
        updatedAt: true,
        files: {
          select: {
            id: true,
            slug: true,
            name: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: "desc" },
        },
        members: {
          select: {
            role: true,
            user: {
              select: { id: true, username: true, email: true, color: true },
            },
          },
        },
      },
    });
    if (!project) throw new NotFoundException("Project not found");

    const members: ProjectMemberSummary[] = project.members.map((m) => ({
      userId: m.user.id,
      username: m.user.username,
      email: m.user.email,
      color: m.user.color,
      role: m.role as ProjectRole,
    }));
    const files: FileSummary[] = project.files.map((f) => ({
      id: f.id,
      slug: f.slug,
      name: f.name,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    }));

    return {
      id: project.id,
      name: project.name,
      role,
      fileCount: files.length,
      memberCount: members.length,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
      members,
      files,
    };
  }

  async rename(projectId: string, userId: string, name: string) {
    await this.access.requireProjectRole(projectId, userId, "owner");
    const project = await prisma.project.update({
      where: { id: projectId },
      data: { name },
    });
    return { id: project.id, name: project.name };
  }

  async remove(projectId: string, userId: string): Promise<void> {
    await this.access.requireProjectRole(projectId, userId, "owner");
    // Files detach rather than cascade (Room.projectId is SetNull): deleting a
    // project must not destroy canvases and their history. They reappear under
    // "legacy canvases" for the creator.
    await prisma.project.delete({ where: { id: projectId } });
  }

  // --- files ---------------------------------------------------------------

  async createFile(
    projectId: string,
    userId: string,
    name: string,
  ): Promise<RoomResponse> {
    await this.access.requireProjectRole(projectId, userId, "editor");
    const room = await prisma.room
      .create({
        data: { name, slug: randomId(20), createdById: userId, projectId },
      })
      .catch(rejectUnknownActor);
    await this.touchProject(projectId);
    return this.toRoomResponse(room);
  }

  async renameFile(fileId: string, userId: string, name: string) {
    const room = await this.fileForWrite(fileId, userId);
    const updated = await prisma.room.update({
      where: { id: room.id },
      data: { name },
    });
    return { id: updated.id, slug: updated.slug, name: updated.name };
  }

  async deleteFile(fileId: string, userId: string): Promise<void> {
    const room = await this.fileForWrite(fileId, userId);
    await prisma.room.delete({ where: { id: room.id } });
  }

  /** Move a legacy (project-less) canvas into a project. Creator only. */
  async adoptFile(
    fileId: string,
    userId: string,
    projectId: string,
  ): Promise<RoomResponse> {
    const room = await prisma.room.findUnique({
      where: { id: fileId },
      select: { id: true, projectId: true, createdById: true },
    });
    if (!room) throw new NotFoundException("File not found");
    if (room.projectId) {
      throw new ConflictException("This file already belongs to a project");
    }
    if (room.createdById !== userId) {
      throw new NotFoundException("File not found");
    }
    await this.access.requireProjectRole(projectId, userId, "editor");

    const updated = await prisma.room.update({
      where: { id: fileId },
      data: { projectId },
    });
    await this.touchProject(projectId);
    return this.toRoomResponse(updated);
  }

  /** Rooms this user created before projects existed. */
  async listLegacyFiles(userId: string): Promise<FileSummary[]> {
    const rooms = await prisma.room.findMany({
      where: { createdById: userId, projectId: null },
      select: {
        id: true,
        slug: true,
        name: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return rooms.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  // --- members -------------------------------------------------------------

  async addMember(
    projectId: string,
    actorId: string,
    email: string,
    role: "editor" | "viewer",
  ): Promise<ProjectMemberSummary> {
    await this.access.requireProjectRole(projectId, actorId, "owner");

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, username: true, email: true, color: true },
    });
    // No invite mail yet (see EmailService), so the person must already have an
    // account. Saying so plainly beats silently doing nothing.
    if (!user) {
      throw new NotFoundException(
        "No CanvasTogether account uses that email yet",
      );
    }

    const existing = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: user.id } },
    });
    if (existing) throw new ConflictException("Already a member");

    await prisma.projectMember.create({
      data: { projectId, userId: user.id, role },
    });
    return {
      userId: user.id,
      username: user.username,
      email: user.email,
      color: user.color,
      role,
    };
  }

  async updateMember(
    projectId: string,
    actorId: string,
    targetUserId: string,
    role: "editor" | "viewer",
  ) {
    await this.access.requireProjectRole(projectId, actorId, "owner");
    const target = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: targetUserId } },
    });
    if (!target) throw new NotFoundException("Not a member of this project");
    if (target.role === "owner") {
      throw new BadRequestException("The owner's role cannot be changed");
    }
    await prisma.projectMember.update({
      where: { projectId_userId: { projectId, userId: targetUserId } },
      data: { role },
    });
    return { userId: targetUserId, role };
  }

  async removeMember(
    projectId: string,
    actorId: string,
    targetUserId: string,
  ): Promise<void> {
    // Anyone may remove themselves; removing someone else is an owner action.
    if (targetUserId !== actorId) {
      await this.access.requireProjectRole(projectId, actorId, "owner");
    } else {
      await this.access.requireProjectRole(projectId, actorId, "viewer");
    }
    const target = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: targetUserId } },
    });
    if (!target) throw new NotFoundException("Not a member of this project");
    if (target.role === "owner") {
      throw new BadRequestException(
        "The owner cannot be removed — delete the project or transfer it first",
      );
    }
    await prisma.projectMember.delete({
      where: { projectId_userId: { projectId, userId: targetUserId } },
    });
  }

  // --- share links ---------------------------------------------------------

  async listShareLinks(
    fileId: string,
    userId: string,
  ): Promise<ShareLinkSummary[]> {
    await this.fileForWrite(fileId, userId);
    const links = await prisma.shareLink.findMany({
      where: { roomId: fileId, revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    return links.map((l) => ({
      id: l.id,
      token: l.token,
      permission: l.permission as SharePermission,
      createdAt: l.createdAt.toISOString(),
      revokedAt: l.revokedAt?.toISOString() ?? null,
    }));
  }

  async createShareLink(
    fileId: string,
    userId: string,
    permission: SharePermission,
  ): Promise<ShareLinkSummary> {
    await this.fileForWrite(fileId, userId);
    const link = await prisma.shareLink
      .create({
        data: {
          roomId: fileId,
          token: randomId(32),
          permission,
          createdById: userId,
        },
      })
      .catch(rejectUnknownActor);
    return {
      id: link.id,
      token: link.token,
      permission: link.permission as SharePermission,
      createdAt: link.createdAt.toISOString(),
      revokedAt: null,
    };
  }

  async revokeShareLink(linkId: string, userId: string): Promise<void> {
    const link = await prisma.shareLink.findUnique({
      where: { id: linkId },
      select: { id: true, roomId: true },
    });
    if (!link) throw new NotFoundException("Share link not found");
    await this.fileForWrite(link.roomId, userId);
    await prisma.shareLink.update({
      where: { id: linkId },
      data: { revokedAt: new Date() },
    });
  }

  // --- helpers -------------------------------------------------------------

  /** Resolve a file by id and require edit rights on it. */
  private async fileForWrite(fileId: string, userId: string) {
    const room = await prisma.room.findUnique({
      where: { id: fileId },
      select: { id: true, slug: true, projectId: true, createdById: true },
    });
    if (!room) throw new NotFoundException("File not found");

    if (room.projectId === null) {
      // Legacy canvas: only its creator manages it.
      if (room.createdById !== userId) {
        throw new NotFoundException("File not found");
      }
      return room;
    }
    await this.access.requireProjectRole(room.projectId, userId, "editor");
    return room;
  }

  /** Keeps dashboard ordering ("recently active") meaningful. */
  private async touchProject(projectId: string): Promise<void> {
    await prisma.project
      .update({ where: { id: projectId }, data: { updatedAt: new Date() } })
      .catch(() => undefined);
  }

  private toRoomResponse(room: {
    id: string;
    slug: string;
    name: string;
    createdAt: Date;
    projectId: string | null;
  }): RoomResponse {
    return {
      id: room.id,
      slug: room.slug,
      name: room.name,
      createdAt: room.createdAt.toISOString(),
      projectId: room.projectId,
    };
  }
}
