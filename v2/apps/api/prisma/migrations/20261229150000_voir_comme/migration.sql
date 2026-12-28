-- « Voir comme » et l'équipe du super administrateur.
-- Les comptes et les sessions qui existent ne changent pas.
-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'AIDE';

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "parentId" TEXT;

-- CreateIndex
CREATE INDEX "sessions_parentId_idx" ON "sessions"("parentId");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
