import { PrismaClient } from "@prisma/client";

// One client per process, shared by api / sync / worker.
export const prisma = new PrismaClient();

export * from "@prisma/client";
