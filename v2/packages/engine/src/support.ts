/**
 * Le support (ajouté par la v2) : un client ou un comptable écrit depuis « Aide », le super
 * administrateur ou son équipe répond depuis « Support ».
 */

/**
 * Où en est une conversation : la personne attend une réponse, on lui a répondu, ou sa question est
 * réglée. Un nouveau message d'elle la remet toujours à traiter.
 */
export const STATUTS_SUPPORT = ['a_traiter', 'en_cours', 'reglee'] as const;
export type StatutSupport = (typeof STATUTS_SUPPORT)[number];

/** Longueur d'un message, et de la phrase d'absence. */
export const MESSAGE_SUPPORT_MAX = 4000;
export const ABSENCE_SUPPORT_MAX = 500;

/** Ce qu'on peut joindre : une capture d'écran, une photo ou un PDF. */
export const JOINTS_SUPPORT = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.heic',
  '.heif',
  '.pdf',
] as const;

/** Les heures où l'on répond, à l'heure de Paris. */
export interface HorairesSupport {
  /** 1 : lundi … 7 : dimanche. */
  jours: readonly number[];
  /** HH:MM. */
  de: string;
  a: string;
}

/** Au départ : les jours ouvrés, de 9 h à 18 h. Le super administrateur les change. */
export const HORAIRES_DEPART: HorairesSupport = { jours: [1, 2, 3, 4, 5], de: '09:00', a: '18:00' };

export const JOURS_SEMAINE = [
  [1, 'lundi'],
  [2, 'mardi'],
  [3, 'mercredi'],
  [4, 'jeudi'],
  [5, 'vendredi'],
  [6, 'samedi'],
  [7, 'dimanche'],
] as const;

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Des horaires saisis, ou `null` : aucun jour, heure mal écrite, fin avant le début. */
export function lireHoraires(brut: {
  jours: readonly number[];
  de: string;
  a: string;
}): HorairesSupport | null {
  const jours = JOURS_SEMAINE.map(([n]) => n).filter((n) => brut.jours.includes(n));
  if (!jours.length || !HEURE.test(brut.de) || !HEURE.test(brut.a) || brut.de >= brut.a)
    return null;
  return { jours, de: brut.de, a: brut.a };
}

const A_PARIS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const JOURS_ANGLAIS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Quelqu'un répond-il à cet instant ? */
export function supportOuvert(h: HorairesSupport, instant: Date): boolean {
  const m = Object.fromEntries(A_PARIS.formatToParts(instant).map((p) => [p.type, p.value]));
  const heure = `${m.hour}:${m.minute}`;
  return (
    h.jours.includes(JOURS_ANGLAIS.indexOf(m.weekday ?? '') + 1) && heure >= h.de && heure < h.a
  );
}

/** « 9 h », « 18 h 30 », avec des espaces qui ne se coupent pas en fin de ligne. */
const enHeures = (hm: string): string => {
  const [h = '0', m = '00'] = hm.split(':');
  return `${Number(h)}\u00a0h${m === '00' ? '' : '\u00a0' + m}`;
};

/** « du lundi au vendredi, de 9 h à 18 h », « le lundi, le mardi et le jeudi, de 9 h à 12 h ». */
export function phraseHoraires(h: HorairesSupport): string {
  const noms = h.jours.map((n) => JOURS_SEMAINE[n - 1]?.[1] ?? '');
  const premier = h.jours[0] ?? 1;
  const suite = h.jours.every((n, i) => n === premier + i);
  const jours =
    noms.length === 7
      ? 'tous les jours'
      : suite && noms.length > 2
        ? `du ${noms[0]} au ${noms.at(-1)}`
        : noms
            .map((n) => `le ${n}`)
            .join(', ')
            .replace(/, (?=[^,]*$)/, ' et ');
  return `${jours}, de ${enHeures(h.de)} à ${enHeures(h.a)}`;
}

/** La réponse automatique quand personne n'est là, sauf si le super administrateur a écrit la sienne. */
export const messageAbsence = (h: HorairesSupport): string =>
  `Merci pour ton message, il est bien arrivé. Nous ne sommes pas là pour l’instant : nous répondons ${phraseHoraires(h)}.`;

/** Le début d'un message, sur une ligne, pour la liste des conversations. */
export function extraitSupport(texte: string, max = 90): string {
  const ligne = texte.replace(/\s+/g, ' ').trim();
  return ligne.length > max ? ligne.slice(0, max - 1).trimEnd() + '…' : ligne;
}

/** Un bout d'adresse du site : `/s/main/ventes`. Rien d'autre n'est gardé. */
const PAGE = /^\/[A-Za-z0-9/_-]{0,200}$/;

/** La page d'où la personne écrit, et la société ouverte à ce moment-là. */
export function lirePage(brut: string): { page: string; societeId: string } {
  const page = PAGE.test(brut) ? brut : '';
  return { page, societeId: /^\/s\/([a-z0-9]+)(\/|$)/.exec(page)?.[1] ?? '' };
}

const ADRESSE_MAIL = /^[^\s@<>"'(),;:\\[\]]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

/** Une adresse mail simple, à qui on peut écrire. L'identifiant d'un compte n'en est pas toujours une. */
export const estAdresseMail = (v: string): boolean => v.length <= 200 && ADRESSE_MAIL.test(v);
