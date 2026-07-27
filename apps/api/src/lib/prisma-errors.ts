import { UnauthorizedException } from "@nestjs/common";

/**
 * Write paths take the actor id straight from the verified JWT and hand it to a
 * `RESTRICT` foreign key. A token that outlived its user row — deleted account,
 * wiped dev database — therefore produced a Prisma P2003 and surfaced as a 500,
 * as if the server were broken. It isn't: the credential is stale, which is a
 * 401 and tells the client to re-authenticate instead of retrying.
 */
export function rejectUnknownActor(err: unknown): never {
  const code = (err as { code?: string })?.code;
  const meta = (err as { meta?: { field_name?: string } })?.meta;
  const field = meta?.field_name ?? String(err);
  if (
    code === "P2003" &&
    (field.includes("User") ||
      field.includes("actor") ||
      field.includes("uploader") ||
      field.includes("createdById") ||
      field.includes("ownerId"))
  ) {
    throw new UnauthorizedException("Session no longer valid — sign in again");
  }
  throw err;
}
