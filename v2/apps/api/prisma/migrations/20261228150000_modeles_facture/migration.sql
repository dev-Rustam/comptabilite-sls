-- Modèles de facture : la présentation choisie par chaque société, la version suivie par chaque document,
-- et le genre de chaque client (professionnel ou particulier). Les données existantes ne sont pas modifiées.
-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "genre" TEXT;

-- AlterTable
ALTER TABLE "devis" ADD COLUMN     "clientGenre" TEXT,
ADD COLUMN     "modele" TEXT;

-- AlterTable
ALTER TABLE "factures" ADD COLUMN     "clientGenre" TEXT,
ADD COLUMN     "modele" TEXT;

-- CreateTable
CREATE TABLE "presentations_factures" (
    "societeId" TEXT NOT NULL,
    "actif" TEXT,
    "extra" TEXT,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "presentations_factures_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "modeles_facture" (
    "societeId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "cle" TEXT,
    "police" TEXT,
    "couleur" TEXT,
    "entete" TEXT,
    "titrePlace" TEXT,
    "clientPlace" TEXT,
    "tableau" TEXT,
    "logoId" TEXT,
    "logoNom" TEXT,
    "logoPlace" TEXT,
    "logoLargeur" DECIMAL(65,30),
    "logoFond" BOOLEAN,
    "titreDesc" TEXT,
    "titreQte" TEXT,
    "titrePu" TEXT,
    "titreTva" TEXT,
    "titreTotal" TEXT,
    "colonneTva" BOOLEAN,
    "conditionsActif" BOOLEAN,
    "conditionsParticuliers" BOOLEAN,
    "conditionsTexte" TEXT,
    "ibanActif" BOOLEAN,
    "ibanParticuliers" BOOLEAN,
    "ibanTexte" TEXT,
    "penalitesActif" BOOLEAN,
    "penalitesParticuliers" BOOLEAN,
    "penalitesTexte" TEXT,
    "escompteActif" BOOLEAN,
    "escompteParticuliers" BOOLEAN,
    "escompteTexte" TEXT,
    "messageActif" BOOLEAN,
    "messageParticuliers" BOOLEAN,
    "messageTexte" TEXT,
    "extra" TEXT,

    CONSTRAINT "modeles_facture_pkey" PRIMARY KEY ("societeId","rang")
);

-- AddForeignKey
ALTER TABLE "presentations_factures" ADD CONSTRAINT "presentations_factures_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modeles_facture" ADD CONSTRAINT "modeles_facture_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "presentations_factures"("societeId") ON DELETE CASCADE ON UPDATE CASCADE;

