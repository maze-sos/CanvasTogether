import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "@rcic/db";
import type { AccessLevel, ProjectRole, SharePermission } from "@rcic/shared";
import { roleAtLeast } from "@rcic/shared";

/**
 * The single place that answers "what may this user do here".
 *
 * Both the REST API and the sync server's WebSocket handshake route through the
 * same resolution rules, because two implementations of an authorization
 * question is how the WebSocket ends up more permissive than the API.
 *
 * A file is reachable three ways:
 *   1. project membership — role decides;
 *   2. an unrevoked share link whose token the caller presented — its permission
 *      decides, and it is never stronger than "editor";
 *   3. legacy: rooms created before projects existed have no project, so any
 *      signed-in user with the slug may edit, exactly as before. Old links keep
 *      working instead of breaking on deploy.
 */
@Injectable()
export class AccessService {
  /** Role on a project, or null when the user is not a member. */
  async projectRole(
    projectId: string,
    userId: string,
  ): Promise<ProjectRole | null> {
    const member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
      select: { role: true },
    });
    return (member?.role as ProjectRole | undefined) ?? null;
  }

  async requireProjectRole(
    projectId: string,
    userId: string,
    minimum: ProjectRole,
  ): Promise<ProjectRole> {
    const role = await this.projectRole(projectId, userId);
    // 404 rather than 403 for non-members: whether a project exists is itself
    // information, and a stranger guessing ids should learn nothing.
    if (!role) throw new NotFoundException("Project not found");
    if (!roleAtLeast(role, minimum)) {
      throw new ForbiddenException(`Requires ${minimum} access`);
    }
    return role;
  }

  /**
   * Access to a file, by slug.
   * @param shareToken optional token from `?share=` or the WebSocket handshake.
   */
  async fileAccess(
    slug: string,
    userId: string,
    shareToken?: string,
  ): Promise<{
    room: { id: string; slug: string; name: string; projectId: string | null };
    access: AccessLevel;
  }> {
    const room = await prisma.room.findUnique({
      where: { slug },
      select: { id: true, slug: true, name: true, projectId: true },
    });
    if (!room) throw new NotFoundException("Room not found");

    if (room.projectId === null) {
      return { room, access: "editor" }; // legacy room: slug is the capability
    }

    const role = await this.projectRole(room.projectId, userId);
    if (role) return { room, access: role };

    const linked = await this.linkPermission(room.id, shareToken);
    if (linked) {
      return { room, access: linked === "edit" ? "editor" : "viewer" };
    }
    return { room, access: "none" };
  }

  async requireFileAccess(
    slug: string,
    userId: string,
    minimum: ProjectRole,
    shareToken?: string,
  ) {
    const result = await this.fileAccess(slug, userId, shareToken);
    if (result.access === "none") throw new NotFoundException("Room not found");
    if (!roleAtLeast(result.access, minimum)) {
      throw new ForbiddenException(
        minimum === "editor"
          ? "You have view-only access to this file"
          : `Requires ${minimum} access`,
      );
    }
    return result;
  }

  /** Permission granted by a live share link, or null. */
  async linkPermission(
    roomId: string,
    token?: string,
  ): Promise<SharePermission | null> {
    if (!token) return null;
    const link = await prisma.shareLink.findUnique({
      where: { token },
      select: { roomId: true, permission: true, revokedAt: true },
    });
    if (!link || link.revokedAt || link.roomId !== roomId) return null;
    return link.permission as SharePermission;
  }
}
