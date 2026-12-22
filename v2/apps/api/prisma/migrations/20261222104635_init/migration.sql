-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPERADMIN', 'CLIENT', 'COMPTABLE');

-- CreateTable
CREATE TABLE "utilisateurs" (
    "id" TEXT NOT NULL,
    "identifiant" TEXT NOT NULL,
    "nom" TEXT NOT NULL DEFAULT '',
    "role" "Role" NOT NULL DEFAULT 'CLIENT',
    "principal" BOOLEAN NOT NULL DEFAULT false,
    "lecture" BOOLEAN NOT NULL DEFAULT false,
    "motDePasse" TEXT NOT NULL,
    "motDePasseEnv" TEXT,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "inscrit" BOOLEAN NOT NULL DEFAULT false,
    "totpActif" BOOLEAN NOT NULL DEFAULT false,
    "totpSecret" TEXT,
    "totpEnAttente" TEXT,
    "totpDernierPas" INTEGER NOT NULL DEFAULT 0,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "derniereConnexion" TIMESTAMP(3),

    CONSTRAINT "utilisateurs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "codes_secours" (
    "id" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "hachage" TEXT NOT NULL,
    "utiliseLe" TIMESTAMP(3),

    CONSTRAINT "codes_secours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "jeton" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vueLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "ip" TEXT,
    "agent" TEXT,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acces_societes" (
    "utilisateurId" TEXT NOT NULL,
    "societeId" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acces_societes_pkey" PRIMARY KEY ("utilisateurId","societeId")
);

-- CreateTable
CREATE TABLE "journal_securite" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" TEXT NOT NULL,
    "succes" BOOLEAN NOT NULL DEFAULT true,
    "motif" TEXT,
    "identifiant" TEXT,
    "utilisateurId" TEXT,
    "societeId" TEXT,
    "ip" TEXT,
    "agent" TEXT,
    "details" JSONB,

    CONSTRAINT "journal_securite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "societes" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "nomProvisoire" TEXT,
    "nom" TEXT,
    "forme" TEXT,
    "adr" TEXT,
    "ville" TEXT,
    "siret" TEXT,
    "tvai" TEXT,
    "rcs" TEXT,
    "iban" TEXT,
    "mail" TEXT,
    "pref" TEXT,
    "next" INTEGER,
    "delai" INTEGER,
    "prefDevis" TEXT,
    "nextDevis" INTEGER,
    "soldeBanque" DECIMAL(65,30),
    "soldeDate" TEXT,
    "isReduit" TEXT,
    "isPlafond" DECIMAL(65,30),
    "naf" TEXT,
    "convention" TEXT,
    "idcc" TEXT[],
    "creation" TEXT,
    "dirigeant" TEXT,
    "presentation" TEXT,
    "demande" TEXT,
    "prevNcSal" DECIMAL(65,30),
    "prevNcPat" DECIMAL(65,30),
    "prevCaSal" DECIMAL(65,30),
    "prevCaPat" DECIMAL(65,30),
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "societes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bilans_ouverture" (
    "societeId" TEXT NOT NULL,
    "annee" INTEGER,
    "capital" DECIMAL(65,30),
    "reserveLegale" DECIMAL(65,30),
    "reserves" DECIMAL(65,30),
    "ran" DECIMAL(65,30),
    "immoBrut" DECIMAL(65,30),
    "immoAmort" DECIMAL(65,30),
    "immoFin" DECIMAL(65,30),
    "banque" DECIMAL(65,30),
    "clients" DECIMAL(65,30),
    "autresCreances" DECIMAL(65,30),
    "emprunts" DECIMAL(65,30),
    "fournisseurs" DECIMAL(65,30),
    "cca" DECIMAL(65,30),
    "autresDettes" DECIMAL(65,30),
    "extra" JSONB,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bilans_ouverture_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "config_sociale" (
    "societeId" TEXT NOT NULL,
    "retraite" TEXT,
    "retraiteNum" TEXT,
    "prevoyance" TEXT,
    "prevoyanceNum" TEXT,
    "mutuelle" TEXT,
    "mutuelleNum" TEXT,
    "sante" TEXT,
    "santeTel" TEXT,
    "btp" TEXT,
    "extra" JSONB,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "config_sociale_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "taux_paie" (
    "societeId" TEXT NOT NULL,
    "maj" TEXT,
    "smicH" DECIMAL(65,30),
    "smicJanAn" DECIMAL(65,30),
    "pmss" DECIMAL(65,30),
    "heuresMois" DECIMAL(65,30),
    "effectif" DECIMAL(65,30),
    "at" DECIMAL(65,30),
    "malPat" DECIMAL(65,30),
    "vplSal" DECIMAL(65,30),
    "vplPat" DECIMAL(65,30),
    "vdpSal" DECIMAL(65,30),
    "vdpPat" DECIMAL(65,30),
    "afPat" DECIMAL(65,30),
    "chomPat" DECIMAL(65,30),
    "agsPat" DECIMAL(65,30),
    "csaPat" DECIMAL(65,30),
    "fnalPat" DECIMAL(65,30),
    "t1Sal" DECIMAL(65,30),
    "t1Pat" DECIMAL(65,30),
    "ceg1Sal" DECIMAL(65,30),
    "ceg1Pat" DECIMAL(65,30),
    "t2Sal" DECIMAL(65,30),
    "t2Pat" DECIMAL(65,30),
    "ceg2Sal" DECIMAL(65,30),
    "ceg2Pat" DECIMAL(65,30),
    "cetSal" DECIMAL(65,30),
    "cetPat" DECIMAL(65,30),
    "formPat" DECIMAL(65,30),
    "apprPat" DECIMAL(65,30),
    "dialPat" DECIMAL(65,30),
    "csgD" DECIMAL(65,30),
    "csgND" DECIMAL(65,30),
    "crds" DECIMAL(65,30),
    "assietteCsg" DECIMAL(65,30),
    "rgTmin" DECIMAL(65,30),
    "rgTdelta" DECIMAL(65,30),
    "rgP" DECIMAL(65,30),
    "rgSmicCourant" DECIMAL(65,30),
    "hsRedSal" DECIMAL(65,30),
    "hsDeducPat" DECIMAL(65,30),
    "cfpBulletin" DECIMAL(65,30),
    "extra" JSONB,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "taux_paie_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "qonto_etat" (
    "societeId" TEXT NOT NULL,
    "lastSync" TEXT,
    "lastTry" TEXT,
    "error" TEXT,
    "dernier" JSONB,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qonto_etat_pkey" PRIMARY KEY ("societeId")
);

-- CreateTable
CREATE TABLE "qonto_comptes" (
    "societeId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "nom" TEXT,
    "iban" TEXT,
    "solde" DECIMAL(65,30),

    CONSTRAINT "qonto_comptes_pkey" PRIMARY KEY ("societeId","rang")
);

-- CreateTable
CREATE TABLE "factures" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "numero" TEXT,
    "client" TEXT,
    "clientSiret" TEXT,
    "clientTva" TEXT,
    "clientAdr" TEXT,
    "date" TEXT,
    "echeance" TEXT,
    "taux" DECIMAL(65,30),
    "payee" BOOLEAN NOT NULL DEFAULT false,
    "datePaiement" TEXT,
    "relances" TEXT[],
    "devisNum" TEXT,
    "importee" BOOLEAN NOT NULL DEFAULT false,
    "fichierId" TEXT,
    "fichierNom" TEXT,
    "totauxHt" DECIMAL(65,30),
    "totauxTva" DECIMAL(65,30),
    "totauxTtc" DECIMAL(65,30),
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "factures_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "facture_lignes" (
    "societeId" TEXT NOT NULL,
    "factureId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "designation" TEXT,
    "qte" DECIMAL(65,30),
    "pu" DECIMAL(65,30),
    "pid" TEXT,
    "extra" JSONB,

    CONSTRAINT "facture_lignes_pkey" PRIMARY KEY ("societeId","factureId","rang")
);

-- CreateTable
CREATE TABLE "devis" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "numero" TEXT,
    "client" TEXT,
    "clientSiret" TEXT,
    "clientTva" TEXT,
    "clientAdr" TEXT,
    "date" TEXT,
    "validite" TEXT,
    "taux" DECIMAL(65,30),
    "statut" TEXT,
    "factureNum" TEXT,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "devis_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "devis_lignes" (
    "societeId" TEXT NOT NULL,
    "devisId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "designation" TEXT,
    "qte" DECIMAL(65,30),
    "pu" DECIMAL(65,30),
    "pid" TEXT,
    "extra" JSONB,

    CONSTRAINT "devis_lignes_pkey" PRIMARY KEY ("societeId","devisId","rang")
);

-- CreateTable
CREATE TABLE "clients" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "nom" TEXT,
    "siret" TEXT,
    "tva" TEXT,
    "email" TEXT,
    "tel" TEXT,
    "adresse" TEXT,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "achats" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "type" TEXT,
    "date" TEXT,
    "fournisseur" TEXT,
    "libelle" TEXT,
    "ht" DECIMAL(65,30),
    "tva" DECIMAL(65,30),
    "droits" DECIMAL(65,30),
    "base" DECIMAL(65,30),
    "tvaImport" DECIMAL(65,30),
    "cat" TEXT,
    "justifId" TEXT,
    "justifNom" TEXT,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "achats_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "achat_produits" (
    "societeId" TEXT NOT NULL,
    "achatId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "pid" TEXT,
    "qte" DECIMAL(65,30),
    "montant" DECIMAL(65,30),
    "extra" JSONB,

    CONSTRAINT "achat_produits_pkey" PRIMARY KEY ("societeId","achatId","rang")
);

-- CreateTable
CREATE TABLE "produits" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "nom" TEXT,
    "ref" TEXT,
    "prixVente" DECIMAL(65,30),
    "seuil" DECIMAL(65,30),
    "stockInit" DECIMAL(65,30),
    "coutInit" DECIMAL(65,30),
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "produits_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "banque" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "date" TEXT,
    "libelle" TEXT,
    "montant" DECIMAL(65,30),
    "lienType" TEXT,
    "lienId" TEXT,
    "lienIds" TEXT[],
    "lienAuto" BOOLEAN,
    "lienLab" TEXT,
    "justifId" TEXT,
    "justifNom" TEXT,
    "justifPieceId" TEXT,
    "qontoId" TEXT,
    "tva" DECIMAL(65,30),
    "operation" TEXT,
    "note" TEXT,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "banque_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "pieces" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "fileId" TEXT,
    "name" TEXT,
    "mime" TEXT,
    "ajoute" TEXT,
    "status" TEXT,
    "err" TEXT,
    "sens" TEXT,
    "fournisseur" TEXT,
    "numero" TEXT,
    "date" TEXT,
    "echeance" TEXT,
    "ht" DECIMAL(65,30),
    "tva" DECIMAL(65,30),
    "ttc" DECIMAL(65,30),
    "ttcGuess" DECIMAL(65,30),
    "devise" TEXT,
    "description" TEXT,
    "categorie" TEXT,
    "fiable" BOOLEAN,
    "par" TEXT,
    "texte" TEXT,
    "montants" DECIMAL(65,30)[],
    "bankId" TEXT,
    "achatId" TEXT,
    "qontoAttachmentId" TEXT,
    "qontoInvoiceId" TEXT,
    "iaPaiement" TEXT,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pieces_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "fichiers" (
    "id" TEXT NOT NULL,
    "societeId" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "taille" INTEGER NOT NULL,
    "empreinte" TEXT,
    "deposePar" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fichiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salaries" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "nom" TEXT,
    "emploi" TEXT,
    "classification" TEXT,
    "entree" TEXT,
    "sortie" TEXT,
    "contrat" TEXT,
    "statut" TEXT,
    "sexe" TEXT,
    "naissance" TEXT,
    "nationalite" TEXT,
    "titreType" TEXT,
    "titreNum" TEXT,
    "suivi" TEXT,
    "secu" TEXT,
    "salaireBase" DECIMAL(65,30),
    "heures" DECIMAL(65,30),
    "tauxHoraire" DECIMAL(65,30),
    "pas" DECIMAL(65,30),
    "at" DECIMAL(65,30),
    "mutuelleSal" DECIMAL(65,30),
    "mutuellePat" DECIMAL(65,30),
    "prevSalPct" DECIMAL(65,30),
    "prevPatPct" DECIMAL(65,30),
    "prevSal" DECIMAL(65,30),
    "prevPat" DECIMAL(65,30),
    "carteNumero" TEXT,
    "carteDemande" TEXT,
    "carteRecue" TEXT,
    "carteExpiration" TEXT,
    "carteDesactivee" BOOLEAN,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salaries_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "visites_medicales" (
    "societeId" TEXT NOT NULL,
    "salarieId" TEXT NOT NULL,
    "k" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "date" TEXT,
    "type" TEXT,
    "avis" TEXT,
    "prochaine" TEXT,
    "extra" JSONB,

    CONSTRAINT "visites_medicales_pkey" PRIMARY KEY ("societeId","salarieId","rang")
);

-- CreateTable
CREATE TABLE "bulletins" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "mois" TEXT,
    "salarie" TEXT,
    "salId" TEXT,
    "brut" DECIMAL(65,30),
    "net" DECIMAL(65,30),
    "pas" DECIMAL(65,30),
    "cotSal" DECIMAL(65,30),
    "cotPat" DECIMAL(65,30),
    "genere" BOOLEAN NOT NULL DEFAULT false,
    "datePaie" TEXT,
    "tauxMaj" TEXT,
    "varMois" TEXT,
    "varHs25" DECIMAL(65,30),
    "varHs50" DECIMAL(65,30),
    "varPrime" DECIMAL(65,30),
    "varAbsence" DECIMAL(65,30),
    "varDatePaie" TEXT,
    "dsnFichier" TEXT,
    "dsnNet" DECIMAL(65,30),
    "dsnPas" DECIMAL(65,30),
    "dsnRnf" DECIMAL(65,30),
    "dsnBrut" DECIMAL(65,30),
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bulletins_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "bulletin_details" (
    "societeId" TEXT NOT NULL,
    "bulletinId" TEXT NOT NULL,
    "brut" DECIMAL(65,30),
    "base" DECIMAL(65,30),
    "hs25" DECIMAL(65,30),
    "hs50" DECIMAL(65,30),
    "prime" DECIMAL(65,30),
    "abs" DECIMAL(65,30),
    "heures" DECIMAL(65,30),
    "tauxH" DECIMAL(65,30),
    "cotSal" DECIMAL(65,30),
    "cotPat" DECIMAL(65,30),
    "netAvant" DECIMAL(65,30),
    "netImp" DECIMAL(65,30),
    "pasT" DECIMAL(65,30),
    "pas" DECIMAL(65,30),
    "net" DECIMAL(65,30),
    "netSocial" DECIMAL(65,30),
    "cout" DECIMAL(65,30),
    "pmss" DECIMAL(65,30),
    "extra" JSONB,

    CONSTRAINT "bulletin_details_pkey" PRIMARY KEY ("societeId","bulletinId")
);

-- CreateTable
CREATE TABLE "bulletin_lignes" (
    "societeId" TEXT NOT NULL,
    "bulletinId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "g" TEXT,
    "lab" TEXT,
    "base" DECIMAL(65,30),
    "ts" DECIMAL(65,30),
    "tp" DECIMAL(65,30),
    "s" DECIMAL(65,30),
    "p" DECIMAL(65,30),
    "extra" JSONB,

    CONSTRAINT "bulletin_lignes_pkey" PRIMARY KEY ("societeId","bulletinId","rang")
);

-- CreateTable
CREATE TABLE "documents" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "type" TEXT,
    "nom" TEXT,
    "dateDoc" TEXT,
    "expire" TEXT,
    "note" TEXT,
    "fichierId" TEXT,
    "fichierNom" TEXT,
    "fichierType" TEXT,
    "fichierTaille" INTEGER,
    "ajoute" TEXT,
    "archive" BOOLEAN NOT NULL DEFAULT false,
    "lignee" TEXT,
    "remplaceLe" TEXT,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "immobilisations" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "libelle" TEXT,
    "compte" TEXT,
    "valeur" DECIMAL(65,30),
    "dateAcq" TEXT,
    "dateService" TEXT,
    "duree" DECIMAL(65,30),
    "mode" TEXT,
    "horsBanque" BOOLEAN NOT NULL DEFAULT false,
    "tva" DECIMAL(65,30),
    "bankId" TEXT,
    "sortieDate" TEXT,
    "sortiePrix" DECIMAL(65,30),
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "immobilisations_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateTable
CREATE TABLE "ecritures_inventaire" (
    "societeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "type" TEXT,
    "annee" INTEGER,
    "libelle" TEXT,
    "montant" DECIMAL(65,30),
    "tva" DECIMAL(65,30),
    "compte" TEXT,
    "taux" DECIMAL(65,30),
    "ref" TEXT,
    "pct" DECIMAL(65,30),
    "cle" TEXT,
    "ttc" DECIMAL(65,30),
    "douteuse" BOOLEAN,
    "extra" JSONB,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ecritures_inventaire_pkey" PRIMARY KEY ("societeId","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "utilisateurs_identifiant_key" ON "utilisateurs"("identifiant");

-- CreateIndex
CREATE INDEX "codes_secours_utilisateurId_idx" ON "codes_secours"("utilisateurId");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_jeton_key" ON "sessions"("jeton");

-- CreateIndex
CREATE INDEX "sessions_utilisateurId_idx" ON "sessions"("utilisateurId");

-- CreateIndex
CREATE INDEX "sessions_expireLe_idx" ON "sessions"("expireLe");

-- CreateIndex
CREATE INDEX "acces_societes_societeId_idx" ON "acces_societes"("societeId");

-- CreateIndex
CREATE INDEX "journal_securite_date_idx" ON "journal_securite"("date");

-- CreateIndex
CREATE INDEX "journal_securite_identifiant_idx" ON "journal_securite"("identifiant");

-- CreateIndex
CREATE INDEX "factures_societeId_date_idx" ON "factures"("societeId", "date");

-- CreateIndex
CREATE INDEX "factures_societeId_numero_idx" ON "factures"("societeId", "numero");

-- CreateIndex
CREATE INDEX "devis_societeId_date_idx" ON "devis"("societeId", "date");

-- CreateIndex
CREATE INDEX "achats_societeId_date_idx" ON "achats"("societeId", "date");

-- CreateIndex
CREATE INDEX "banque_societeId_date_idx" ON "banque"("societeId", "date");

-- CreateIndex
CREATE INDEX "banque_societeId_qontoId_idx" ON "banque"("societeId", "qontoId");

-- CreateIndex
CREATE INDEX "pieces_societeId_bankId_idx" ON "pieces"("societeId", "bankId");

-- CreateIndex
CREATE INDEX "pieces_societeId_fileId_idx" ON "pieces"("societeId", "fileId");

-- CreateIndex
CREATE INDEX "fichiers_societeId_idx" ON "fichiers"("societeId");

-- CreateIndex
CREATE INDEX "bulletins_societeId_mois_idx" ON "bulletins"("societeId", "mois");

-- CreateIndex
CREATE INDEX "ecritures_inventaire_societeId_annee_idx" ON "ecritures_inventaire"("societeId", "annee");

-- AddForeignKey
ALTER TABLE "codes_secours" ADD CONSTRAINT "codes_secours_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acces_societes" ADD CONSTRAINT "acces_societes_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acces_societes" ADD CONSTRAINT "acces_societes_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bilans_ouverture" ADD CONSTRAINT "bilans_ouverture_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "config_sociale" ADD CONSTRAINT "config_sociale_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "taux_paie" ADD CONSTRAINT "taux_paie_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qonto_etat" ADD CONSTRAINT "qonto_etat_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qonto_comptes" ADD CONSTRAINT "qonto_comptes_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factures" ADD CONSTRAINT "factures_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facture_lignes" ADD CONSTRAINT "facture_lignes_societeId_factureId_fkey" FOREIGN KEY ("societeId", "factureId") REFERENCES "factures"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devis" ADD CONSTRAINT "devis_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devis_lignes" ADD CONSTRAINT "devis_lignes_societeId_devisId_fkey" FOREIGN KEY ("societeId", "devisId") REFERENCES "devis"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "achats" ADD CONSTRAINT "achats_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "achat_produits" ADD CONSTRAINT "achat_produits_societeId_achatId_fkey" FOREIGN KEY ("societeId", "achatId") REFERENCES "achats"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "produits" ADD CONSTRAINT "produits_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banque" ADD CONSTRAINT "banque_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fichiers" ADD CONSTRAINT "fichiers_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visites_medicales" ADD CONSTRAINT "visites_medicales_societeId_salarieId_fkey" FOREIGN KEY ("societeId", "salarieId") REFERENCES "salaries"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulletins" ADD CONSTRAINT "bulletins_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulletin_details" ADD CONSTRAINT "bulletin_details_societeId_bulletinId_fkey" FOREIGN KEY ("societeId", "bulletinId") REFERENCES "bulletins"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulletin_lignes" ADD CONSTRAINT "bulletin_lignes_societeId_bulletinId_fkey" FOREIGN KEY ("societeId", "bulletinId") REFERENCES "bulletins"("societeId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "immobilisations" ADD CONSTRAINT "immobilisations_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecritures_inventaire" ADD CONSTRAINT "ecritures_inventaire_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "societes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
