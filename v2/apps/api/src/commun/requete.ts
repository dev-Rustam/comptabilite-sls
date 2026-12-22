import type { Role } from '@prisma/client';
import type { Request } from 'express';

/** Le compte connecté, tel que l'API le connaît pour cette requête. */
export interface Compte {
  id: string;
  /** Identifiant de connexion (`admin` pour l'administrateur principal). */
  identifiant: string;
  nom: string;
  role: Role;
  principal: boolean;
  /** Lecture seule : aucune écriture (toujours faux pour un super administrateur). */
  lecture: boolean;
  /** Sociétés autorisées ; `null` pour un super administrateur, qui les voit toutes. */
  societes: string[] | null;
}

/** Ce que la garde d'entrée attache à chaque requête. */
export interface ContexteRequete {
  /** Adresse réelle de la personne (voir `Adresses`). */
  ip: string;
  /** Navigateur annoncé, coupé à 160 caractères comme en v1. */
  agent: string;
  compte?: Compte;
  sessionId?: string;
}

export interface RequeteCompta extends Request {
  compta: ContexteRequete;
}

/** Un super administrateur voit toutes les sociétés et tous les comptes. */
export const estSuper = (c: Pick<Compte, 'role'> | undefined): boolean => c?.role === 'SUPERADMIN';

/** Ce compte a-t-il le droit d'ouvrir cette société ? */
export const peutVoir = (c: Compte | undefined, societeId: string): boolean =>
  !!c && (estSuper(c) || (c.societes ?? []).includes(societeId));

/** Identifiant d'une société : `main` pour la première, sinon des lettres et des chiffres (comme en v1). */
export const ID_SOCIETE = /^(main|[a-z0-9]{6,24})$/;

/** Rôle écrit comme en v1 : `superadmin`, `client` ou `comptable`. */
export const roleV1 = (r: Role): 'superadmin' | 'client' | 'comptable' =>
  r === 'SUPERADMIN' ? 'superadmin' : r === 'COMPTABLE' ? 'comptable' : 'client';
