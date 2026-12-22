import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { hash, verify } from '@node-rs/argon2';

const scryptAsync = promisify(scrypt) as (
  motDePasse: string,
  sel: string,
  longueur: number,
) => Promise<Buffer>;

/**
 * Réglages argon2id : le minimum conseillé par l'OWASP (« Password Storage
 * Cheat Sheet » : 19 Mio de mémoire, 2 passes, 1 fil).
 * https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
 */
const ARGON2 = {
  // 2 = argon2id (`Algorithm.Argon2id` dans la bibliothèque)
  algorithm: 2,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
const REGLAGES = `m=${ARGON2.memoryCost},t=${ARGON2.timeCost},p=${ARGON2.parallelism}`;

/** Longueur maximale acceptée, pour qu'un mot de passe géant ne bloque pas le serveur. */
export const MOT_DE_PASSE_MAX = 200;

/** Hache un mot de passe en argon2id. */
export const hacher = (motDePasse: string): Promise<string> => hash(motDePasse, ARGON2);

/** Marque d'un hachage repris de la v1 : `scrypt-v1$sel$hachage`. */
export const PREFIXE_V1 = 'scrypt-v1$';

/**
 * Hachage de la v1 : scrypt avec les réglages par défaut de Node.js, 32 octets
 * en hexadécimal. Attention : le sel est la chaîne hexadécimale elle-même
 * (32 caractères), pas les octets qu'elle représente.
 */
export async function hacherV1(motDePasse: string, sel: string): Promise<string> {
  return (await scryptAsync(String(motDePasse), sel, 32)).toString('hex');
}

/** Écrit un hachage de la v1 (sel et hachage de `utilisateurs.json`) au format de la v2. */
export const depuisV1 = (sel: string, hachage: string): string => `${PREFIXE_V1}${sel}$${hachage}`;

export interface Verification {
  ok: boolean;
  /** Vrai si le hachage doit être refait en argon2id avec les réglages actuels. */
  aRehacher: boolean;
}

/** Vérifie un mot de passe contre le hachage gardé en base (argon2id, ou scrypt de la v1). */
export async function verifier(stocke: string, motDePasse: string): Promise<Verification> {
  if (stocke.startsWith(PREFIXE_V1)) {
    const [sel = '', attendu = ''] = stocke.slice(PREFIXE_V1.length).split('$');
    const a = Buffer.from(await hacherV1(motDePasse, sel), 'hex');
    const b = Buffer.from(attendu, 'hex');
    const ok = a.length === b.length && timingSafeEqual(a, b);
    return { ok, aRehacher: ok };
  }
  try {
    const ok = await verify(stocke, motDePasse);
    return { ok, aRehacher: ok && !stocke.includes(REGLAGES) };
  } catch {
    // hachage illisible : jamais accepté
    return { ok: false, aRehacher: false };
  }
}

let leurre: Promise<string> | null = null;

/**
 * Calcul à blanc quand le compte n'existe pas : la réponse prend le même temps
 * que pour un vrai compte, et ne révèle donc pas quels identifiants existent.
 */
export async function calculABlanc(motDePasse: string): Promise<void> {
  leurre ??= hacher(randomBytes(24).toString('hex'));
  await verify(await leurre, motDePasse).catch(() => false);
}

export const MESSAGES_MOT_DE_PASSE = {
  court: 'Le mot de passe doit faire 10 caractères au moins.',
  long: `Le mot de passe est trop long (${MOT_DE_PASSE_MAX} caractères au plus).`,
  facile: 'Mot de passe trop facile à deviner.',
} as const;

/** Débuts de mots de passe refusés : ceux de la v1, plus quelques classiques. */
const DEBUTS_FACILES =
  /^(0123456789|1234567890|azertyuiop|motdepasse|qwertyuiop|password|abcdefghij|9876543210)/i;

/**
 * Contrôle de robustesse. Reprend les règles de la v1 (10 caractères au moins,
 * pas le début de l'e-mail, pas un seul caractère répété, pas une suite
 * connue) et en ajoute deux : aucun mot du nom de la personne ou de sa société
 * (4 lettres et plus), et au moins 5 caractères différents.
 *
 * @returns le message à afficher, ou `null` si le mot de passe convient
 */
export function robustesse(
  motDePasse: string,
  contexte: { identifiant?: string; nom?: string; societe?: string } = {},
): string | null {
  if (motDePasse.length < 10) return MESSAGES_MOT_DE_PASSE.court;
  if (motDePasse.length > MOT_DE_PASSE_MAX) return MESSAGES_MOT_DE_PASSE.long;
  const bas = motDePasse.toLowerCase();
  // règle de la v1 : ce qui précède le @ de l'identifiant
  const local = (contexte.identifiant ?? '').toLowerCase().split('@')[0] ?? '';
  const mots = `${contexte.nom ?? ''} ${contexte.societe ?? ''}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((m) => m.length >= 4);
  if (
    (local !== '' && bas.includes(local)) ||
    mots.some((m) => bas.includes(m)) ||
    /^(.)\1+$/.test(motDePasse) ||
    DEBUTS_FACILES.test(motDePasse) ||
    new Set(bas).size < 5
  ) {
    return MESSAGES_MOT_DE_PASSE.facile;
  }
  return null;
}
