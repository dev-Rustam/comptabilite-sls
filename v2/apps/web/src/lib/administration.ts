import type { Droits, DroitsAide, ModeSituation } from '@compta/engine';
import type { Invitation } from './cabinet';
import type { NomRole, ResumeSociete } from './types';

/** Un événement du journal des connexions. */
export interface LigneJournal {
  t: string;
  type: string;
  ip: string;
  login: string;
  ok: boolean;
  motif?: string;
  ua: string;
}

/** Un compte et les sociétés qu'il gère (`/administration`, super administrateurs seulement). */
export interface FicheCompte {
  id: string;
  login: string;
  nom: string;
  role: NomRole;
  principal: boolean;
  lecture: boolean;
  inscrit: boolean;
  cree: string;
  derniere: string;
  /** Il ne peut plus se connecter ; rien n'est effacé. */
  bloque: boolean;
  /** Personne ne s'y est connecté depuis 90 jours. */
  inactif: boolean;
  /** Comptable : l'onglet Situation lui est ouvert en plus, seul, ou pas (`null`). */
  situation: ModeSituation | null;
  societes: ResumeSociete[];
}

/** Ce que la liste des comptes peut trier. */
export type FiltreComptes = 'tous' | 'inactifs' | 'bloques';

/** L'équipe du super administrateur (`GET /administration/equipe`). */
export interface EquipeSuper {
  membres: {
    id: string;
    login: string;
    nom: string;
    derniere: string;
    bloque: boolean;
    droits: DroitsAide;
  }[];
  invitations: (Invitation & { droits: DroitsAide })[];
}

/** Une société et les comptes qui la gèrent. */
export interface FicheSociete extends Omit<ResumeSociete, 'comptable' | 'droits' | 'donnePar'> {
  ville: string;
  cree: string;
  activite: string;
  active: boolean;
  comptes: {
    id: string;
    login: string;
    nom: string;
    role: NomRole;
    lecture: boolean;
    /** Ce que son comptable lui a ouvert ; `null` : tout. */
    droits: Droits | null;
    /** Sous-compte ou collaborateur : qui lui a donné l'accès. */
    donnePar?: string;
    /** Compte bloqué, ou accès à cette société suspendu. */
    bloque: boolean;
  }[];
  /** Son comptable : un seul à la fois. */
  comptable: { id: string; nom: string } | null;
}

export interface TableauDeBord {
  societes: { total: number; actives: number; nouvelles: number; sansCompte: number };
  comptes: {
    total: number;
    parRole: Record<NomRole, number>;
    connectes: number;
    nouveaux: number;
    inactifs: number;
    bloques: number;
  };
  jours: { active: number; recent: number };
  acces: {
    principal: { id: string; superAdmin: boolean } | null;
    autres: { id: string; login: string; dejaVenu: boolean }[];
    /** `null` : la double authentification n'est pas proposée sur ce serveur. */
    doubleAuth: boolean | null;
  };
}

export interface ResultatRecherche {
  comptes: FicheCompte[];
  societes: FicheSociete[];
  total: { comptes: number; societes: number };
}

export interface ProfilCompte extends FicheCompte {
  doubleAuth: boolean;
  appareils: number;
  /** `null` : le journal n'est pas confié à cette personne. */
  journal: LigneJournal[] | null;
}

export interface ProfilSociete extends FicheSociete {
  forme: string;
  adresse: string;
  tva: string;
  rcs: string;
  ape: string;
  mail: string;
  dirigeant: string;
  creation: string;
  qonto: boolean;
  /** Les comptes comptables du logiciel, pour en choisir un autre. */
  comptables: { id: string; nom: string; login: string }[];
  contenu: { ventes: number; achats: number; justificatifs: number; salaries: number };
}

/** Le nom de chaque rôle, tel qu'il s'affiche. */
export const ROLES: Readonly<Record<NomRole, string>> = {
  superadmin: 'Super admin',
  admintest: 'Administrateur test',
  client: 'Client',
  comptable: 'Comptable',
  collaborateur: 'Collaborateur',
  aide: 'Équipe du super admin',
};

/** « 1 compte », « 3 comptes », « aucun compte ». */
export const nombre = (n: number, mot: string, aucun = 'aucun'): string =>
  n === 0 ? `${aucun} ${mot}` : `${n} ${mot}${n > 1 ? 's' : ''}`;

/** « 2 clients, 1 comptable » : les rôles présents, sans les autres. */
export function detailRoles(parRole: Readonly<Record<NomRole, number>>): string {
  const mots: readonly [NomRole, string, string][] = [
    ['client', 'client', 'clients'],
    ['comptable', 'comptable', 'comptables'],
    ['collaborateur', 'collaborateur', 'collaborateurs'],
    ['aide', 'personne de ton équipe', 'personnes de ton équipe'],
    ['admintest', 'admin test', 'admins test'],
    ['superadmin', 'super admin', 'super admins'],
  ];
  return mots
    .filter(([role]) => parRole[role] > 0)
    .map(([role, un, plusieurs]) => `${parRole[role]} ${parRole[role] > 1 ? plusieurs : un}`)
    .join(', ');
}

/** Une date de l'API (ISO), en jour français ; vide si elle manque. */
export const jourFr = (iso: string): string =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : '';

export const adresseCompte = (id: string): string => '/admin/comptes/' + encodeURIComponent(id);
export const adresseProfilSociete = (id: string): string =>
  '/admin/societes/' + encodeURIComponent(id);

/**
 * Les sociétés proposées à l'administrateur test : celles qu'aucun client ni
 * comptable ne gère. Celles des clients restent hors de sa portée.
 */
export const societesSansClient = (societes: readonly FicheSociete[]): string[] =>
  societes
    .filter((s) => !s.comptes.some((c) => c.role === 'client' || c.role === 'comptable'))
    .map((s) => s.id);
