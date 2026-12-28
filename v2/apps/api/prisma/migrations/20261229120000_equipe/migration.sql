-- Les collaborateurs d'un cabinet, les sous-comptes d'un client et le blocage d'un compte.
-- Les comptes et les accès qui existent ne changent pas.
-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'COLLABORATEUR';

-- AlterTable
ALTER TABLE "acces_societes" ADD COLUMN     "bloqueLe" TIMESTAMP(3),
ADD COLUMN     "donneParId" TEXT;

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "donneParId" TEXT,
ADD COLUMN     "droits" JSONB;

-- AlterTable
ALTER TABLE "utilisateurs" ADD COLUMN     "bloqueLe" TIMESTAMP(3),
ADD COLUMN     "cabinetId" TEXT,
ADD COLUMN     "droits" JSONB;

-- CreateIndex
CREATE INDEX "acces_societes_donneParId_societeId_idx" ON "acces_societes"("donneParId", "societeId");

-- CreateIndex
CREATE INDEX "utilisateurs_cabinetId_idx" ON "utilisateurs"("cabinetId");

-- AddForeignKey
ALTER TABLE "utilisateurs" ADD CONSTRAINT "utilisateurs_cabinetId_fkey" FOREIGN KEY ("cabinetId") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acces_societes" ADD CONSTRAINT "acces_societes_donneParId_societeId_fkey" FOREIGN KEY ("donneParId", "societeId") REFERENCES "acces_societes"("utilisateurId", "societeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_donneParId_fkey" FOREIGN KEY ("donneParId") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

