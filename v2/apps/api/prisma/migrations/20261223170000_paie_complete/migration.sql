-- AlterTable
ALTER TABLE "bulletins" ADD COLUMN     "congesAcquis" DECIMAL(65,30),
ADD COLUMN     "congesPris" DECIMAL(65,30),
ADD COLUMN     "ficheAdr" TEXT,
ADD COLUMN     "ficheAnciennete" TEXT,
ADD COLUMN     "ficheClassification" TEXT,
ADD COLUMN     "ficheEmploi" TEXT,
ADD COLUMN     "ficheEntree" TEXT,
ADD COLUMN     "ficheMatricule" TEXT,
ADD COLUMN     "ficheSecu" TEXT,
ADD COLUMN     "ficheStatut" TEXT,
ADD COLUMN     "ficheVille" TEXT,
ADD COLUMN     "heures" DECIMAL(65,30),
ADD COLUMN     "netImp" DECIMAL(65,30),
ADD COLUMN     "virements" TEXT[];

-- AlterTable
ALTER TABLE "salaries" ADD COLUMN     "adr" TEXT,
ADD COLUMN     "anciennete" TEXT,
ADD COLUMN     "matricule" TEXT,
ADD COLUMN     "repriseAnnee" INTEGER,
ADD COLUMN     "repriseBrut" DECIMAL(65,30),
ADD COLUMN     "repriseBulletins" INTEGER,
ADD COLUMN     "repriseConges" DECIMAL(65,30),
ADD COLUMN     "repriseHeures" DECIMAL(65,30),
ADD COLUMN     "repriseImposable" DECIMAL(65,30),
ADD COLUMN     "repriseNet" DECIMAL(65,30),
ADD COLUMN     "ville" TEXT;

-- AlterTable
ALTER TABLE "societes" ADD COLUMN     "matricule" TEXT;

