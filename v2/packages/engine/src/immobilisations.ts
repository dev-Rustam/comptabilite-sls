/**
 * Immobilisations et amortissements (`11-immobilisations` de la v1).
 *
 * Linéaire au prorata des jours sur une année de 360 jours ; dégressif avec les
 * coefficients 1,25 / 1,75 / 2,25 (CGI, article 39 A) et passage au linéaire
 * quand il devient plus élevé.
 */
import { frDate } from './dates';
import { num, r2 } from './nombres';
import { accLab } from './plan-comptable';
import type { Dossier, Immobilisation } from './types';

/** Comptes proposés : numéro, libellé, durée d'usage habituelle en années (0 = non amorti). */
export const IMMO_CPT: readonly (readonly [compte: string, libelle: string, duree: number])[] = [
  ['2183', 'Matériel de bureau et informatique', 3],
  ['2182', 'Matériel de transport', 5],
  ['2154', 'Matériel industriel', 5],
  ['2155', 'Outillage industriel', 5],
  ['2181', 'Installations générales, agencements', 10],
  ['2184', 'Mobilier', 10],
  ['2135', 'Agencements des constructions', 10],
  ['205', 'Logiciels, licences, marques', 3],
  ['207', 'Fonds commercial (non amorti)', 0],
  ['211', 'Terrains (non amortis)', 0],
  ['213', 'Constructions', 25],
  ['275', 'Dépôts et cautionnements versés (non amortis)', 0],
];

/** Libellé d'un compte d'immobilisation. */
export const immoLab = (c: string): string =>
  IMMO_CPT.find((x) => x[0] === c)?.[1] ?? (accLab(c) || c);

/** Compte d'amortissement : 2183 → 28183, 205 → 2805. */
export const amortAcc = (c: string): string =>
  c.startsWith('20') ? '280' + c.slice(2) : '28' + c.slice(1);

/** Compte de dotation : immobilisations incorporelles ou corporelles. */
export const dotAcc = (c: string): string => (c.startsWith('20') ? '68111' : '68112');

/** Le bien s'amortit-il ? (pas le fonds commercial, les terrains ni les dépôts) */
export const amortissable = (im: Immobilisation): boolean =>
  num(im.duree) > 0 && !/^(207|211|27)/.test(String(im.compte));

/** Nombre de jours entre deux dates incluses, sur une année de 360 jours (mois de 30 jours). */
export function d360(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = b.split('-').map(Number) as [number, number, number];
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (Math.min(d2, 30) - Math.min(d1, 30)) + 1;
}

/** Coefficient du dégressif selon la durée en années. */
export const coefDeg = (n: number): number => (n <= 4 ? 1.25 : n <= 6 ? 1.75 : 2.25);

/** Une ligne du plan d'amortissement : un exercice. */
export interface LignePlan {
  /** Année. */
  y: number;
  /** Valeur d'achat HT. */
  base: number;
  /** Dotation de l'année. */
  dot: number;
  /** Amortissements cumulés. */
  cum: number;
  /** Valeur nette comptable. */
  vnc: number;
}

/** Plan d'amortissement : une ligne par exercice, jusqu'à la sortie du bien s'il y en a une. */
export function plan(im: Immobilisation): LignePlan[] {
  const base = num(im.valeur);
  const n = num(im.duree);
  if (!base || !amortissable(im)) return [];
  const start = im.dateService || im.dateAcq;
  if (!start) return [];
  const y0 = +start.slice(0, 4);
  const out: LignePlan[] = [];
  let cum = 0;
  const fin = im.sortie && im.sortie.date ? im.sortie.date : null;
  if (im.mode === 'degressif') {
    const t = coefDeg(n) / n;
    let vnc = base;
    let k = 0;
    const m0 = +start.slice(5, 7);
    for (let y = y0; vnc > 0.005 && k < 60; y++, k++) {
      const mThis = y === y0 ? 13 - m0 : 12;
      const elapsed = y === y0 ? 0 : 13 - m0 + (y - y0 - 1) * 12;
      const left = (n * 12 - elapsed) / 12;
      let dot = (vnc * t * mThis) / 12;
      const lin = left <= 1 ? vnc : ((vnc / left) * mThis) / 12;
      if (lin > dot) dot = lin;
      dot = Math.min(r2(dot), r2(vnc));
      if (fin && +fin.slice(0, 4) === y) dot = r2(dot * (+fin.slice(5, 7) / 12));
      cum = r2(cum + dot);
      vnc = r2(base - cum);
      out.push({ y, base, dot, cum, vnc });
      if (fin && +fin.slice(0, 4) <= y) break;
    }
    return out;
  }
  const ann = base / n;
  for (let y = y0; cum < base - 0.005 && y < y0 + n + 2; y++) {
    const from = y === y0 ? start : y + '-01-01';
    const to = fin && +fin.slice(0, 4) === y ? fin : y + '-12-31';
    let dot = r2((ann * d360(from, to)) / 360);
    dot = Math.min(dot, r2(base - cum));
    cum = r2(cum + dot);
    out.push({ y, base, dot, cum, vnc: r2(base - cum) });
    if (fin && +fin.slice(0, 4) <= y) break;
  }
  return out;
}

/** Situation d'une immobilisation pour une année. */
export interface SituationImmo {
  im: Immobilisation;
  dot: number;
  cum: number;
  vnc: number;
}

/** Tableau des immobilisations de l'année `y`, triées par date d'achat, avec leurs totaux. */
export function immoSituation(
  d: Dossier,
  y: number,
): { rows: SituationImmo[]; tot: { v: number; d: number; c: number; n: number } } {
  const rows = d.immos
    .slice()
    .sort((a, b) => String(a.dateAcq).localeCompare(String(b.dateAcq), 'fr'))
    .map((im) => {
      const P0 = plan(im);
      const r = P0.find((x) => x.y === y);
      const prev = P0.filter((x) => x.y < y).slice(-1)[0];
      return {
        im,
        dot: r ? r.dot : 0,
        cum: r ? r.cum : prev ? prev.cum : 0,
        vnc: r ? r.vnc : prev ? prev.vnc : num(im.valeur),
      };
    });
  const tot = rows.reduce(
    (s, x) => ({ v: s.v + num(x.im.valeur), d: s.d + x.dot, c: s.c + x.cum, n: s.n + x.vnc }),
    { v: 0, d: 0, c: 0, n: 0 },
  );
  return { rows, tot };
}

/** Tableau des amortissements à télécharger : une ligne par bien et par exercice. */
export function immoRows(d: Dossier, annee: number): (string | number | undefined)[][] {
  const rows: (string | number | undefined)[][] = [
    [
      'Immobilisation',
      'Compte',
      'Mise en service',
      'Mode',
      'Durée (ans)',
      'Exercice',
      'Valeur HT',
      'Dotation',
      'Amortissements cumulés',
      'Valeur nette',
    ],
  ];
  d.immos.forEach((im) => {
    const P0 = plan(im);
    const service = frDate(im.dateService || im.dateAcq);
    if (!P0.length) {
      rows.push([
        im.libelle,
        im.compte,
        service,
        'non amortie',
        '',
        String(annee),
        num(im.valeur),
        0,
        0,
        num(im.valeur),
      ]);
    }
    P0.forEach((r) =>
      rows.push([
        im.libelle,
        im.compte,
        service,
        im.mode === 'degressif' ? 'dégressif' : 'linéaire',
        String(im.duree),
        String(r.y),
        r.base,
        r.dot,
        r.cum,
        r.vnc,
      ]),
    );
  });
  return rows;
}
