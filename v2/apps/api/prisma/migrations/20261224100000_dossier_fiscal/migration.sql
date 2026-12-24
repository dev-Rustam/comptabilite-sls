-- AlterTable
ALTER TABLE "bilans_ouverture" ADD COLUMN     "capitalNonVerse" DECIMAL(65,30),
ADD COLUMN     "nouvelle" TEXT;

-- CreateTable
CREATE TABLE "soldes_tiers" (
    "societeId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "compte" TEXT,
    "code" TEXT,
    "nom" TEXT,
    "montant" DECIMAL(65,30),
    "extra" TEXT,

    CONSTRAINT "soldes_tiers_pkey" PRIMARY KEY ("societeId","rang")
);

-- CreateTable
CREATE TABLE "dossiers_fiscaux" (
    "societeId" TEXT NOT NULL,
    "nature" TEXT,
    "parts" DECIMAL(65,30),
    "cloture" TEXT,
    "premierExercice" TEXT,
    "sourceCapital" TEXT,
    "sourceParts" TEXT,
    "sourceCloture" TEXT,
    "sourceAssocies" TEXT,
    "sourceOuverture" TEXT,
    "extra" TEXT,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dossiers_fiscaux_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "associes" (
    "societeId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "genre" TEXT,
    "titre" TEXT,
    "nom" TEXT,
    "prenom" TEXT,
    "nomUsage" TEXT,
    "naissance" TEXT,
    "naissanceDep" TEXT,
    "naissanceCommune" TEXT,
    "naissancePays" TEXT,
    "forme" TEXT,
    "siren" TEXT,
    "parts" DECIMAL(65,30),
    "numero" TEXT,
    "voie" TEXT,
    "cp" TEXT,
    "commune" TEXT,
    "pays" TEXT,
    "extra" TEXT,

    CONSTRAINT "associes_pkey" PRIMARY KEY ("societeId","rang")
);

-- AddForeignKey
ALTER TABLE "soldes_tiers" ADD CONSTRAINT "soldes_tiers_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "bilans_ouverture"("societeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossiers_fiscaux" ADD CONSTRAINT "dossiers_fiscaux_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "associes" ADD CONSTRAINT "associes_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "dossiers_fiscaux"("societeId") ON DELETE CASCADE ON UPDATE CASCADE;

