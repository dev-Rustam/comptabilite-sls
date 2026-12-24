-- Apports des associés : argent, marchandises, et les biens apportés en nature (fiches d'immobilisation).
-- AlterTable
ALTER TABLE "associes" ADD COLUMN     "apportArgent" DECIMAL(65,30),
ADD COLUMN     "apportStock" DECIMAL(65,30),
ADD COLUMN     "cle" TEXT;

-- AlterTable
ALTER TABLE "immobilisations" ADD COLUMN     "apporteur" TEXT;

