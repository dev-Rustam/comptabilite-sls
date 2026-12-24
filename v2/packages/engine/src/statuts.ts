/**
 * Lecture des statuts d'une société : forme, capital, nombre de parts ou
 * d'actions, date de clôture et associés. Rien n'est enregistré ici : ce qui
 * est lu est montré, corrigé si besoin, puis validé par l'utilisateur.
 */
import { MOIS, pad } from './dates';
import { num } from './nombres';
import { normTxt } from './texte';
import type { Associe } from './types';

/** Comment un document a été lu. */
export type MoyenLecture = 'texte' | 'ocr' | 'ia';

/** Ce qui a été trouvé dans des statuts (vide ou `null` : pas trouvé). */
export interface LectureStatuts {
  forme: string;
  capital: number | null;
  /** `parts` ou `actions`. */
  nature: string;
  parts: number | null;
  /** Jour de clôture, MM-JJ. */
  cloture: string;
  /** Fin du premier exercice, AAAA-MM-JJ. */
  premierExercice: string;
  associes: Associe[];
  /** Un associé a apporté un bien (apport en nature), et pas seulement de l'argent. */
  apportNature?: true;
}

const statutsVides = (): LectureStatuts => ({
  forme: '',
  capital: null,
  nature: '',
  parts: null,
  cloture: '',
  premierExercice: '',
  associes: [],
});

/** Formes juridiques, de la plus précise à la plus large (sur un texte sans accents ni majuscules). */
const FORMES: readonly (readonly [RegExp, string])[] = [
  [
    /societe par actions simplifiee(?: \w+){0,2} (?:unipersonnelle|a associe unique)|\bsasu\b/,
    'SASU',
  ],
  [
    /entreprise unipersonnelle a responsabilite limitee|societe a responsabilite limitee(?: \w+){0,2} (?:unipersonnelle|a associe unique)|\beurl\b/,
    'EURL',
  ],
  [/societe par actions simplifiee|\bsas\b/, 'SAS'],
  [/societe a responsabilite limitee|\bsarl\b/, 'SARL'],
  [/societe civile immobiliere|\bsci\b/, 'SCI'],
  [/societe en nom collectif|\bsnc\b/, 'SNC'],
  [/societe anonyme/, 'SA'],
  [/societe civile/, 'Société civile'],
];

const NOMS_MOIS = MOIS.map((m) => normTxt(m));
/** Un mois écrit en lettres, avec ou sans accents. */
const RE_MOIS =
  'janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre';
/** Les jours qui s'écrivent souvent en toutes lettres dans des statuts : fins et débuts de mois. */
const JOURS: Readonly<Record<string, number>> = {
  premier: 1,
  '1er': 1,
  'vingt-huit': 28,
  'vingt-neuf': 29,
  trente: 30,
  'trente et un': 31,
  'trente-et-un': 31,
};
const RE_JOUR = '\\d{1,2}|1er|premier|trente[ -]et[ -]un|trente|vingt[ -]huit|vingt[ -]neuf';

const numeroMois = (m: string): number => NOMS_MOIS.indexOf(normTxt(m)) + 1;
const numeroJour = (j: string): number => {
  const n = normTxt(j);
  return JOURS[n] ?? JOURS[n.replace(/ /g, '-')] ?? (parseInt(n) || 0);
};

/** MM-JJ, ou vide si ce jour n'existe pas. */
export function jourMois(jour: string, mois: string): string {
  const j = numeroJour(jour);
  const m = numeroMois(mois);
  const max = m ? new Date(Date.UTC(2024, m, 0)).getUTCDate() : 0;
  return j >= 1 && j <= max ? pad(m) + '-' + pad(j) : '';
}

/** Une date écrite « 12 mars 1985 » ou « 12/03/1985 », au format AAAA-MM-JJ (vide si illisible). */
export function dateFr(t: string): string {
  const a = t.match(new RegExp(`(${RE_JOUR})\\s+(${RE_MOIS})\\s+(\\d{4})`, 'i'));
  if (a) {
    const jm = jourMois(a[1] as string, a[2] as string);
    return jm ? a[3] + '-' + jm : '';
  }
  const b = t.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (!b) return '';
  const jm = jourMois(b[1] as string, MOIS[Number(b[2]) - 1] ?? '');
  return jm ? b[3] + '-' + jm : '';
}

const NOMBRE = '\\d{1,3}(?:[ .]\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?';

/** Le texte sur une seule ligne, avec des espaces et des apostrophes simples. */
const aplatir = (t: string): string =>
  t
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/[’‘`]/g, "'")
    .replace(/-\s*\n\s*(?=[a-zà-ÿ])/g, '')
    .replace(/\s+/g, ' ');

function lireCapital(t: string): number | null {
  const re = new RegExp(
    `capital(?: social)?\\b((?:(?!capital)[^0-9]){0,160}?)(${NOMBRE})\\)?\\s*(?:€|euros?\\b|eur\\b)`,
    'gi',
  );
  const lus = [...t.matchAll(re)].map((m) => ({
    montant: num(m[2]),
    // la phrase de l'article « Capital » passe avant un rappel ou un historique
    sur: /fix[ée]|[ée]l[èe]ve|est de/i.test(m[1] ?? ''),
  }));
  return (
    (lus.find((x) => x.sur && x.montant > 0) ?? lus.find((x) => x.montant > 0))?.montant ?? null
  );
}

function lireParts(t: string): { parts: number | null; nature: string } {
  const re = new RegExp(
    `(?:divis[ée]e?s?|compos[ée]e?s?|repr[ée]sent[ée]e?s?)\\s+(?:en|de|par)\\s+[^0-9.;]{0,80}?(${NOMBRE})\\)?\\s*(?:[a-zà-ÿ]+\\s+){0,2}?(parts?|actions?)\\b`,
    'i',
  );
  const m = t.match(re);
  if (m) {
    return {
      parts: num(m[1]) || null,
      nature: /^part/i.test(m[2] as string) ? 'parts' : 'actions',
    };
  }
  const n = normTxt(t);
  const nature = /parts sociales/.test(n) ? 'parts' : /\bactions\b/.test(n) ? 'actions' : '';
  return { parts: null, nature };
}

/** Coupe en phrases : un point ou un point-virgule suivi d'une majuscule. */
const phrases = (t: string): string[] => t.split(/(?<=[.;])\s+(?=[A-ZÀ-Ý«–—-])/);

const FIN_EXERCICE =
  "se\\s+termin\\w*|fini\\w*|s'ach[èe]v\\w*|expir\\w*|prend\\w*\\s+fin|cl[ôo]tur\\w*|clos\\w*|se\\s+cl[ôo]t\\w*";

function lireCloture(t: string): { cloture: string; premierExercice: string } {
  const P = phrases(t).filter((p) => /exercice|ann[ée]e sociale/i.test(p));
  const jour = new RegExp(
    `(?:${FIN_EXERCICE})[^.;]{0,60}?\\b(?:le|au)\\s+(${RE_JOUR})\\s+(${RE_MOIS})`,
    'i',
  );
  const premiere = (p: string): boolean => /premier exercice/i.test(p);
  let cloture = '';
  // la règle de chaque année d'abord ; à défaut, la fin du premier exercice
  for (const p of [...P.filter((x) => !premiere(x)), ...P.filter(premiere)]) {
    const m = p.match(jour);
    if (m) cloture = jourMois(m[1] as string, m[2] as string);
    if (cloture) break;
  }
  let premierExercice = '';
  for (const p of P) {
    const i = p.search(/premier exercice/i);
    if (i < 0) continue;
    const m = p
      .slice(i)
      .match(new RegExp(`(?:${FIN_EXERCICE})[^.;]{0,60}?\\b(?:le|au)\\s+([^.;]{4,40})`, 'i'));
    premierExercice = m ? dateFr(m[1] as string) : '';
    if (premierExercice) break;
  }
  return { cloture, premierExercice };
}

const estMajuscule = (mot: string): boolean => /[A-ZÀ-Ý]{2}/.test(mot) && mot === mot.toUpperCase();

/** « Jean-Marc DUPONT », « DUPONT Jean », « Marie MARTIN épouse DURAND » → nom, prénom et nom d'usage. */
export function lireNom(t: string): Pick<Associe, 'nom' | 'prenom' | 'nomUsage'> {
  const [naissance = '', usage = ''] = t.split(
    /\s+(?:[ée]pouse|[ée]poux|n[ée]e(?=\s+[A-ZÀ-Ý]))\s+/i,
  );
  const neeApres = /\s+n[ée]e\s+[A-ZÀ-Ý]/.test(t);
  const mots = naissance.trim().split(/\s+/).filter(Boolean);
  const grands = mots.filter(estMajuscule);
  const petits = mots.filter((m) => !estMajuscule(m));
  const [prenom, nom] =
    grands.length && petits.length
      ? [petits.join(' '), grands.join(' ')]
      : [mots.slice(0, -1).join(' '), mots.at(-1) ?? ''];
  const autre = usage.trim();
  // « Marie DURAND née MARTIN » : le nom de famille est celui d'après « née »
  return neeApres && autre
    ? { nom: autre, prenom, nomUsage: nom }
    : { nom, prenom, ...(autre ? { nomUsage: autre } : {}) };
}

/** « 12 bis rue des Essais, 75011 Paris » → numéro, voie, code postal et commune. */
export function lireAdresse(t: string): Pick<Associe, 'numero' | 'voie' | 'cp' | 'commune'> {
  const m = t.match(/^(.*?)[\s,–—-]*\b(\d{5})\s+([A-ZÀ-Ýa-zà-ÿ][A-ZÀ-Ýa-zà-ÿ' -]*)/);
  if (!m) return {};
  const rue = (m[1] as string).replace(/^(?:au|à)\s+/i, '').trim();
  const n = rue.match(/^(\d+(?:\s*(?:bis|ter|quater))?)\s*,?\s+(.*)$/i);
  return {
    ...(n ? { numero: n[1], voie: n[2] } : { voie: rue }),
    cp: m[2],
    commune: (m[3] as string).trim(),
  };
}

const CIVILITE = '(Monsieur|Madame|Mademoiselle|M\\.|Mme|Mlle)';

function lirePersonnes(t: string): Associe[] {
  const debut = new RegExp(`\\b${CIVILITE}\\s+([^,;:()]{3,80}?)\\s*,?\\s+n[ée]e?\\s+le\\s+`, 'g');
  const trouves = [...t.matchAll(debut)];
  const vus = new Set<string>();
  const L: Associe[] = [];
  trouves.forEach((m, i) => {
    const suite = t.slice(
      m.index + m[0].length,
      Math.min(trouves[i + 1]?.index ?? Infinity, m.index + m[0].length + 600),
    );
    const nom = lireNom(m[2] as string);
    const cle = normTxt([nom.prenom, nom.nom].join(' '));
    if (!nom.nom || vus.has(cle)) return;
    vus.add(cle);
    const lieu = suite.match(
      /^.{4,30}?\s+[àa]\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ' -]*?)(?:\s+\d{1,2}(?:e|er|[èe]me))?\s*(?:\(([^)]{1,30})\)|,|\s+(?:de nationalit|demeurant))/,
    );
    const entre = lieu?.[2]?.trim() ?? '';
    const dep = entre.match(/^(\d{2,3}|2[AB])/i)?.[1] ?? '';
    const pays = entre && !dep ? entre : '';
    const adr = suite.match(
      /(?:demeurant|domicili[ée]e?|r[ée]sidant)\s+(?:ensemble\s+)?(.{5,160})/i,
    );
    L.push({
      genre: 'personne',
      titre: /^M(?:onsieur|\.)$/.test(m[1] as string) ? 'M' : 'MME',
      ...nom,
      naissance: dateFr(suite.slice(0, 40)),
      ...(lieu ? { naissanceCommune: (lieu[1] as string).trim() } : {}),
      ...(dep ? { naissanceDep: dep.toUpperCase(), naissancePays: 'France' } : {}),
      ...(pays ? { naissancePays: pays } : {}),
      ...(adr ? lireAdresse(adr[1] as string) : {}),
    });
  });
  return L;
}

function lireSocietes(t: string, sirenPropre: string): Associe[] {
  const re =
    /\b[Ss]oci[ée]t[ée]\s+(?:d[ée]nomm[ée]e\s+)?["«]?\s*([A-ZÀ-Ý0-9][^,;:"»()]{1,60}?)\s*["»]?\s*,([^;]{0,400}?)(?:num[ée]ro|SIREN|R\.?C\.?S\.?)[^0-9;]{0,60}(\d{3} ?\d{3} ?\d{3})\b([^;]{0,250})/g;
  const vus = new Set<string>();
  const L: Associe[] = [];
  for (const m of t.matchAll(re)) {
    const siren = (m[3] as string).replace(/ /g, '');
    if (siren === sirenPropre || vus.has(siren)) continue;
    vus.add(siren);
    const contexte = m[2] + ' ' + m[4];
    // la forme est écrite juste après le nom ; plus loin, le texte parle d'autre chose
    const formeDans = (x: string | undefined): string =>
      FORMES.find(([r]) => r.test(normTxt(x)))?.[1] ?? '';
    const forme = formeDans(m[2]) || formeDans(m[4]);
    const siege = contexte.match(
      /si[èe]ge(?: social)?\s+(?:est\s+)?(?:situ[ée]\s+|sis\s+|fix[ée]\s+)?(.{5,160})/i,
    );
    L.push({
      genre: 'societe',
      nom: (m[1] as string).trim(),
      forme,
      siren,
      ...(siege ? lireAdresse(siege[1] as string) : {}),
    });
  }
  return L;
}

/** Les parts de chaque associé : le nombre écrit juste après son nom, dans l'article des apports ou du capital. */
function repartir(t: string, associes: Associe[], total: number | null): void {
  if (associes.length === 1 && total) {
    (associes[0] as Associe).parts = total;
    return;
  }
  const n = normTxt(t);
  const noms = associes.map((a) => normTxt(a.nomUsage && a.genre !== 'societe' ? a.nom : a.nom));
  const lire = (i: number): number[] => {
    const nom = noms[i] as string;
    const prenom = normTxt(associes[i]?.prenom).split(' ')[0] ?? '';
    const L: number[] = [];
    for (let p = n.indexOf(nom); p >= 0; p = n.indexOf(nom, p + 1)) {
      // deux associés du même nom : le prénom doit être à côté
      if (
        noms.filter((x) => x === nom).length > 1 &&
        !n.slice(Math.max(0, p - 40), p + nom.length + 40).includes(prenom)
      ) {
        continue;
      }
      const apres = n.slice(p + nom.length, p + nom.length + 220);
      const autre = Math.min(
        ...noms.map((x, k) => {
          const q = k === i || x === nom ? -1 : apres.indexOf(x);
          return q < 0 ? Infinity : q;
        }),
        ...[apres.search(/\b(?:monsieur|madame|total|soit ensemble)\b/)].map((q) =>
          q < 0 ? Infinity : q,
        ),
      );
      const m = apres
        .slice(0, autre)
        .match(new RegExp(`(${NOMBRE})\\)?\\s*(?:[a-z]+\\s+){0,2}?(?:parts?|actions?)\\b`));
      if (m) L.push(num(m[1]));
    }
    return L;
  };
  const lus = associes.map((_, i) => lire(i));
  const premiers = lus.map((l) => l[0] ?? 0);
  const derniers = lus.map((l) => l.at(-1) ?? 0);
  const somme = (l: number[]): number => l.reduce((s, x) => s + x, 0);
  const choix =
    total && somme(premiers) !== total && somme(derniers) === total ? derniers : premiers;
  associes.forEach((a, i) => {
    if (choix[i]) a.parts = choix[i];
  });
}

/** Les statuts chiffrent un apport en nature (« Apports en nature : néant » ne compte pas). */
function parleApportNature(n: string): boolean {
  const montant = new RegExp(`(?:${NOMBRE})\\)?\\s*(?:€|euros?\\b|eur\\b)`);
  return [...n.matchAll(/\bapports?(?: \w+){0,3} en nature\b/g)].some((m) => {
    const avant = n.slice(Math.max(0, m.index - 30), m.index);
    const apres = n.slice(m.index + m[0].length, m.index + m[0].length + 250);
    return (
      !/\b(?:aucun|pas d'|sans|neant)\s*$/.test(avant) &&
      !/^\W*(?:neant|aucun|il n'(?:est|a ete) )/.test(apres) &&
      montant.test(apres)
    );
  });
}

/**
 * Lit des statuts à partir de leur texte.
 *
 * @param sirenPropre le SIREN de la société elle-même, pour ne pas la prendre pour son associée
 */
export function lireStatuts(texte: string, sirenPropre = ''): LectureStatuts {
  const t = aplatir(texte);
  const n = normTxt(t);
  const S = statutsVides();
  // la forme est écrite au début ; plus loin, le texte peut parler d'une autre société
  const debut = n.slice(0, 1500);
  S.forme = (FORMES.find(([re]) => re.test(debut)) ?? FORMES.find(([re]) => re.test(n)))?.[1] ?? '';
  S.capital = lireCapital(t);
  Object.assign(S, lireParts(t), lireCloture(t));
  S.associes = [...lireSocietes(t, sirenPropre), ...lirePersonnes(t)];
  repartir(t, S.associes, S.parts);
  if (parleApportNature(n)) S.apportNature = true;
  return S;
}

// ───────────── Lecture par l'IA ─────────────

/** Ce qu'on demande à l'IA de sortir de statuts. */
export const CONSIGNE_STATUTS = `Tu lis les statuts d'une société française. Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"forme":"SAS, SASU, SARL, EURL, SCI, SNC ou SA, sinon ''","capital":nombre en euros ou null,"nature":"parts" ou "actions","parts":nombre total de parts ou d'actions ou null,"cloture":"jour de clôture de l'exercice au format MM-JJ, sinon ''","premier_exercice":"date de fin du premier exercice au format AAAA-MM-JJ, sinon ''","apport_en_nature":true si un associé apporte un bien (véhicule, matériel, stock, fonds…) et pas seulement de l'argent, sinon false,"associes":[{"genre":"personne" ou "societe","titre":"M" ou "MME" ou "","nom":"nom de famille, ou dénomination de la société associée","prenom":"","nom_usage":"","naissance":"AAAA-MM-JJ ou ''","naissance_dep":"numéro du département de naissance ou ''","naissance_commune":"","naissance_pays":"","forme":"forme juridique de la société associée ou ''","siren":"9 chiffres ou ''","parts":nombre de parts ou d'actions de cet associé ou null,"numero":"numéro dans la rue ou ''","voie":"rue sans le numéro ou ''","cp":"","commune":"","pays":""}]}
Ne mets dans "associes" que les associés ou actionnaires, pas les dirigeants qui n'ont pas de parts. Recopie seulement ce qui est écrit : si une information n'est pas dans le document, laisse '' ou null, n'invente rien.`;

const chaine = (v: unknown, max = 200): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '';
const positif = (v: unknown): number | null => {
  const n = num(v);
  return n > 0 && Number.isFinite(n) ? n : null;
};
const enDate = (v: unknown): string => {
  const s = chaine(v, 10);
  const t = new Date(s + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(+t) && t.toISOString().slice(0, 10) === s ? s : '';
};
const enJourMois = (v: unknown): string => {
  const m = chaine(v, 5).match(/^(\d{2})-(\d{2})$/);
  return m ? jourMois(m[2] as string, MOIS[Number(m[1]) - 1] ?? '') : '';
};

/** Vérifie et range ce que l'IA a répondu pour des statuts. */
export function statutsDepuisIa(o: Readonly<Record<string, unknown>>): LectureStatuts {
  const A = Array.isArray(o.associes) ? (o.associes as unknown[]) : [];
  return {
    forme: chaine(o.forme, 60),
    capital: positif(o.capital),
    nature: o.nature === 'parts' || o.nature === 'actions' ? o.nature : '',
    parts: positif(o.parts),
    cloture: enJourMois(o.cloture),
    premierExercice: enDate(o.premier_exercice),
    ...(o.apport_en_nature === true ? { apportNature: true as const } : {}),
    associes: A.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
      .slice(0, 100)
      .map((x) => {
        const societe = x.genre === 'societe';
        const siren = chaine(x.siren, 20).replace(/\D/g, '');
        const brut: Associe = {
          genre: societe ? 'societe' : 'personne',
          titre: !societe && (x.titre === 'M' || x.titre === 'MME') ? x.titre : '',
          nom: chaine(x.nom),
          prenom: societe ? '' : chaine(x.prenom),
          nomUsage: societe ? '' : chaine(x.nom_usage),
          naissance: societe ? '' : enDate(x.naissance),
          naissanceDep: societe ? '' : chaine(x.naissance_dep, 3),
          naissanceCommune: societe ? '' : chaine(x.naissance_commune),
          naissancePays: societe ? '' : chaine(x.naissance_pays),
          forme: societe ? chaine(x.forme, 60) : '',
          siren: societe && siren.length === 9 ? siren : '',
          parts: positif(x.parts) ?? '',
          numero: chaine(x.numero, 20),
          voie: chaine(x.voie),
          cp: chaine(x.cp, 12),
          commune: chaine(x.commune),
          pays: chaine(x.pays),
        };
        return Object.fromEntries(Object.entries(brut).filter(([, v]) => v !== '')) as Associe;
      })
      .filter((a) => a.nom),
  };
}

/** Ce qui manque encore après une lecture : sert à décider s'il faut demander à l'IA. */
export const statutsIncomplets = (S: LectureStatuts): boolean =>
  S.capital === null ||
  S.parts === null ||
  !S.cloture ||
  !S.associes.length ||
  S.associes.reduce((s, a) => s + num(a.parts), 0) !== S.parts;

/** La première lecture, complétée par la seconde là où elle n'a rien trouvé. */
export function completerStatuts(a: LectureStatuts, b: LectureStatuts): LectureStatuts {
  const parts = a.parts ?? b.parts;
  const somme = (S: LectureStatuts): number => S.associes.reduce((s, x) => s + num(x.parts), 0);
  // les associés viennent d'une seule lecture : celle dont les parts tombent juste
  const associes =
    (parts !== null && [a, b].find((S) => S.associes.length && somme(S) === parts)?.associes) ||
    (a.associes.length ? a.associes : b.associes);
  return {
    forme: a.forme || b.forme,
    capital: a.capital ?? b.capital,
    nature: a.nature || b.nature,
    parts,
    cloture: a.cloture || b.cloture,
    premierExercice: a.premierExercice || b.premierExercice,
    associes,
    ...(a.apportNature || b.apportNature ? { apportNature: true as const } : {}),
  };
}
