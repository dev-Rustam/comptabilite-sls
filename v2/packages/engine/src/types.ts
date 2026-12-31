/**
 * Les données d'une société, telles que la v1 les stockait.
 *
 * Les noms des champs sont ceux de la v1 : le moteur reprend ses calculs à
 * l'identique et les mêmes données servent à comparer les deux versions.
 * Presque tout est facultatif, parce que d'anciennes fiches peuvent être
 * incomplètes : le moteur les accepte comme la v1 les acceptait.
 */
import type { Nombre } from './nombres';
import type { Taux } from './paie';

/** Fichier joint (justificatif, facture importée…). */
export interface FichierJoint {
  id: string;
  name?: string;
}

/** Une part du montant d'un document, rangée dans un compte (nouveauté de la v2). */
export interface LigneVentilation {
  /** Numéro de compte : 6063, 707… */
  compte: string;
  libelle?: string;
  /** Hors taxe. Négatif pour une remise ou une commission retenue. */
  ht: Nombre;
  /** TVA de la ligne : seulement pour une opération bancaire. */
  tva?: Nombre;
}

/** Ce que la v2 ajoute aux documents de la v1. Absent : le document se comporte comme en v1. */
export interface SuiviDocument {
  ventilation?: LigneVentilation[] | null;
  /** pret, a_valider ou archive (vide : dans la boîte de réception). */
  suivi?: string;
  /** Note libre sur le document. */
  remarque?: string;
}

// ───────────── Ventes ─────────────

export interface LigneVente {
  desc?: string;
  qte?: Nombre;
  pu?: Nombre;
  /** Produit du stock, s'il y en a un. */
  pid?: string | null;
  /**
   * Produit vendu sans que son achat soit dans le stock (v2) : la vente compte
   * dans ses ventes et sa marge, mais rien ne sort du stock. « confirme » : la
   * personne l'a redit alors qu'un achat pouvait le contredire.
   */
  dejaVendu?: boolean | 'confirme';
}

/**
 * Où en est le rangement des articles d'une facture dans le stock (v2) :
 * « ranges » quand ils ont été vérifiés, « aucun » quand rien n'y va.
 */
export type SuiviArticles = 'ranges' | 'aucun';

export interface Totaux {
  ht?: Nombre;
  tva?: Nombre;
  ttc?: Nombre;
}

export interface Facture extends SuiviDocument {
  id: string;
  numero?: string;
  client?: string;
  clientSiret?: string;
  clientTva?: string;
  clientAdr?: string;
  /** AAAA-MM-JJ. */
  date?: string;
  echeance?: string;
  /** Taux de TVA en % (vide = 20). */
  taux?: Nombre;
  lignes?: LigneVente[];
  payee?: boolean;
  datePaiement?: string;
  relances?: string[];
  devisNum?: string;
  fichier?: FichierJoint | null;
  importee?: boolean;
  /** Totaux lus sur une facture importée : ils priment sur le calcul des lignes. */
  totaux?: Totaux | null;
  /** Virements que tu as retirés de cette facture : le rapprochement automatique ne les remet pas (v2). */
  ecartes?: string[];
  articles?: SuiviArticles;
  /** Client professionnel ou particulier : certaines mentions n'ont de sens que pour un professionnel (v2). */
  clientGenre?: GenreClient;
  /** Version du modèle de facture prise à la création ; vide : présentation d'origine (v2). */
  modele?: string;
}

export interface Devis {
  id: string;
  numero?: string;
  client?: string;
  clientSiret?: string;
  clientTva?: string;
  clientAdr?: string;
  date?: string;
  validite?: string;
  taux?: Nombre;
  lignes?: LigneVente[];
  /** envoye, accepte, refuse ou facture. */
  statut?: string;
  factureNum?: string;
  clientGenre?: GenreClient;
  modele?: string;
}

/** Un client professionnel, ou un particulier (v2). */
export type GenreClient = 'pro' | 'particulier';

export interface Client {
  id: string;
  nom?: string;
  siret?: string;
  tva?: string;
  email?: string;
  tel?: string;
  adresse?: string;
  /** Professionnel ou particulier (v2) ; vide : pas encore dit. */
  genre?: GenreClient;
}

// ───────────── Achats et stock ─────────────

export interface ProduitAchete {
  pid?: string | null;
  qte?: Nombre;
  montant?: Nombre;
  /** Le nom de l'article sur la facture (v2). */
  desc?: string;
  /** Article qui ne va pas dans le stock (v2) : son montant sort du coût des autres. */
  horsStock?: boolean;
}

export interface Achat extends SuiviDocument {
  id: string;
  /** import (hors UE), france (France et UE) ou frais (transitaire, transport…). */
  type?: string;
  date?: string;
  fournisseur?: string;
  libelle?: string;
  ht?: Nombre;
  tva?: Nombre;
  droits?: Nombre;
  /** Import : base de la TVA et TVA autoliquidée. */
  base?: Nombre;
  tvaImport?: Nombre;
  /** Catégorie comptable choisie. */
  cat?: string;
  justif?: FichierJoint | null;
  produits?: ProduitAchete[];
  articles?: SuiviArticles;
  /** Justificatif d'origine. */
  pieceId?: string;
  /** Paiements que tu as décochés : le rapprochement automatique ne les remet pas (v2). */
  ecartes?: string[];
  /** Un avoir reçu : ses montants sont négatifs (v2). */
  avoir?: boolean;
  /** L'achat que cet avoir annule ou réduit, s'il est connu (v2). */
  avoirDe?: string;
  /**
   * TVA écrite sur la facture (v2), quand on n'en déduit qu'une partie ou quand on a choisi de tout
   * déduire malgré la règle. Le hors taxe et la TVA de l'achat sont ceux qui sont comptés.
   */
  tvaFacture?: Nombre;
  /** Une note de frais : la personne qui a payé, à rembourser (v2). */
  avance?: Personne;
  /** Ce que la feuille de note de frais montre en plus (v2). */
  detailFrais?: DetailFrais;
}

/** Les tableaux d'une feuille de note de frais (v2). */
export type RubriqueFrais = 'deplacement' | 'repas' | 'hebergement' | 'autres';

/** Une note de frais : sa rubrique, sa quantité, ou le trajet fait en voiture (v2). */
export interface DetailFrais {
  /** Choisie à la main ; sinon elle est devinée. */
  rubrique?: RubriqueFrais;
  /** Nombre de repas, de nuits… ; 1 si rien n'est dit. */
  quantite?: Nombre;
  /** Trajet avec sa propre voiture : la distance et l'indemnité par kilomètre, tapées à la main. */
  km?: Nombre;
  taux?: Nombre;
  vehicule?: string;
}

/** Une personne de l'entreprise qui avance des frais (v2). */
export interface Personne {
  genre: 'salarie' | 'associe' | 'dirigeant' | 'autre';
  /** Identifiant du salarié, ou clé de l'associé ; vide pour le dirigeant et les autres. */
  id: string;
  /** Son nom au moment où la note est faite. */
  nom: string;
}

/** Qui a payé : la carte de la société, ou la personne avec son argent (v2). */
export type MoyenDepot = 'carte' | 'perso';

/** Un justificatif envoyé par un lien temporaire : par qui, et ce qui a été tapé (v2). */
export interface DepotParLien {
  qui: Personne;
  moyen: MoyenDepot;
  ttc: Nombre;
  motif?: string;
}

export interface Produit {
  id: string;
  nom?: string;
  ref?: string;
  prixVente?: Nombre;
  seuil?: Nombre;
  stockInit?: Nombre;
  coutInit?: Nombre;
}

// ───────────── Banque et justificatifs ─────────────

export interface Lien {
  /** inv (facture), buy (achat) ou other (catégorie ou compte). */
  type: string;
  id: string;
  /** Un virement pour plusieurs factures. */
  ids?: string[];
  auto?: boolean;
  lab?: string;
}

export interface LigneBanque extends SuiviDocument {
  id: string;
  date?: string;
  libelle?: string;
  /** Positif pour un encaissement, négatif pour une dépense. */
  montant?: Nombre;
  lien?: Lien | null;
  justif?: (FichierJoint & { pieceId?: string }) | null;
  qontoId?: string;
  tva?: Nombre;
  operation?: string;
  note?: string;
  /**
   * Le client ou le fournisseur, pour un règlement classé en 411 ou 401 sans facture ici (v2).
   * Vide : ce paiement a été proposé comme règlement d'une facture d'avant, et refusé.
   */
  tiers?: string;
  /** La personne dont ce paiement rembourse les notes de frais (v2). */
  frais?: Personne;
}

/** Une part du montant d'une ligne de Banque bis (v2). */
export interface VentilationBis {
  /** Numéro de compte : 6063, 707… */
  compte?: string;
  libelle?: string;
  /** Part du montant payé, TVA comprise. Négative pour une remise ou une commission retenue. */
  ttc?: Nombre;
  /** Taux de TVA, en %. */
  taux?: Nombre;
  /** TVA écrite sur la facture. */
  tva?: Nombre;
  /** `oui`, `80` (carburant d'une voiture), `non`, ou `auto` (TVA autoliquidée). */
  recup?: string;
}

/**
 * Une ligne de Banque bis, dans l'onglet Situation (v2) : un paiement ou un encaissement, présumé
 * avoir sa facture en papier. Elle vit à côté de Banque : l'une ne change jamais l'autre.
 */
export interface LigneBis {
  id: string;
  date?: string;
  libelle?: string;
  /** Positif pour un encaissement, négatif pour une dépense. */
  montant?: Nombre;
  /** `banque` ou `caisse`. */
  journal?: string;
  /** Numéro de pièce à recopier sur le papier. */
  numero?: string;
  /** La répartition choisie ; vide : celle que le logiciel propose. */
  ventilation?: VentilationBis[] | null;
  /** Le comptable a validé la répartition. */
  validee?: boolean;
  /** Le papier n'a pas été retrouvé. */
  papierManquant?: boolean;
  /** Le document, si on l'a joint quand même. */
  justif?: FichierJoint | null;
  /** L'opération de Banque d'où vient la ligne. */
  banqueId?: string;
  /** D'où vient une répartition pas encore validée : `facture` (sa vraie TVA) ou `banque` (son compte). */
  origine?: string;
  /** Retirée : elle ne compte plus, et son numéro n'est pas redonné. */
  retiree?: boolean;
  note?: string;
}

/** Le stock compté à la main à une fin d'année, pour la Situation (v2). */
export interface StockCompte {
  annee?: Nombre;
  montant?: Nombre;
}

/** Les réglages de la Situation (v2). */
export interface ConfigSituation {
  stocks?: StockCompte[];
}

/** Où en est une ligne de Banque bis : validée par le comptable, ou proposée avec plus ou moins de certitude. */
export type EtatBis = 'validee' | 'sur' | 'verifier' | 'inconnu';

/** Une part d'une ligne de Banque bis, telle qu'elle passe en comptabilité. */
export interface PartBis {
  compte: string;
  libelle: string;
  /** Hors taxe, avec la TVA qu'on ne récupère pas. */
  ht: number;
  /** TVA déduite (dépense) ou collectée (vente). */
  tva: number;
  /** TVA autoliquidée : due et déduite. */
  auto: number;
  taux: number;
}

/**
 * Ce qui fait d'un dossier une « situation » : tous les documents se calculent alors depuis Banque
 * bis. Absent d'un dossier ordinaire, dont aucun calcul ne change (v2).
 */
export interface MarqueBis {
  /** Pour chaque ligne : son numéro, son journal et sa répartition. */
  lignes: Readonly<
    Record<
      string,
      {
        numero: string;
        caisse: boolean;
        /** Ce que le journal met dans « Justificatif » : le fichier joint, le papier, ou « MANQUANT ». */
        piece: string;
        etat: EtatBis;
        V: PartBis[];
      }
    >
  >;
  /** Les ventes et les achats qu'on lit dans Banque bis, pour les deux tableaux du même nom. */
  ventes: Facture[];
  achats: Achat[];
  /** Le dossier d'origine : son stock sert quand il n'a pas été compté à la main. */
  origine: Dossier;
  /** Stock compté à la main, par date (AAAA-12-31). */
  stocks: Readonly<Record<string, number>>;
}

export interface Piece extends Omit<SuiviDocument, 'ventilation'> {
  id: string;
  fileId?: string;
  name?: string;
  mime?: string;
  ajoute?: string;
  /** a_lire, lue, a_saisir ou erreur. */
  status?: string;
  err?: string;
  /** achat, vente, avoir ou autre. */
  sens?: string;
  fournisseur?: string;
  numero?: string;
  date?: string;
  echeance?: string;
  ht?: Nombre;
  tva?: Nombre;
  ttc?: Nombre;
  ttcGuess?: Nombre;
  /**
   * Monnaie écrite sur la facture, notée seulement si ce n'est pas l'euro (v2).
   * Les montants de la fiche, eux, sont toujours en euros.
   */
  devise?: string;
  description?: string;
  categorie?: string;
  fiable?: boolean | null;
  par?: string;
  texte?: string | null;
  montants?: number[];
  bankId?: string | null;
  achatId?: string | null;
  /** Paiements que tu as décochés : le rapprochement automatique ne les remet pas (v2). */
  ecartes?: string[];
  /** Tu as dit que ce document est une vraie facture, même s'il parle d'avoir (v2). */
  pasAvoir?: boolean;
  /** Avoir : la facture reçue qu'il annule, quand aucune des deux n'est dans les achats (v2). */
  annule?: string;
  /** Déposé par un lien temporaire (v2). */
  depot?: DepotParLien;
  qontoAttachmentId?: string;
  qontoInvoiceId?: string;
  iaPaiement?: string | null;
}

// ───────────── Social ─────────────

export interface VisiteMedicale {
  k?: string;
  date?: string;
  type?: string;
  avis?: string;
  prochaine?: string;
}

export interface CarteBtp {
  numero?: string;
  demande?: string;
  recue?: string;
  expiration?: string;
  desactivee?: boolean;
}

export interface Salarie {
  id: string;
  nom?: string;
  emploi?: string;
  classification?: string;
  entree?: string;
  sortie?: string;
  contrat?: string;
  /** noncadre ou cadre. */
  statut?: string;
  sexe?: string;
  naissance?: string;
  nationalite?: string;
  titreType?: string;
  titreNum?: string;
  /** vip, vipa ou sir. */
  suivi?: string;
  secu?: string;
  salaireBase?: Nombre;
  heures?: Nombre;
  tauxHoraire?: Nombre;
  pas?: Nombre;
  at?: Nombre;
  mutuelleSal?: Nombre;
  mutuellePat?: Nombre;
  prevSalPct?: Nombre;
  prevPatPct?: Nombre;
  prevSal?: Nombre;
  prevPat?: Nombre;
  visites?: VisiteMedicale[];
  carte?: CarteBtp | null;
  // ajoutés par la v2 : mentions du bulletin
  adr?: string;
  /** Code postal et ville. */
  ville?: string;
  matricule?: string;
  /** Date d'ancienneté, si elle n'est pas la date d'entrée. */
  anciennete?: string;
  /** Ce que le salarié avait déjà avant son premier bulletin fait ici. */
  repriseBulletins?: Nombre;
  /** Jours de congé qui lui restaient. */
  repriseConges?: Nombre;
  /** L'année des cumuls ci-dessous. */
  repriseAnnee?: Nombre;
  repriseBrut?: Nombre;
  repriseNet?: Nombre;
  repriseImposable?: Nombre;
  repriseHeures?: Nombre;
}

/** L'identité du salarié au moment du bulletin (v2). */
export interface FicheBulletin {
  adr?: string;
  ville?: string;
  emploi?: string;
  classification?: string;
  statut?: string;
  matricule?: string;
  entree?: string;
  anciennete?: string;
  secu?: string;
}

/** Variables du mois saisies pour calculer un bulletin. */
export interface VariablesPaie {
  mois?: string;
  hs25?: Nombre;
  hs50?: Nombre;
  prime?: Nombre;
  absence?: Nombre;
  datePaie?: string;
}

/** Une ligne de cotisation d'un bulletin. */
export interface LigneBulletin {
  /** Groupe : Santé, Retraite, Famille… */
  g: string;
  lab: string;
  /** Base de calcul (vide pour un montant forfaitaire). */
  base: number | null;
  /** Taux salarié et employeur, en %. */
  ts: number | null;
  tp: number | null;
  /** Part salarié et part employeur, en euros. */
  s: number;
  p: number;
}

/** Résultat du calcul d'un bulletin. */
export interface DetailBulletin {
  brut: number;
  base: number;
  hs25: number;
  hs50: number;
  prime: number;
  abs: number;
  heures: number;
  tauxH: number;
  lignes: LigneBulletin[];
  cotSal: number;
  cotPat: number;
  netAvant: number;
  netImp: number;
  /** Taux de l'impôt à la source, en %. */
  pasT: number;
  pas: number;
  net: number;
  netSocial: number;
  cout: number;
  pmss: number;
}

export interface Bulletin {
  id: string;
  /** AAAA-MM. */
  mois?: string;
  salarie?: string;
  salId?: string;
  brut?: Nombre;
  net?: Nombre;
  pas?: Nombre;
  /** Vide ('' ou absent) : déduites du brut, du net et de l'impôt. */
  cotSal?: Nombre;
  cotPat?: Nombre;
  genere?: boolean;
  datePaie?: string;
  variables?: VariablesPaie;
  /** Résultat du calcul gardé avec le bulletin (`L` : ancien nom de `lignes`). */
  detail?: (Partial<DetailBulletin> & { L?: LigneBulletin[] }) | null;
  tauxMaj?: string;
  dsn?: {
    fichier?: string;
    net?: number | null;
    pas?: number | null;
    rnf?: number | null;
    brut?: number | null;
  } | null;
  // ajoutés par la v2
  /** Net imposable et heures payées d'un bulletin recopié à la main. */
  netImp?: Nombre;
  heures?: Nombre;
  /** Jours de congé acquis et pris dans le mois. */
  congesAcquis?: Nombre;
  congesPris?: Nombre;
  /** Lignes de banque choisies à la main comme virement de ce salaire. */
  virements?: string[];
  fiche?: FicheBulletin | null;
}

// ───────────── Documents et comptabilité ─────────────

export interface DocumentSociete {
  id: string;
  type?: string;
  nom?: string;
  dateDoc?: string;
  expire?: string;
  note?: string;
  fichier?: (FichierJoint & { type?: string; size?: number }) | null;
  ajoute?: string;
  archive?: boolean;
  lignee?: string;
  remplaceLe?: string;
}

export interface Immobilisation {
  id: string;
  libelle?: string;
  compte?: string;
  valeur?: Nombre;
  dateAcq?: string;
  dateService?: string;
  /** Durée en années. */
  duree?: Nombre;
  /** lineaire ou degressif. */
  mode?: string;
  horsBanque?: boolean;
  tva?: Nombre;
  bankId?: string;
  sortie?: { date?: string; prix?: Nombre } | null;
  /** Clé de l'associé qui l'a apporté en nature ; vide si la société l'a acheté (v2). */
  apporteur?: string;
}

/** Écriture d'inventaire saisie (`odinv`). */
export interface EcritureInventaire {
  id: string;
  type?: string;
  annee?: Nombre;
  libelle?: string;
  montant?: Nombre;
  tva?: Nombre;
  compte?: string;
  taux?: Nombre;
  ref?: string;
  pct?: Nombre;
  cle?: string;
  ttc?: Nombre;
  douteuse?: boolean;
}

// ───────────── Réglages ─────────────

/** Une règle de classement de la banque : un mot du libellé, et le compte à proposer. */
export interface RegleBanque {
  mot: string;
  compte: string;
}

/** Fiche de la société (`config/societe`). */
export interface ConfigSociete {
  nom?: string;
  forme?: string;
  adr?: string;
  /** Ancien nom de `adr`, encore lu par le registre du personnel en PDF. */
  adresse?: string;
  ville?: string;
  siret?: string;
  tvai?: string;
  rcs?: string;
  iban?: string;
  mail?: string;
  pref?: string;
  next?: Nombre;
  delai?: Nombre;
  prefDevis?: string;
  nextDevis?: Nombre;
  soldeBanque?: Nombre;
  soldeDate?: string;
  isReduit?: string;
  isPlafond?: Nombre;
  naf?: string;
  convention?: string;
  idcc?: string[];
  creation?: string;
  dirigeant?: string;
  presentation?: string;
  demande?: string;
  /** Modèle des matricules des salariés, par exemple EMP000 (v2). */
  matricule?: string;
  /** Règles de classement écrites dans Banque (v2). */
  regles?: RegleBanque[];
  /** 100 si les véhicules sont des utilitaires : la TVA du carburant se récupère en entier (v2). */
  tvaCarburant?: Nombre;
  /** Dépenses passées de rouge à orange, ou l'inverse, dans le camembert de l'accueil (v2). */
  couleurs?: Record<string, string>;
  /** Prévoyance de la convention : [part salarié, part employeur] en % du brut. */
  prevNc?: number[] | null;
  prevCa?: number[] | null;
}

/** Bilan d'ouverture (`config/ouverture`). */
export interface Ouverture {
  annee?: Nombre;
  capital?: Nombre;
  reserveLegale?: Nombre;
  reserves?: Nombre;
  ran?: Nombre;
  immoBrut?: Nombre;
  immoAmort?: Nombre;
  immoFin?: Nombre;
  banque?: Nombre;
  clients?: Nombre;
  autresCreances?: Nombre;
  emprunts?: Nombre;
  fournisseurs?: Nombre;
  cca?: Nombre;
  autresDettes?: Nombre;
  /** Capital que les associés doivent encore verser au début (456), créance sur les associés (v2). */
  capitalNonVerse?: Nombre;
  /** `oui` : la société a été créée pendant ce premier exercice, il n'y a pas de bilan avant (v2). */
  nouvelle?: string;
  /** Ce que devait chaque client et ce qui était dû à chaque fournisseur au début (v2). */
  tiers?: SoldeTiers[];
}

/** Le solde d'un client (411) ou d'un fournisseur (401) au début du premier exercice (v2). */
export interface SoldeTiers {
  /** `411` ou `401`. */
  compte?: string;
  /** Numéro du compte auxiliaire dans l'ancien logiciel. */
  code?: string;
  nom?: string;
  /** Ce que le client doit, ou ce qui est dû au fournisseur (négatif dans l'autre sens). */
  montant?: Nombre;
}

/**
 * Un associé ou un actionnaire, avec ce que demande le tableau 2033-F
 * (formulaire n° 2033-F-SD 2026, impots.gouv.fr) (v2).
 */
export interface Associe {
  /** Relie l'associé aux biens qu'il a apportés ; donnée une fois, elle ne change plus. */
  cle?: string;
  /** `personne` ou `societe`. */
  genre?: string;
  /** `M` ou `MME` (personne). */
  titre?: string;
  /** Nom de famille, ou dénomination de la société associée. */
  nom?: string;
  prenom?: string;
  nomUsage?: string;
  /** Date de naissance, AAAA-MM-JJ. */
  naissance?: string;
  /** Numéro du département de naissance. */
  naissanceDep?: string;
  naissanceCommune?: string;
  naissancePays?: string;
  /** Forme juridique et SIREN (société associée). */
  forme?: string;
  siren?: string;
  /** Nombre de parts ou d'actions. */
  parts?: Nombre;
  /** Apport en argent (numéraire). */
  apportArgent?: Nombre;
  /** Apport en marchandises ; les autres biens sont des immobilisations (`apporteur`). */
  apportStock?: Nombre;
  numero?: string;
  voie?: string;
  cp?: string;
  commune?: string;
  pays?: string;
}

/** D'où vient une information du dossier fiscal. */
export type SourceFiscale = 'statuts' | 'liasse' | 'fec' | 'saisie';

/** Ce que la liasse demande et que la comptabilité ne donne pas (`config/fiscal`, v2). */
export interface ConfigFiscale {
  /** `parts` ou `actions`. */
  nature?: string;
  /** Nombre total de parts ou d'actions. */
  parts?: Nombre;
  /** Jour de clôture de l'exercice, MM-JJ. */
  cloture?: string;
  /** Date de fin du premier exercice de la société, AAAA-MM-JJ (écrite dans les statuts). */
  premierExercice?: string;
  associes?: Associe[];
  /** D'où vient chaque information : statuts, liasse, FEC, ou tapée. */
  sources?: {
    capital?: string;
    parts?: string;
    cloture?: string;
    associes?: string;
    ouverture?: string;
  };
  /** Réponses aux questions de la liasse et cases corrigées à la main, année par année. */
  reponses?: ReponseFiscale[];
  /** Sociétés détenues à 10 % ou plus (tableau 2033-G). */
  filiales?: Filiale[];
}

/** Une réponse, ou une case corrigée, pour la liasse d'une année (v2). */
export interface ReponseFiscale {
  annee?: Nombre;
  /** La question (`amendes`, `voiture:<bien>`…), ou la case (`case:A068`). */
  cle?: string;
  montant?: Nombre;
  /** `oui`, `non`, ou le choix fait. */
  texte?: string;
  /** `saisie`, `propose` (réponse proposée et acceptée), `liasse` ou `fec` (lue). */
  source?: string;
}

/** Une société détenue à 10 % ou plus, pour le tableau 2033-G (v2). */
export interface Filiale {
  nom?: string;
  forme?: string;
  siren?: string;
  /** Part du capital détenue, en %. */
  pourcentage?: Nombre;
  numero?: string;
  voie?: string;
  cp?: string;
  commune?: string;
  pays?: string;
}

/** Organismes sociaux (`config/social`). */
export interface ConfigSociale {
  retraite?: string;
  retraiteNum?: string;
  prevoyance?: string;
  prevoyanceNum?: string;
  mutuelle?: string;
  mutuelleNum?: string;
  sante?: string;
  santeTel?: string;
  btp?: string;
}

/** Une phrase de la facture qu'on peut activer ou non (v2). */
export interface MentionFacture {
  actif?: boolean;
  /** Aussi sur les factures aux particuliers. */
  particuliers?: boolean;
  texte?: string;
}

/** La présentation des factures et des devis d'une société, telle qu'elle est enregistrée (v2). */
export interface ModeleEnregistre {
  /** Nom de la version, gardé par chaque facture qui l'a prise : `m1`, `m2`… */
  cle?: string;
  /** moderne, classique ou machine. */
  police?: string;
  /** #rrvvbb. */
  couleur?: string;
  /** simple ou bandeau. */
  entete?: string;
  /** Côté du titre « Facture » ; la société est de l'autre côté. */
  titrePlace?: string;
  clientPlace?: string;
  /** plein, lignes ou zebre. */
  tableau?: string;
  logo?: FichierJoint | null;
  logoPlace?: string;
  /** Largeur du logo, en millimètres. */
  logoLargeur?: Nombre;
  /** Pose le logo sur un fond blanc quand l'en-tête est en couleur. */
  logoFond?: boolean;
  /** Titres des colonnes du tableau. */
  titres?: { desc?: string; qte?: string; pu?: string; tva?: string; total?: string };
  /** Montre la colonne du taux de TVA. */
  colonneTva?: boolean;
  conditions?: MentionFacture;
  iban?: MentionFacture;
  penalites?: MentionFacture;
  escompte?: MentionFacture;
  message?: MentionFacture;
}

/** Le réglage `modeles` : la version en cours et les anciennes, encore prises par des factures (v2). */
export interface ConfigModeles {
  /** Version des prochains documents ; `classique` : la société garde la présentation d'origine. */
  actif?: string;
  versions?: ModeleEnregistre[];
}

/** Tout ce que le moteur lit pour une société (l'objet `S` de la v1). */
export interface Dossier {
  factures: Facture[];
  achats: Achat[];
  banque: LigneBanque[];
  clients: Client[];
  devis: Devis[];
  paie: Bulletin[];
  produits: Produit[];
  pieces: Piece[];
  salaries: Salarie[];
  documents: DocumentSociete[];
  immos: Immobilisation[];
  odinv: EcritureInventaire[];
  cfg: ConfigSociete;
  /** Taux de paie modifiés par la société ; le reste vient des valeurs par défaut. */
  taux: Partial<Taux>;
  ouv: Ouverture;
  soc: ConfigSociale;
  /** Capital, associés et exercice, pour la liasse (v2). */
  fiscal: ConfigFiscale;
  /** Présentation des factures et des devis : le modèle de la société et ses anciennes versions (v2). */
  modeles: ConfigModeles;
  /** Banque bis : les lignes de l'onglet Situation (v2). */
  banqueBis: LigneBis[];
  situation: ConfigSituation;
  /** Présent seulement dans un dossier calculé depuis Banque bis : voir `dossierSituation` (v2). */
  bis?: MarqueBis;
}

/** Un dossier vide, à compléter. */
export function dossierVide(): Dossier {
  return {
    factures: [],
    achats: [],
    banque: [],
    clients: [],
    devis: [],
    paie: [],
    produits: [],
    pieces: [],
    salaries: [],
    documents: [],
    immos: [],
    odinv: [],
    cfg: {},
    taux: {},
    ouv: {},
    soc: {},
    fiscal: {},
    modeles: {},
    banqueBis: [],
    situation: {},
  };
}
