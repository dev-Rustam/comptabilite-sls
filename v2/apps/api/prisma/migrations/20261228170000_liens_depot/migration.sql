-- Liens temporaires de dépôt de justificatifs. Les données existantes ne sont pas modifiées.
-- CreateTable
CREATE TABLE "liens_depot" (
    "id" TEXT NOT NULL,
    "societeId" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "genre" TEXT,
    "personne" TEXT,
    "nom" TEXT,
    "creePar" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "arreteLe" TIMESTAMP(3),
    "depots" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "liens_depot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "liens_depot_empreinte_key" ON "liens_depot"("empreinte");

-- CreateIndex
CREATE INDEX "liens_depot_societeId_expireLe_idx" ON "liens_depot"("societeId", "expireLe");

-- AddForeignKey
ALTER TABLE "liens_depot" ADD CONSTRAINT "liens_depot_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
