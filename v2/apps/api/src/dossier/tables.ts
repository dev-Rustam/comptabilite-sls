import type { Collection, Reglage } from '@compta/engine';
import {
  type Champ,
  type Forme,
  booleen,
  dans,
  decimal,
  decimaux,
  entier,
  liste,
  objet,
  paire,
  texte,
  textes,
  unique,
} from './champs';

/**
 * Où va chaque champ des fiches de la v1 : une table par liste, une colonne
 * par champ (même nom, sauf mention). Un champ qui n'est pas décrit ici, ou
 * dont la valeur n'a pas le type attendu, est gardé dans la colonne `extra`.
 */

/** Une liste d'une société et sa table. */
export interface TableListe {
  /** Nom du modèle Prisma (première lettre en minuscule). */
  modele: string;
  forme: Forme;
}

const T = texte();
const D = decimal();
const I = entier();
const B = booleen();

const forme = (champs: Record<string, Champ>): Forme => ({ champs });

/** Une ligne de facture ou de devis. */
const LIGNE_VENTE = { desc: T, qte: D, pu: D, pid: T };

/** Ce que la v2 ajoute aux documents de la v1. */
const SUIVI = { suivi: T, remarque: T };
/** Répartition d'un document sur plusieurs comptes (table fille). */
const VENTILATION = {
  ventilation: liste('ventilation', { compte: T, libelle: T, ht: D, tva: D }),
};

/** Les douze listes d'une société (mêmes noms qu'en v1). */
export const LISTES: Readonly<Record<Collection, TableListe>> = {
  factures: {
    modele: 'facture',
    forme: forme({
      numero: T,
      client: T,
      clientSiret: T,
      clientTva: T,
      clientAdr: T,
      date: T,
      echeance: T,
      taux: D,
      payee: B,
      datePaiement: T,
      relances: textes(),
      devisNum: T,
      importee: B,
      fichier: objet({ id: dans(T, 'fichierId'), name: dans(T, 'fichierNom') }),
      totaux: objet({
        ht: dans(D, 'totauxHt'),
        tva: dans(D, 'totauxTva'),
        ttc: dans(D, 'totauxTtc'),
      }),
      lignes: liste('lignes', LIGNE_VENTE),
      ...SUIVI,
      ...VENTILATION,
    }),
  },
  devis: {
    modele: 'devis',
    forme: forme({
      numero: T,
      client: T,
      clientSiret: T,
      clientTva: T,
      clientAdr: T,
      date: T,
      validite: T,
      taux: D,
      statut: T,
      factureNum: T,
      lignes: liste('lignes', LIGNE_VENTE),
    }),
  },
  clients: {
    modele: 'client',
    forme: forme({ nom: T, siret: T, tva: T, email: T, tel: T, adresse: T }),
  },
  achats: {
    modele: 'achat',
    forme: forme({
      type: T,
      date: T,
      fournisseur: T,
      libelle: T,
      ht: D,
      tva: D,
      droits: D,
      base: D,
      tvaImport: D,
      cat: T,
      justif: objet({ id: dans(T, 'justifId'), name: dans(T, 'justifNom') }),
      produits: liste('produits', { pid: T, qte: D, montant: D }),
      ...SUIVI,
      ...VENTILATION,
    }),
  },
  produits: {
    modele: 'produit',
    forme: forme({ nom: T, ref: T, prixVente: D, seuil: D, stockInit: D, coutInit: D }),
  },
  banque: {
    modele: 'ligneBanque',
    forme: forme({
      date: T,
      libelle: T,
      montant: D,
      lien: objet({
        type: dans(T, 'lienType'),
        id: dans(T, 'lienId'),
        ids: dans(textes(), 'lienIds'),
        auto: dans(B, 'lienAuto'),
        lab: dans(T, 'lienLab'),
      }),
      justif: objet({
        id: dans(T, 'justifId'),
        name: dans(T, 'justifNom'),
        pieceId: dans(T, 'justifPieceId'),
      }),
      qontoId: T,
      tva: D,
      operation: T,
      note: T,
      ...SUIVI,
      ...VENTILATION,
    }),
  },
  pieces: {
    modele: 'piece',
    forme: forme({
      fileId: T,
      name: T,
      mime: T,
      ajoute: T,
      status: T,
      err: T,
      sens: T,
      fournisseur: T,
      numero: T,
      date: T,
      echeance: T,
      ht: D,
      tva: D,
      ttc: D,
      ttcGuess: D,
      devise: T,
      description: T,
      categorie: T,
      fiable: B,
      par: T,
      texte: T,
      montants: decimaux(),
      bankId: T,
      achatId: T,
      qontoAttachmentId: T,
      qontoInvoiceId: T,
      iaPaiement: T,
      ...SUIVI,
    }),
  },
  salaries: {
    modele: 'salarie',
    forme: forme({
      nom: T,
      emploi: T,
      classification: T,
      entree: T,
      sortie: T,
      contrat: T,
      statut: T,
      sexe: T,
      naissance: T,
      nationalite: T,
      titreType: T,
      titreNum: T,
      suivi: T,
      secu: T,
      salaireBase: D,
      heures: D,
      tauxHoraire: D,
      pas: D,
      at: D,
      mutuelleSal: D,
      mutuellePat: D,
      prevSalPct: D,
      prevPatPct: D,
      prevSal: D,
      prevPat: D,
      carte: objet({
        numero: dans(T, 'carteNumero'),
        demande: dans(T, 'carteDemande'),
        recue: dans(T, 'carteRecue'),
        expiration: dans(T, 'carteExpiration'),
        desactivee: dans(B, 'carteDesactivee'),
      }),
      visites: liste('visites', { k: T, date: T, type: T, avis: T, prochaine: T }),
    }),
  },
  paie: {
    modele: 'bulletin',
    forme: forme({
      mois: T,
      salarie: T,
      salId: T,
      brut: D,
      net: D,
      pas: D,
      cotSal: D,
      cotPat: D,
      genere: B,
      datePaie: T,
      tauxMaj: T,
      variables: objet({
        mois: dans(T, 'varMois'),
        hs25: dans(D, 'varHs25'),
        hs50: dans(D, 'varHs50'),
        prime: dans(D, 'varPrime'),
        absence: dans(D, 'varAbsence'),
        datePaie: dans(T, 'varDatePaie'),
      }),
      dsn: objet({
        fichier: dans(T, 'dsnFichier'),
        net: dans(D, 'dsnNet'),
        pas: dans(D, 'dsnPas'),
        rnf: dans(D, 'dsnRnf'),
        brut: dans(D, 'dsnBrut'),
      }),
      detail: unique('detail', {
        brut: D,
        base: D,
        hs25: D,
        hs50: D,
        prime: D,
        abs: D,
        heures: D,
        tauxH: D,
        cotSal: D,
        cotPat: D,
        netAvant: D,
        netImp: D,
        pasT: D,
        pas: D,
        net: D,
        netSocial: D,
        cout: D,
        pmss: D,
        lignes: liste('lignes', { g: T, lab: T, base: D, ts: D, tp: D, s: D, p: D }),
      }),
    }),
  },
  documents: {
    modele: 'document',
    forme: forme({
      type: T,
      nom: T,
      dateDoc: T,
      expire: T,
      note: T,
      fichier: objet({
        id: dans(T, 'fichierId'),
        name: dans(T, 'fichierNom'),
        type: dans(T, 'fichierType'),
        size: dans(I, 'fichierTaille'),
      }),
      ajoute: T,
      archive: B,
      lignee: T,
      remplaceLe: T,
    }),
  },
  immos: {
    modele: 'immobilisation',
    forme: forme({
      libelle: T,
      compte: T,
      valeur: D,
      dateAcq: T,
      dateService: T,
      duree: D,
      mode: T,
      horsBanque: B,
      tva: D,
      bankId: T,
      sortie: objet({ date: dans(T, 'sortieDate'), prix: dans(D, 'sortiePrix') }),
    }),
  },
  odinv: {
    modele: 'ecritureInventaire',
    forme: forme({
      type: T,
      annee: I,
      libelle: T,
      montant: D,
      tva: D,
      compte: T,
      taux: D,
      ref: T,
      pct: D,
      cle: T,
      ttc: D,
      douteuse: B,
    }),
  },
};

/** Les noms des listes, dans l'ordre de la v1. */
export const COLLECTIONS = [
  'factures',
  'achats',
  'banque',
  'clients',
  'devis',
  'paie',
  'produits',
  'pieces',
  'salaries',
  'documents',
  'immos',
  'odinv',
] as const satisfies readonly Collection[];

/** Les taux de paie réglables (`config/taux`) : la date de mise à jour, puis un nombre par taux. */
const TAUX = [
  'smicH',
  'smicJanAn',
  'pmss',
  'heuresMois',
  'effectif',
  'at',
  'malPat',
  'vplSal',
  'vplPat',
  'vdpSal',
  'vdpPat',
  'afPat',
  'chomPat',
  'agsPat',
  'csaPat',
  'fnalPat',
  't1Sal',
  't1Pat',
  'ceg1Sal',
  'ceg1Pat',
  't2Sal',
  't2Pat',
  'ceg2Sal',
  'ceg2Pat',
  'cetSal',
  'cetPat',
  'formPat',
  'apprPat',
  'dialPat',
  'csgD',
  'csgND',
  'crds',
  'assietteCsg',
  'rgTmin',
  'rgTdelta',
  'rgP',
  'rgSmicCourant',
  'hsRedSal',
  'hsDeducPat',
  'cfpBulletin',
] as const;

/** Un réglage d'une société (`config/…` en v1) et sa table d'une ligne par société. */
export interface TableReglage {
  modele: string;
  forme: Forme;
  /** Nom du réglage dans le dossier lu par le moteur. */
  dossier: 'cfg' | 'taux' | 'ouv' | 'soc';
}

export const REGLAGES: Readonly<Record<Reglage, TableReglage>> = {
  /** La fiche de la société : ses colonnes sont dans la table des sociétés. */
  societe: {
    modele: 'societe',
    dossier: 'cfg',
    forme: forme({
      nom: T,
      forme: T,
      adr: T,
      ville: T,
      siret: T,
      tvai: T,
      rcs: T,
      iban: T,
      mail: T,
      pref: T,
      next: I,
      delai: I,
      prefDevis: T,
      nextDevis: I,
      soldeBanque: D,
      soldeDate: T,
      isReduit: T,
      isPlafond: D,
      naf: T,
      convention: T,
      idcc: textes(),
      creation: T,
      dirigeant: T,
      presentation: T,
      demande: T,
      prevNc: paire('prevNcSal', 'prevNcPat'),
      prevCa: paire('prevCaSal', 'prevCaPat'),
    }),
  },
  taux: {
    modele: 'tauxPaie',
    dossier: 'taux',
    forme: forme({ maj: T, ...Object.fromEntries(TAUX.map((cle) => [cle, D])) }),
  },
  ouverture: {
    modele: 'bilanOuverture',
    dossier: 'ouv',
    forme: forme({
      annee: I,
      capital: D,
      reserveLegale: D,
      reserves: D,
      ran: D,
      immoBrut: D,
      immoAmort: D,
      immoFin: D,
      banque: D,
      clients: D,
      autresCreances: D,
      emprunts: D,
      fournisseurs: D,
      cca: D,
      autresDettes: D,
    }),
  },
  social: {
    modele: 'configSociale',
    dossier: 'soc',
    forme: forme({
      retraite: T,
      retraiteNum: T,
      prevoyance: T,
      prevoyanceNum: T,
      mutuelle: T,
      mutuelleNum: T,
      sante: T,
      santeTel: T,
      btp: T,
    }),
  },
};
