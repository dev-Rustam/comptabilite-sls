-- Le comptable de chaque société (un seul à la fois) et les invitations par lien.
-- Les comptes, les accès et les données existants ne sont pas modifiés.
-- CreateTable
CREATE TABLE "rattachements" (
    "societeId" TEXT NOT NULL,
    "comptableId" TEXT NOT NULL,
    "depuis" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rattachements_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "comptableId" TEXT,
    "societeId" TEXT,
    "nom" TEXT NOT NULL DEFAULT '',
    "creePar" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "arreteLe" TIMESTAMP(3),
    "utiliseLe" TIMESTAMP(3),
    "utilisePar" TEXT,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rattachements_comptableId_societeId_key" ON "rattachements"("comptableId", "societeId");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_empreinte_key" ON "invitations"("empreinte");

-- CreateIndex
CREATE INDEX "invitations_comptableId_expireLe_idx" ON "invitations"("comptableId", "expireLe");

-- CreateIndex
CREATE INDEX "invitations_societeId_idx" ON "invitations"("societeId");

-- AddForeignKey
ALTER TABLE "rattachements" ADD CONSTRAINT "rattachements_comptableId_societeId_fkey" FOREIGN KEY ("comptableId", "societeId") REFERENCES "acces_societes"("utilisateurId", "societeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rattachements" ADD CONSTRAINT "rattachements_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_comptableId_fkey" FOREIGN KEY ("comptableId") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Une société ouverte à un seul compte comptable : c'est son comptable. S'il y en a plusieurs, le
-- super administrateur choisira ; en attendant, chacun garde son accès.
INSERT INTO "rattachements" ("societeId", "comptableId", "depuis")
SELECT a."societeId", MIN(a."utilisateurId"), MIN(a."creeLe")
FROM "acces_societes" a
JOIN "utilisateurs" u ON u."id" = a."utilisateurId"
WHERE u."role" = 'COMPTABLE'
GROUP BY a."societeId"
HAVING COUNT(*) = 1;
