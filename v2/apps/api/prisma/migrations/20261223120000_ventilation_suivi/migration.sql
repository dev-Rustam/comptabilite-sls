-- AlterTable
ALTER TABLE "factures" ADD COLUMN     "remarque" TEXT,
ADD COLUMN     "suivi" TEXT;

-- AlterTable
ALTER TABLE "achats" ADD COLUMN     "remarque" TEXT,
ADD COLUMN     "suivi" TEXT;

-- AlterTable
ALTER TABLE "banque" ADD COLUMN     "remarque" TEXT,
ADD COLUMN     "suivi" TEXT;

-- AlterTable
ALTER TABLE "pieces" ADD COLUMN     "remarque" TEXT,
ADD COLUMN     "suivi" TEXT;

-- CreateTable
CREATE TABLE "facture_ventilation" (
    "societeId" TEXT NOT NULL,
    "factureId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "compte" TEXT,
    "libelle" TEXT,
    "ht" DECIMAL(65,30),
    "tva" DECIMAL(65,30),
    "extra" TEXT,

    CONSTRAINT "facture_ventilation_pkey" PRIMARY KEY ("societeId","factureId","rang")
);

-- CreateTable
CREATE TABLE "achat_ventilation" (
    "societeId" TEXT NOT NULL,
    "achatId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "compte" TEXT,
    "libelle" TEXT,
    "ht" DECIMAL(65,30),
    "tva" DECIMAL(65,30),
    "extra" TEXT,

    CONSTRAINT "achat_ventilation_pkey" PRIMARY KEY ("societeId","achatId","rang")
);

-- CreateTable
CREATE TABLE "banque_ventilation" (
    "societeId" TEXT NOT NULL,
    "ligneId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "compte" TEXT,
    "libelle" TEXT,
    "ht" DECIMAL(65,30),
    "tva" DECIMAL(65,30),
    "extra" TEXT,

    CONSTRAINT "banque_ventilation_pkey" PRIMARY KEY ("societeId","ligneId","rang")
);

-- CreateTable
CREATE TABLE "historique_documents" (
    "id" BIGSERIAL NOT NULL,
    "societeId" TEXT NOT NULL,
    "collection" TEXT NOT NULL,
    "ficheId" TEXT NOT NULL,
    "le" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "par" TEXT NOT NULL,
    "action" TEXT NOT NULL,

    CONSTRAINT "historique_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "historique_documents_societeId_collection_ficheId_id_idx" ON "historique_documents"("societeId", "collection", "ficheId", "id");

-- AddForeignKey
ALTER TABLE "facture_ventilation" ADD CONSTRAINT "facture_ventilation_societeId_factureId_fkey" FOREIGN KEY ("societeId", "factureId") REFERENCES "factures"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "achat_ventilation" ADD CONSTRAINT "achat_ventilation_societeId_achatId_fkey" FOREIGN KEY ("societeId", "achatId") REFERENCES "achats"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banque_ventilation" ADD CONSTRAINT "banque_ventilation_societeId_ligneId_fkey" FOREIGN KEY ("societeId", "ligneId") REFERENCES "banque"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historique_documents" ADD CONSTRAINT "historique_documents_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

