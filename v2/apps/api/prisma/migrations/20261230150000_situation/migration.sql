-- L'onglet Situation : Banque bis, sa ventilation, ses numéros de pièce, le stock compté à la main,
-- et à quel comptable il est ouvert. Seulement des tables et une colonne en plus : rien de ce qui
-- existe ne change.
-- CreateEnum
CREATE TYPE "ModeSituation" AS ENUM ('PLUS', 'SEULE');

-- AlterTable
ALTER TABLE "utilisateurs" ADD COLUMN     "situation" "ModeSituation";

-- CreateTable
CREATE TABLE "lignes_bis" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "date" TEXT,
    "libelle" TEXT,
    "montant" DECIMAL(65,30),
    "journal" TEXT,
    "numero" TEXT,
    "validee" BOOLEAN,
    "papierManquant" BOOLEAN,
    "justifId" TEXT,
    "justifNom" TEXT,
    "banqueId" TEXT,
    "origine" TEXT,
    "retiree" BOOLEAN,
    "note" TEXT,
    "extra" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lignes_bis_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "lignes_bis_comptes" (
    "societeId" TEXT NOT NULL,
    "ligneId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "compte" TEXT,
    "libelle" TEXT,
    "ttc" DECIMAL(65,30),
    "taux" DECIMAL(65,30),
    "tva" DECIMAL(65,30),
    "recup" TEXT,
    "extra" TEXT,

    CONSTRAINT "lignes_bis_comptes_pkey" PRIMARY KEY ("societeId","ligneId","rang")
);

-- CreateTable
CREATE TABLE "situations" (
    "societeId" TEXT NOT NULL,
    "extra" TEXT,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "situations_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "stocks_comptes" (
    "societeId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "annee" INTEGER,
    "montant" DECIMAL(65,30),
    "extra" TEXT,

    CONSTRAINT "stocks_comptes_pkey" PRIMARY KEY ("societeId","rang")
);

-- CreateTable
CREATE TABLE "compteurs_bis" (
    "societeId" TEXT NOT NULL,
    "journal" TEXT NOT NULL,
    "annee" INTEGER NOT NULL,
    "dernier" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "compteurs_bis_pkey" PRIMARY KEY ("societeId","journal","annee")
);

-- CreateIndex
CREATE INDEX "lignes_bis_societeId_date_idx" ON "lignes_bis"("societeId", "date");

-- CreateIndex
CREATE INDEX "lignes_bis_societeId_numero_idx" ON "lignes_bis"("societeId", "numero");

-- AddForeignKey
ALTER TABLE "lignes_bis" ADD CONSTRAINT "lignes_bis_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lignes_bis_comptes" ADD CONSTRAINT "lignes_bis_comptes_societeId_ligneId_fkey" FOREIGN KEY ("societeId", "ligneId") REFERENCES "lignes_bis"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "situations" ADD CONSTRAINT "situations_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocks_comptes" ADD CONSTRAINT "stocks_comptes_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "situations"("societeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compteurs_bis" ADD CONSTRAINT "compteurs_bis_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

