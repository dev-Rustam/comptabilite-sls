-- CreateTable
CREATE TABLE "qonto_cles" (
    "societeId" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "par" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qonto_cles_pkey" PRIMARY KEY ("societeId")
);

-- AddForeignKey
ALTER TABLE "qonto_cles" ADD CONSTRAINT "qonto_cles_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

