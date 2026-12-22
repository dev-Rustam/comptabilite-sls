-- Fidélité à la v1 : une fiche relue de la base doit être exactement celle qui
-- y a été écrite.
--
-- 1. Une case jamais renseignée reste vide (NULL) au lieu de devenir « non »,
--    et une visite médicale peut ne pas avoir de clé.
-- 2. La colonne `extra` (ce qui ne rentre pas tel quel dans une colonne typée)
--    devient du texte JSON : transporté comme du JSON, un nombre de 17 chiffres
--    pouvait être arrondi (153,32999999999998 devenait 153,33).

-- AlterTable
ALTER TABLE "achat_produits" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "achats" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "banque" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "bilans_ouverture" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "bulletin_details" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "bulletin_lignes" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "bulletins" ALTER COLUMN "genere" DROP NOT NULL,
ALTER COLUMN "genere" DROP DEFAULT,
ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "clients" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "config_sociale" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "devis" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "devis_lignes" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "documents" ALTER COLUMN "archive" DROP NOT NULL,
ALTER COLUMN "archive" DROP DEFAULT,
ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "ecritures_inventaire" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "facture_lignes" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "factures" ALTER COLUMN "payee" DROP NOT NULL,
ALTER COLUMN "payee" DROP DEFAULT,
ALTER COLUMN "importee" DROP NOT NULL,
ALTER COLUMN "importee" DROP DEFAULT,
ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "immobilisations" ALTER COLUMN "horsBanque" DROP NOT NULL,
ALTER COLUMN "horsBanque" DROP DEFAULT,
ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "pieces" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "produits" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "salaries" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "societes" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "taux_paie" ALTER COLUMN "extra" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "visites_medicales" ALTER COLUMN "k" DROP NOT NULL,
ALTER COLUMN "extra" SET DATA TYPE TEXT;

