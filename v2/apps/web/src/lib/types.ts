/** Le rôle d'un compte. L'administrateur test a toutes les fonctions, dans ses seules sociétés. */
export type NomRole = 'superadmin' | 'admintest' | 'client' | 'comptable';

/** Ce que l'API dit du compte connecté (`GET /moi`). */
export interface Moi {
  login: string;
  nom: string;
  role: NomRole;
  /** Administrateur principal (identifiant vide à la connexion). */
  principal: boolean;
  lecture: boolean;
  /** Les sociétés que ce compte peut ouvrir. */
  societes: ResumeSociete[];
}

export interface ResumeSociete {
  id: string;
  nom: string;
  siret: string;
  /** Le nom de son comptable, si elle en a un. */
  comptable?: string;
}

/** Super administrateur ou administrateur test (l'API vérifie elle aussi, à chaque requête). */
export const estAdministrateur = (moi: Pick<Moi, 'role'>): boolean =>
  moi.role === 'superadmin' || moi.role === 'admintest';

/** Identifiant d'une société : `main` ou un identifiant créé par l'API. */
export const ID_SOCIETE = /^(main|[a-z0-9]{6,24})$/;

/** Les onglets, dans l'ordre de la v1. Le premier (Accueil) est la page de la société elle-même. */
export const ONGLETS = [
  ['', 'Accueil'],
  ['ventes', 'Ventes'],
  ['achats', 'Achats et imports'],
  ['stock', 'Stock'],
  ['banque', 'Banque'],
  ['justificatifs', 'Justificatifs'],
  ['social', 'Social'],
  ['documents', 'Documents'],
  ['tva', 'TVA'],
  ['resultat', 'Résultat'],
  ['comptabilite', 'Comptabilité'],
  ['societe', 'Société'],
] as const;

export type Onglet = (typeof ONGLETS)[number][0];

/** Les pages qui ont leur propre adresse mais font partie d'un onglet : le schéma est dans Accueil. */
const DANS_ONGLET: Readonly<Record<string, Onglet>> = { connexions: '' };

/** L'onglet à allumer pour une adresse (« ventes/facture/… » → « ventes »). */
export const ongletCourant = (partie: string): string => DANS_ONGLET[partie] ?? partie;

/**
 * Les noms d'onglets que le moteur met dans ses phrases cliquables (ceux de la
 * v1 : `data-go="pieces"`), et la page qui leur correspond.
 */
const ONGLETS_V1: Readonly<Record<string, Onglet>> = {
  accueil: '',
  ventes: 'ventes',
  achats: 'achats',
  stock: 'stock',
  banque: 'banque',
  pieces: 'justificatifs',
  social: 'social',
  paie: 'social',
  docs: 'documents',
  tva: 'tva',
  resultat: 'resultat',
  export: 'comptabilite',
  societe: 'societe',
};

/** Adresse d'une page à l'intérieur d'un onglet : la fiche d'un achat, les règles de la banque… */
export const adressePage = (societeId: string, onglet: Onglet, ...suite: string[]): string =>
  ['/s', societeId, onglet, ...suite.map(encodeURIComponent)].filter(Boolean).join('/');

/** Adresse d'un onglet d'une société. */
export const adresseOnglet = (societeId: string, onglet: string): string => {
  const page = ONGLETS_V1[onglet] ?? (ONGLETS.some(([o]) => o === onglet) ? onglet : '');
  return `/s/${societeId}${page ? '/' + page : ''}`;
};
