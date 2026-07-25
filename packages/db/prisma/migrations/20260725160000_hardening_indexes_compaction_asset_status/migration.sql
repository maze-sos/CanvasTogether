-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'pending';

-- Rows that predate the confirm-upload flow have no way to be confirmed, and
-- their objects are already referenced by live canvases. Without this backfill
-- the new pending-asset GC would delete every existing image and voice note.
UPDATE "Asset" SET "status" = 'ready';

-- CreateTable
CREATE TABLE "CompactionState" (
    "roomId" TEXT NOT NULL,
    "lastAppliedLogId" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompactionState_pkey" PRIMARY KEY ("roomId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Asset_key_key" ON "Asset"("key");

-- CreateIndex
CREATE INDEX "Asset_roomId_idx" ON "Asset"("roomId");

-- CreateIndex
CREATE INDEX "Asset_uploaderId_idx" ON "Asset"("uploaderId");

-- CreateIndex
CREATE INDEX "Asset_status_createdAt_idx" ON "Asset"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Room_createdById_idx" ON "Room"("createdById");

-- CreateIndex
CREATE INDEX "UpdateLog_actorId_idx" ON "UpdateLog"("actorId");

-- AddForeignKey
ALTER TABLE "CompactionState" ADD CONSTRAINT "CompactionState_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

