-- Le support : questions posées depuis « Aide », réponses, captures jointes, réglages.
-- Seulement des tables en plus : rien de ce qui existe ne change.
-- CreateEnum
CREATE TYPE "StatutSupport" AS ENUM ('A_TRAITER', 'EN_COURS', 'REGLEE');

-- CreateTable
CREATE TABLE "conversations_support" (
    "id" TEXT NOT NULL,
    "auteurId" TEXT NOT NULL,
    "societeId" TEXT,
    "page" TEXT NOT NULL DEFAULT '',
    "statut" "StatutSupport" NOT NULL DEFAULT 'A_TRAITER',
    "prisParId" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attendLe" TIMESTAMP(3),
    "dernierLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "luAuteur" TIMESTAMP(3),
    "luSupport" TIMESTAMP(3),
    "mailAuteur" TIMESTAMP(3),
    "mailSupport" TIMESTAMP(3),

    CONSTRAINT "conversations_support_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages_support" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "duSupport" BOOLEAN NOT NULL,
    "automatique" BOOLEAN NOT NULL DEFAULT false,
    "auteurId" TEXT,
    "texte" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_support_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fichiers_support" (
    "id" TEXT NOT NULL,
    "messageId" TEXT,
    "deposeParId" TEXT,
    "nom" TEXT NOT NULL,
    "taille" INTEGER NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fichiers_support_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reglages_support" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "jours" INTEGER[],
    "de" TEXT NOT NULL,
    "a" TEXT NOT NULL,
    "absent" BOOLEAN NOT NULL DEFAULT false,
    "message" TEXT NOT NULL DEFAULT '',
    "adresses" TEXT[],
    "site" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "reglages_support_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversations_support_auteurId_dernierLe_idx" ON "conversations_support"("auteurId", "dernierLe");

-- CreateIndex
CREATE INDEX "conversations_support_statut_dernierLe_idx" ON "conversations_support"("statut", "dernierLe");

-- CreateIndex
CREATE INDEX "conversations_support_prisParId_idx" ON "conversations_support"("prisParId");

-- CreateIndex
CREATE INDEX "conversations_support_societeId_idx" ON "conversations_support"("societeId");

-- CreateIndex
CREATE INDEX "messages_support_conversationId_creeLe_idx" ON "messages_support"("conversationId", "creeLe");

-- CreateIndex
CREATE INDEX "messages_support_auteurId_idx" ON "messages_support"("auteurId");

-- CreateIndex
CREATE UNIQUE INDEX "fichiers_support_messageId_key" ON "fichiers_support"("messageId");

-- CreateIndex
CREATE INDEX "fichiers_support_deposeParId_idx" ON "fichiers_support"("deposeParId");

-- AddForeignKey
ALTER TABLE "conversations_support" ADD CONSTRAINT "conversations_support_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations_support" ADD CONSTRAINT "conversations_support_prisParId_fkey" FOREIGN KEY ("prisParId") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations_support" ADD CONSTRAINT "conversations_support_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages_support" ADD CONSTRAINT "messages_support_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations_support"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages_support" ADD CONSTRAINT "messages_support_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fichiers_support" ADD CONSTRAINT "fichiers_support_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages_support"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fichiers_support" ADD CONSTRAINT "fichiers_support_deposeParId_fkey" FOREIGN KEY ("deposeParId") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

