import {
  type Droits,
  type DroitsAide,
  type GesteAide,
  type ModeSituation,
  type Rubrique,
  ecranSimple,
  permet,
} from '@compta/engine';

/** Le rôle d'un compte. L'administrateur test a toutes les fonctions, dans ses seules sociétés. */
export type NomRole =
  'superadmin' | 'admintest' | 'client' | 'comptable' | 'collaborateur' | 'aide';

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
  /** Équipe du super administrateur : les gestes qui lui sont confiés. */
  aide?: DroitsAide;
  /** L'onglet Situation : en plus des autres, ou seul avec Société ; absent : fermé. */
  situation?: ModeSituation;
  /** Le code à la connexion est obligatoire et reste à installer : rien d'autre ne s'ouvre. */
  codeAFaire?: true;
  /** « Voir comme » : l'écran de ce compte, regardé par quelqu'un d'autre (`par`), sans rien modifier. */
  regarde?: { id: string; par: string };
}

/** Peut-il faire ce geste dans l'espace du super administrateur ? (l'API le vérifie elle aussi) */
export const peutAider = (moi: Pick<Moi, 'role' | 'aide'>, geste: GesteAide): boolean =>
  moi.role === 'superadmin' || moi.aide?.[geste] === true;

export interface ResumeSociete {
  id: string;
  nom: string;
  siret: string;
  /** Le nom de son comptable, si elle en a un. */
  comptable?: string;
  /** Ce que ce compte peut y ouvrir ; absent : tout. */
  droits?: Droits;
  /** Qui a ouvert cet accès : le client pour un sous-compte, le comptable pour un collaborateur. */
  donnePar?: string;
}

/** Super administrateur ou administrateur test (l'API vérifie elle aussi, à chaque requête). */
export const estAdministrateur = (moi: Pick<Moi, 'role'>): boolean =>
  moi.role === 'superadmin' || moi.role === 'admintest';

/** Un comptable ou un collaborateur de son cabinet : il arrive sur la liste de ses clients. */
export const estDuCabinet = (moi: Pick<Moi, 'role'>): boolean =>
  moi.role === 'comptable' || moi.role === 'collaborateur';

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

/**
 * L'onglet Situation (v2) : « Banque bis » et « Comptabilité bis ». Le super administrateur l'ouvre
 * comptable par comptable ; il se range juste après Comptabilité.
 */
export const ONGLET_SITUATION = ['situation', 'Situation'] as const;

/**
 * Un onglet, ou une page qui n'est pas un onglet du comptable : les bulletins à télécharger et le
 * compte de la personne connectée.
 */
export type Onglet =
  (typeof ONGLETS)[number][0] | (typeof ONGLET_SITUATION)[0] | 'bulletins' | 'compte';

/** La rubrique que le comptable ouvre ou ferme pour chaque onglet. La paie n'est jamais ouverte à un client. */
const RUBRIQUE_ONGLET: Readonly<Record<string, Rubrique>> = {
  '': 'accueil',
  ventes: 'ventes',
  achats: 'achats',
  stock: 'stock',
  banque: 'banque',
  justificatifs: 'justificatifs',
  bulletins: 'bulletins',
  documents: 'documents',
  tva: 'resultat',
  resultat: 'resultat',
  comptabilite: 'resultat',
  societe: 'societe',
};
export const rubriqueOnglet = (onglet: string): Rubrique | undefined =>
  Object.hasOwn(RUBRIQUE_ONGLET, onglet) ? RUBRIQUE_ONGLET[onglet] : undefined;

/** Les quatre onglets de l'écran simple, toujours en premier. */
const ONGLETS_SIMPLES: readonly (readonly [Onglet, string])[] = [
  ['', 'Accueil'],
  ['ventes', 'Factures et devis'],
  ['justificatifs', 'Justificatifs'],
  ['bulletins', 'Bulletins'],
];

/** L'écran simple d'un client. Un collaborateur du cabinet a toujours les écrans de son comptable. */
export const simplePour = (droits: Droits | null, role: NomRole): boolean =>
  role !== 'collaborateur' && ecranSimple(droits);

/**
 * Les onglets à montrer à ce compte : les douze, ou seulement ceux qui lui sont ouverts. « Social »
 * est à qui prépare la paie ; les autres ont les bulletins à télécharger. Avec la Situation, un
 * comptable a un onglet de plus, ou seulement celui-là et Société.
 */
export function ongletsDuCompte(
  droits: Droits | null,
  role: NomRole = 'client',
  situation?: ModeSituation,
): readonly (readonly [Onglet, string])[] {
  if (!droits) {
    if (!situation) return ONGLETS;
    const societe = ONGLETS.filter(([o]) => o === 'societe');
    return situation === 'seule'
      ? [ONGLET_SITUATION, ...societe]
      : [...ONGLETS.filter(([o]) => o !== 'societe'), ONGLET_SITUATION, ...societe];
  }
  const paie = permet(droits, 'bulletins', 'faire');
  const tous: readonly (readonly [Onglet, string])[] = simplePour(droits, role)
    ? [...ONGLETS_SIMPLES, ...ONGLETS.filter(([o]) => !ONGLETS_SIMPLES.some(([s]) => s === o))]
    : ONGLETS.map(([o, nom]) =>
        o === 'social' && !paie ? (['bulletins', 'Bulletins'] as const) : [o, nom],
      );
  return tous.filter(([o]) => {
    if (o === 'social') return paie;
    const r = rubriqueOnglet(o);
    return !!r && permet(droits, r, 'voir');
  });
}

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
  situation: 'situation',
};

/** Adresse d'une page à l'intérieur d'un onglet : la fiche d'un achat, les règles de la banque… */
export const adressePage = (societeId: string, onglet: Onglet, ...suite: string[]): string =>
  ['/s', societeId, onglet, ...suite.map(encodeURIComponent)].filter(Boolean).join('/');

/** Adresse d'un onglet d'une société. */
export const adresseOnglet = (societeId: string, onglet: string): string => {
  const page = ONGLETS_V1[onglet] ?? (ONGLETS.some(([o]) => o === onglet) ? onglet : '');
  return `/s/${societeId}${page ? '/' + page : ''}`;
};
