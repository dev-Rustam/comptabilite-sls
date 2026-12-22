-- Reprise des données de la v1 : le script `scripts/import-v1.ts` note ici ce
-- qu'il a déjà repris (une ligne par société et une par compte), pour pouvoir
-- être rejoué sans doublon et sans écraser ce qui a été saisi dans la v2.

-- CreateTable
CREATE TABLE "reprises_v1" (
    "sorte" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "version" INTEGER,
    "etat" TEXT,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reprises_v1_pkey" PRIMARY KEY ("sorte","cle")
);
