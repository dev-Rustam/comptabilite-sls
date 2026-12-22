import { createHash } from 'node:crypto';
import type { Role } from '@prisma/client';
import type { Fiche, Json } from '../dossier/champs';
import { depuisV1 } from '../securite/mots-de-passe';
import { IDENTIFIANT_V1, estFiche } from './lecture-v1';

/**
 * Passage d'un compte de la v1 (`utilisateurs.json`, `securite.json`) à un
 * compte de la v2.
 *
 * Le mot de passe est repris tel quel : la v2 garde le hachage scrypt de la v1
 * (`scrypt-v1$sel$hachage`) et le remplace par de l'argon2id à la première
 * connexion réussie. Personne n'a donc de nouveau mot de passe à choisir.
 */

/** Hachage impossible à vérifier : le compte existe mais personne ne peut s'y connecter. */
export const SANS_MOT_DE_PASSE = '';

/** La double authentification d'un compte de la v1, secrets en clair (le temps de la reprise). */
export interface DoubleAuthV1 {
  /** Secret actif, ou `null` si la double authentification n'est pas activée. */
  secret: string | null;
  /** Dernier pas de 30 secondes déjà accepté (un code ne ressert pas). */
  dernierPas: number;
  /** Empreintes SHA-256 des codes de secours pas encore utilisés. */
  codes: string[];
  /** Secret d'une activation commencée et pas encore confirmée. */
  enAttente: string | null;
}

export interface CompteV1 {
  identifiant: string;
  /** Empreinte de la fiche de la v1 : dit si elle a changé depuis la dernière reprise. */
  empreinte: string;
  nom: string;
  role: Role;
  lecture: boolean;
  motDePasse: string;
  generation: number;
  inscrit: boolean;
  creeLe: Date | null;
  derniereConnexion: Date | null;
  doubleAuth: DoubleAuthV1;
  /** Sociétés autorisées, telles que la v1 les garde. */
  societes: string[];
}

/** Écriture JSON stable : les clés d'un objet sont triées, pour que la même fiche donne la même empreinte. */
function canonique(v: Json): string {
  if (Array.isArray(v)) return `[${v.map(canonique).join(',')}]`;
  if (estFiche(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((cle) => `${JSON.stringify(cle)}:${canonique(v[cle] as Json)}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/**
 * Empreinte d'une fiche de compte. La date de dernière connexion et le dernier
 * code accepté n'en font pas partie : ils changent à chaque connexion sans que
 * le compte ait été modifié.
 */
export function empreinteCompte(fiche: Fiche): string {
  const { derniere: _derniere, ...reste } = fiche;
  if (estFiche(reste.totp)) {
    const { last: _last, ...totp } = reste.totp;
    reste.totp = totp;
  }
  return createHash('sha256').update(canonique(reste)).digest('hex');
}

const date = (v: Json | undefined): Date | null => {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const entierPositif = (v: Json | undefined, parDefaut: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 2_000_000_000 ? v : parDefaut;

/** La double authentification telle que la v1 la garde (`totp` et `totpPending`). */
export function doubleAuthDeV1(fiche: Fiche): DoubleAuthV1 {
  const t = fiche.totp;
  const actif =
    estFiche(t) && t.enabled === true && typeof t.secret === 'string' && t.secret !== '';
  return {
    secret: actif ? (t.secret as string) : null,
    dernierPas: actif ? entierPositif(t.last, 0) : 0,
    codes:
      actif && Array.isArray(t.recovery)
        ? t.recovery.filter((c): c is string => typeof c === 'string' && /^[0-9a-f]{64}$/.test(c))
        : [],
    enAttente:
      typeof fiche.totpPending === 'string' && fiche.totpPending ? fiche.totpPending : null,
  };
}

const ROLES: Record<string, Role> = {
  client: 'CLIENT',
  comptable: 'COMPTABLE',
  superadmin: 'SUPERADMIN',
};

/** Les champs d'un compte que la v1 écrit. Un autre champ est signalé. */
const CHAMPS_CONNUS = new Set([
  'role',
  'nom',
  'societes',
  'lecture',
  'salt',
  'hash',
  'gen',
  'cree',
  'derniere',
  'inscrit',
  'totp',
  'totpPending',
]);

/**
 * Un compte de `utilisateurs.json`.
 *
 * @param remarques reçoit ce qui est bon à savoir sur ce compte
 * @returns `null` si le compte ne peut pas être repris (la raison est ajoutée à `nonRepris`)
 */
export function compteDeV1(
  identifiant: string,
  fiche: Fiche,
  remarques: string[],
  nonRepris: string[],
): CompteV1 | null {
  if (identifiant === 'admin' || !IDENTIFIANT_V1.test(identifiant)) {
    // la v1 elle-même ne peut pas connecter un compte de ce nom
    nonRepris.push(`Compte « ${identifiant} » : identifiant refusé par la v1 elle-même.`);
    return null;
  }
  for (const champ of Object.keys(fiche)) {
    if (!CHAMPS_CONNUS.has(champ)) {
      nonRepris.push(`Compte « ${identifiant} » : champ inconnu « ${champ} ».`);
    }
  }
  const role = typeof fiche.role === 'string' ? ROLES[fiche.role] : undefined;
  if (!role) {
    remarques.push(
      `Compte « ${identifiant} » : rôle inconnu, repris comme un client (c'est ce que fait la v1).`,
    );
  }
  const { salt, hash } = fiche;
  const hachageValide =
    typeof salt === 'string' &&
    salt !== '' &&
    !salt.includes('$') &&
    typeof hash === 'string' &&
    /^[0-9a-f]{64}$/i.test(hash);
  if (!hachageValide) {
    remarques.push(
      `Compte « ${identifiant} » : pas de mot de passe utilisable dans la v1. Un administrateur devra lui en donner un.`,
    );
  }
  return {
    identifiant,
    empreinte: empreinteCompte(fiche),
    nom: typeof fiche.nom === 'string' ? fiche.nom : '',
    role: role ?? 'CLIENT',
    // comme en v1 : un super administrateur n'est jamais en lecture seule
    lecture: role === 'SUPERADMIN' ? false : !!fiche.lecture,
    motDePasse: hachageValide ? depuisV1(salt, hash) : SANS_MOT_DE_PASSE,
    generation: entierPositif(fiche.gen, 1),
    inscrit: !!fiche.inscrit,
    creeLe: date(fiche.cree),
    derniereConnexion: date(fiche.derniere),
    doubleAuth: doubleAuthDeV1(fiche),
    societes: Array.isArray(fiche.societes)
      ? [...new Set(fiche.societes.filter((s): s is string => typeof s === 'string'))]
      : [],
  };
}

/** L'état de l'administrateur principal (`securite.json`, partie `admin`). */
export interface AdminV1 {
  empreinte: string;
  generation: number;
  doubleAuth: DoubleAuthV1;
}

export function adminDeV1(fiche: Fiche, nonRepris: string[]): AdminV1 {
  for (const champ of Object.keys(fiche)) {
    if (!['gen', 'totp', 'totpPending'].includes(champ)) {
      nonRepris.push(`Administrateur principal : champ inconnu « ${champ} ».`);
    }
  }
  return {
    empreinte: empreinteCompte(fiche),
    generation: entierPositif(fiche.gen, 1),
    doubleAuth: doubleAuthDeV1(fiche),
  };
}
