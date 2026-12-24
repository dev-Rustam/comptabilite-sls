-- Liasse complète : réponses aux questions, cases corrigées à la main et filiales.
-- CreateTable
CREATE TABLE "reponses_fiscales" (
    "societeId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "annee" INTEGER,
    "cle" TEXT,
    "montant" DECIMAL(65,30),
    "texte" TEXT,
    "source" TEXT,
    "extra" TEXT,

    CONSTRAINT "reponses_fiscales_pkey" PRIMARY KEY ("societeId","rang")
);

-- CreateTable
CREATE TABLE "filiales" (
    "societeId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "nom" TEXT,
    "forme" TEXT,
    "siren" TEXT,
    "pourcentage" DECIMAL(65,30),
    "numero" TEXT,
    "voie" TEXT,
    "cp" TEXT,
    "commune" TEXT,
    "pays" TEXT,
    "extra" TEXT,

    CONSTRAINT "filiales_pkey" PRIMARY KEY ("societeId","rang")
);

-- AddForeignKey
ALTER TABLE "reponses_fiscales" ADD CONSTRAINT "reponses_fiscales_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "dossiers_fiscaux"("societeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filiales" ADD CONSTRAINT "filiales_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "dossiers_fiscaux"("societeId") ON DELETE CASCADE ON UPDATE CASCADE;

