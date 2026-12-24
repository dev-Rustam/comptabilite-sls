/**
 * Dates au format AAAA-MM-JJ et mois au format AAAA-MM, comme en v1.
 *
 * Les calculs se font sur le calendrier, sans fuseau horaire : le résultat est
 * le même sur tous les serveurs.
 */

export const MOIS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const;

/** Deux chiffres : 7 → « 07 ». */
export const pad = (n: number | string): string => String(n).padStart(2, '0');

function versIso(t: Date): string {
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}

/** La date `s` décalée de `k` jours. */
export function addDays(s: string, k: number): string {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return versIso(new Date(Date.UTC(y, m - 1, d + k)));
}

/** Une vraie date AAAA-MM-JJ. */
export function estDate(s: string): boolean {
  const t = new Date(s + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(+t) && t.toISOString().slice(0, 10) === s;
}

/** AAAA-MM-JJ → JJ/MM/AAAA (vide si pas de date). */
export const frDate = (s: string | null | undefined): string =>
  s ? s.split('-').reverse().join('/') : '';

/** Dernier jour du mois AAAA-MM, au format AAAA-MM-JJ. */
export function endOfMonth(m: string): string {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  return m + '-' + pad(new Date(Date.UTC(y, mm, 0)).getUTCDate());
}

/** Le mois AAAA-MM décalé de `k` mois. */
export function moisPlus(m: string, k: number): string {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mm - 1 + k, 1));
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1);
}

/** La date AAAA-MM-JJ décalée de `m` mois (le 31 janvier + 1 mois donne le 3 mars, comme en v1). */
export function addMonths(d: string, m: number): string {
  const [y, mo, da] = d.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, mo - 1 + m, da)).toISOString().slice(0, 10);
}

/** Nombre de jours entre `aujourdhui` et la date `d` (négatif si elle est passée). */
export const daysTo = (d: string, aujourdhui: string): number =>
  Math.round((Date.parse(d) - Date.parse(aujourdhui)) / 864e5);

/** La date est-elle dans le mois `m` (1 à 12) de l'année `y` ? */
export function inM(d: string | null | undefined, y: number, m: number): boolean {
  if (!d) return false;
  const [a, b] = d.split('-').map(Number);
  return a === y && b === m;
}

/** La date est-elle dans l'année `y` ? */
export const inYear = (d: string | null | undefined, y: number): boolean =>
  !!d && +d.slice(0, 4) === y;

/**
 * La date est-elle dans la période choisie ?
 * `q` vaut 1 à 4 pour un trimestre, 0 pour l'année entière.
 */
export function inQ(d: string | null | undefined, y: number, q: number): boolean {
  if (!d) return false;
  const [a, m] = d.split('-').map(Number) as [number, number];
  return a === y && (!q || Math.ceil(m / 3) === q);
}

/** « 2e trimestre 2026 » ou « année 2026 ». */
export const perLab = (y: number, q: number): string =>
  q ? q + (q === 1 ? 'er' : 'e') + ' trimestre ' + y : 'année ' + y;

/** Nom court de la période pour les fichiers : « 2026-T2 » ou « 2026 ». */
export const qn = (y: number, q: number): string => (q ? y + '-T' + q : String(y));
