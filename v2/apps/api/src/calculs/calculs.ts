import {
  type DocumentExport,
  type Dossier,
  type Rubrique,
  accueil,
  annualData,
  annualTotals,
  alertesDocuments,
  avantEnvoi,
  ca3,
  checks,
  compteurRelances,
  docCompteur,
  docParCategorie,
  ecranBalance,
  ecranBanque,
  ecranBilan,
  ecranFinAnnee,
  ecranImmos,
  ecranPaie,
  ecranPieces,
  ecranResultat,
  ecranSocial,
  ecranStock,
  ecranTva,
  enTete,
  indicateurs,
  journal,
  listeAchats,
  listeClients,
  listeDevis,
  listeFactures,
  listeSalaries,
  relances,
  sigOf,
  tresorerie,
  tvaQ,
  tvaRows,
  ventesEncaissees,
} from '@compta/engine';

/** La période et la date pour lesquelles un calcul est demandé. */
export interface Periode {
  /** Année affichée. */
  annee: number;
  /** Trimestre affiché, de 1 à 4 ; 0 pour l'année entière. */
  trimestre: number;
  /** Date du jour en France, AAAA-MM-JJ. */
  aujourdhui: string;
}

type Calcul = (d: Dossier, p: Periode) => unknown;

/**
 * Les calculs servis par l'API : un par écran. Chacun appelle le moteur
 * comptable (`@compta/engine`), qui donne les mêmes résultats que la v1 au
 * centime près ; rien n'est recalculé ici.
 */
export const CALCULS = {
  /** Accueil : chiffres du moment, alertes, mois par mois. */
  accueil: (d, p) => ({ enTete: enTete(d), ...accueil(d, p.annee, p.trimestre, p.aujourdhui) }),
  /** Ventes : factures de la période. */
  factures: (d, p) => listeFactures(d, p.annee, p.trimestre, p.aujourdhui),
  /** Ventes : devis de l'année. */
  devis: (d, p) => listeDevis(d, p.annee, p.aujourdhui),
  /** Ventes : carnet de clients, avec le chiffre de chacun. */
  clients: (d, p) => listeClients(d, p.annee),
  /** Ventes : factures impayées à relancer. */
  relances: (d, p) => ({
    ...relances(d, p.aujourdhui),
    compteur: compteurRelances(d, p.aujourdhui),
  }),
  /** Ventes : factures encaissées et encaissements sans facture. */
  encaissements: (d, p) => ventesEncaissees(d, p.annee),
  /** Achats et imports de la période. */
  achats: (d, p) => listeAchats(d, p.annee, p.trimestre),
  /** Stock : quantités, coût moyen pondéré, marges. */
  stock: (d) => ecranStock(d),
  /** Banque : mouvements de la période et propositions de classement. */
  banque: (d, p) => ecranBanque(d, p.annee, p.trimestre),
  /** Justificatifs : ce qui manque, ce qui ne concorde pas, documents déposés. */
  justificatifs: (d, p) => ecranPieces(d, p.annee, p.aujourdhui),
  /** Contrôles de cohérence de l'année. */
  controles: (d, p) => checks(d, p.annee, p.aujourdhui),
  /** TVA de la période (CA3), avec la TVA encore en attente. */
  tva: (d, p) => ecranTva(d, p.annee, p.trimestre),
  /** Lignes de la déclaration CA3 du trimestre (ou de l'année si aucun trimestre n'est choisi). */
  ca3: (d, p) => ca3(tvaQ(d, p.annee, p.trimestre)),
  /** TVA de l'année, mois par mois. */
  'tva-annee': (d, p) => tvaRows(d, p.annee),
  /** Résultat de l'année et impôt sur les sociétés estimé. */
  resultat: (d, p) => ecranResultat(d, p.annee, p.aujourdhui),
  /** Trésorerie, mois par mois. */
  tresorerie: (d, p) => tresorerie(d, p.aujourdhui),
  /** Bilan d'ouverture et bilan au 31 décembre, liasse 2033-A et 2033-B. */
  bilan: (d, p) => ecranBilan(d, p.annee),
  /** Balance de l'année. */
  balance: (d, p) => ecranBalance(d, p.annee),
  /** Journal de la période (VT, HA, BQ, OD). */
  journal: (d, p) => journal(d, p.annee, p.trimestre),
  /** Immobilisations et amortissements. */
  immobilisations: (d, p) => ecranImmos(d, p.annee),
  /** Écritures d'inventaire de fin d'année. */
  'fin-annee': (d, p) => ecranFinAnnee(d, p.annee),
  /** Comptes annuels : exercice, exercice précédent, soldes de gestion, indicateurs. */
  'comptes-annuels': (d, p) => {
    const N = annualData(d, p.annee, p.annee);
    const M = annualData(d, p.annee - 1, p.annee);
    const TN = annualTotals(N);
    const complet = N && N.CR && TN ? { ...N, CR: N.CR } : null;
    return {
      exercice: N,
      precedent: M,
      totaux: TN,
      totauxPrecedent: annualTotals(M),
      soldes: N?.CR ? sigOf(N.CR) : null,
      indicateurs: complet && TN && !N?.ouverture ? indicateurs(complet, TN) : null,
    };
  },
  /** Social : bulletins de l'année. */
  paie: (d, p) => ecranPaie(d, p.annee),
  /** Social : fiches des salariés. */
  salaries: (d) => listeSalaries(d),
  /** Social : organismes, cotisations par mois, visites médicales, cartes BTP. */
  social: (d, p) => ecranSocial(d, p.annee, p.aujourdhui),
  /** Documents : dossier permanent par catégorie, et ce qui est à mettre à jour. */
  documents: (d, p) => ({
    compteur: docCompteur(d),
    alertes: alertesDocuments(d, p.aujourdhui),
    categories: docParCategorie(d, p.aujourdhui),
  }),
  /** Avant l'envoi au comptable : ce qu'il reste à vérifier sur la période. */
  'avant-envoi': (d, p) => avantEnvoi(d, p.annee, p.trimestre),
} satisfies Record<string, Calcul>;

export type NomCalcul = keyof typeof CALCULS;

export const NOMS_CALCULS = Object.keys(CALCULS) as NomCalcul[];

export const estCalcul = (nom: string): nom is NomCalcul => Object.hasOwn(CALCULS, nom);

/**
 * Les rubriques qu'un compte limité doit pouvoir ouvrir pour lire un calcul : toutes celles dont il
 * montre les chiffres. Une liste vide : jamais (la paie de chacun reste au comptable).
 */
export const RUBRIQUES_CALCULS: Readonly<Record<NomCalcul, readonly Rubrique[]>> = {
  accueil: ['accueil', 'resultat'],
  factures: ['ventes'],
  devis: ['ventes'],
  clients: ['ventes'],
  relances: ['ventes'],
  encaissements: ['ventes', 'banque'],
  achats: ['achats'],
  stock: ['stock'],
  banque: ['banque'],
  justificatifs: ['justificatifs', 'achats', 'banque'],
  controles: ['justificatifs', 'resultat'],
  tva: ['resultat'],
  ca3: ['resultat'],
  'tva-annee': ['resultat'],
  resultat: ['resultat'],
  tresorerie: ['resultat'],
  bilan: ['resultat'],
  balance: ['resultat'],
  journal: ['resultat'],
  immobilisations: ['resultat'],
  'fin-annee': ['resultat'],
  'comptes-annuels': ['resultat'],
  paie: [],
  salaries: [],
  social: [],
  documents: ['documents'],
  'avant-envoi': ['resultat'],
};

/** La rubrique qui ouvre chaque téléchargement ; aucune : jamais pour un compte limité. */
export const RUBRIQUE_EXPORT: Readonly<Record<DocumentExport, Rubrique | null>> = {
  comptes: 'resultat',
  plaquette: 'resultat',
  immos: 'resultat',
  liasse: 'resultat',
  bilan: 'resultat',
  resultat: 'resultat',
  balance: 'resultat',
  gl: 'resultat',
  journal: 'resultat',
  fec: 'resultat',
  tva: 'resultat',
  ventes: 'ventes',
  achats: 'achats',
  banque: 'banque',
  stock: 'stock',
  paie: null,
  registre: null,
};

/** Fait un calcul sur un dossier. */
export const calculer = (nom: NomCalcul, d: Dossier, p: Periode): unknown =>
  (CALCULS[nom] as Calcul)(d, p);
