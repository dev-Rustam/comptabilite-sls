import type { Droits, DroitsAide, GesteAide, ModeSituation } from '@compta/engine';
import type { ModeSituation as ModeEnBase, Role } from '@prisma/client';
import type { Request } from 'express';

/** Le compte connecté, tel que l'API le connaît pour cette requête. */
export interface Compte {
  id: string;
  /** Identifiant de connexion (`admin` pour l'administrateur principal). */
  identifiant: string;
  nom: string;
  role: Role;
  principal: boolean;
  /** Lecture seule : aucune écriture (toujours faux pour un administrateur). */
  lecture: boolean;
  /** Sociétés autorisées ; `null` pour un super administrateur, qui les voit toutes. */
  societes: string[] | null;
  /**
   * Les autorisations, société par société : choisies par le comptable pour un client ou un
   * collaborateur, par le client pour un sous-compte. Une société absente de cette liste est ouverte
   * en entier.
   */
  droits: Readonly<Record<string, Droits>>;
  /** Le nom de la personne qui a donné l'accès, pour un sous-compte ou un collaborateur. */
  donnePar: Readonly<Record<string, string>>;
  /** Ce que le super administrateur confie à une personne de son équipe ; `null` pour les autres. */
  aide: DroitsAide | null;
  /** L'onglet Situation, pour tous ses dossiers : en plus des autres, seul, ou fermé (`null`). */
  situation: ModeSituation | null;
  /** Le code à la connexion est obligatoire pour ce compte, et il ne l'a pas encore installé. */
  codeAFaire: boolean;
  /** « Voir comme » : la personne qui regarde l'écran de ce compte. Elle ne modifie rien. */
  regardePar: { id: string; identifiant: string } | null;
}

/** Ce que la garde d'entrée attache à chaque requête. */
export interface ContexteRequete {
  /** Adresse réelle de la personne (voir `Adresses`). */
  ip: string;
  /** Navigateur annoncé, coupé à 160 caractères comme en v1. */
  agent: string;
  compte?: Compte;
  sessionId?: string;
  /** Les autorisations du compte sur la société de l'adresse ; `null` : il ouvre tout. */
  droits: Droits | null;
}

export interface RequeteCompta extends Request {
  compta: ContexteRequete;
}

/** Un super administrateur voit toutes les sociétés et tous les comptes. */
export const estSuper = (c: Pick<Compte, 'role'> | undefined): boolean => c?.role === 'SUPERADMIN';

/**
 * Super administrateur ou administrateur test : toutes les fonctions du
 * logiciel, chacun dans les sociétés qu'il peut ouvrir. L'administrateur test
 * ne voit ni les autres comptes ni les autres sociétés.
 */
export const estAdministrateur = (c: Pick<Compte, 'role'> | undefined): boolean =>
  estSuper(c) || c?.role === 'ADMIN_TEST';

/** Une personne de l'équipe du super administrateur, à qui ce geste est confié. */
export const estAide = (c: Pick<Compte, 'role' | 'aide'>, geste: GesteAide | 'lire'): boolean =>
  c.role === 'AIDE' && (geste === 'lire' || c.aide?.[geste] === true);

/** Les comptes qui voient plusieurs dossiers : le mot de passe seul ne leur suffit pas. */
export const codeObligatoire = (role: Role): boolean =>
  role === 'SUPERADMIN' || role === 'AIDE' || role === 'COMPTABLE' || role === 'COLLABORATEUR';

/** Les comptes dont on peut regarder l'écran : jamais ceux du super administrateur ni de son équipe. */
export const seRegarde = (role: Role): boolean =>
  role === 'CLIENT' || role === 'COMPTABLE' || role === 'COLLABORATEUR';

/** Un comptable : il ouvre les dossiers de ses clients et peut en inviter. */
export const estComptable = (c: Pick<Compte, 'role'> | undefined): boolean =>
  c?.role === 'COMPTABLE';

/** Un comptable, ou un collaborateur de son cabinet. */
export const estDuCabinet = (c: Pick<Compte, 'role'> | undefined): boolean =>
  estComptable(c) || c?.role === 'COLLABORATEUR';

/** Le mode de la Situation, tel que le moteur et le site l'écrivent. */
export const modeSituation = (m: ModeEnBase | null): ModeSituation | null =>
  m && ({ PLUS: 'plus', SEULE: 'seule' } as const)[m];

/**
 * L'onglet Situation d'un compte : ce que le super administrateur a choisi pour un comptable. Les
 * administrateurs l'ont toujours, pour l'essayer ; un client et un collaborateur ne l'ont jamais.
 */
export const situationDe = (u: {
  role: Role;
  situation: ModeEnBase | null;
}): ModeSituation | null =>
  estAdministrateur(u) ? 'plus' : estComptable(u) ? modeSituation(u.situation) : null;

/** Ce compte a-t-il le droit d'ouvrir cette société ? */
export const peutVoir = (c: Compte | undefined, societeId: string): boolean =>
  !!c && (estSuper(c) || (c.societes ?? []).includes(societeId));

/** Les autorisations de ce compte sur une société ; `null` : il ouvre tout. */
export const droitsSur = (c: Compte, societeId: string): Droits | null =>
  Object.hasOwn(c.droits, societeId) ? (c.droits[societeId] as Droits) : null;

/** Identifiant d'une société : `main` pour la première, sinon des lettres et des chiffres (comme en v1). */
export const ID_SOCIETE = /^(main|[a-z0-9]{6,24})$/;

/** Les rôles écrits comme en v1, plus `admintest`, `collaborateur` et `aide` (v2). */
const NOMS_ROLES = {
  SUPERADMIN: 'superadmin',
  CLIENT: 'client',
  COMPTABLE: 'comptable',
  ADMIN_TEST: 'admintest',
  COLLABORATEUR: 'collaborateur',
  AIDE: 'aide',
} as const satisfies Record<Role, string>;
export type NomRole = (typeof NOMS_ROLES)[Role];

export const nomRole = (r: Role): NomRole => NOMS_ROLES[r];
