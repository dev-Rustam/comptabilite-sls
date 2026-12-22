/**
 * TVA : collectée, déductible, import autoliquidé, déclaration CA3.
 *
 * Repris de la v1 (`01-base`, `02-plan-comptable`). Le taux de 20 % appliqué à
 * un encaissement classé « Vente de marchandises » est celui de la v1.
 */
import { MOIS, inM, perLab } from './dates';
import { num, r2 } from './nombres';
import { CATS } from './plan-comptable';
import { eur } from './texte';
import { buyT, invT } from './totaux';
import type { Dossier, LigneBanque, Piece } from './types';

/** Taux de TVA (en %) d'un encaissement classé en vente sans facture. */
export const VAT_SALE = 20;

/** Vente déduite d'un encaissement classé « Vente de marchandises » : HT et TVA. */
export function bankSale(b: LigneBanque): { ht: number; tva: number } | null {
  const m = num(b.montant);
  if (!(m > 0) || !b.lien || b.lien.type !== 'other' || b.lien.id !== 'ventes') return null;
  const ht = r2(m / (1 + VAT_SALE / 100));
  return { ht, tva: r2(m - ht) };
}

/** Le justificatif relié à une ligne bancaire. */
export function pieceOf(d: Dossier, b: LigneBanque): Piece | null | undefined {
  return (
    d.pieces.find((p) => p.bankId === b.id && p.sens !== 'vente') ||
    (b.justif && b.justif.pieceId ? d.pieces.find((p) => p.id === b.justif?.pieceId) : null)
  );
}

/**
 * TVA lue sur le justificatif d'un paiement. Elle n'est retenue que si elle
 * tient dans le montant payé (au plus 20 % du hors taxe, à 5 centimes près).
 */
export function pieceTva(d: Dossier, b: LigneBanque, piece?: Piece | null): number {
  const p = piece || pieceOf(d, b);
  const t = p && !p.achatId ? num(p.tva) : 0;
  return t > 0 && t <= (-num(b.montant) * 0.2) / 1.2 + 0.05 ? r2(t) : 0;
}

/**
 * TVA déductible d'un paiement classé depuis la banque : seulement pour les
 * comptes 60, 61, 62 et les immobilisations (20 à 23), et avec une facture.
 */
export function bankTva(d: Dossier, b: LigneBanque): number {
  if (!(num(b.montant) < 0) || !b.lien || b.lien.type !== 'other') return 0;
  const cat = CATS[b.lien.id];
  if (!cat || !/^(60|61|62|2[0-3])/.test(cat[1])) return 0;
  if (num(b.tva) > 0 && b.justif) return r2(num(b.tva));
  return pieceTva(d, b);
}

/** TVA lue sur des factures mais pas encore déduite. */
export interface TvaAttente {
  /** TVA de paiements qui ont leur facture mais pas de catégorie, et leur nombre. */
  nc: number;
  c: number;
  /** TVA de justificatifs pas encore reliés à un paiement, et leur nombre. */
  nl: number;
  a: number;
}

export function tvaAttente(d: Dossier, y: number, q: number): TvaAttente {
  const inQq = (x: string | undefined): boolean =>
    !!x && +x.slice(0, 4) === y && (!q || Math.ceil(+x.slice(5, 7) / 3) === q);
  let nc = 0;
  let nl = 0;
  let a = 0;
  let c = 0;
  d.banque.forEach((b) => {
    if (
      !inQq(b.date) ||
      !(num(b.montant) < 0) ||
      bankTva(d, b) ||
      (b.lien && b.lien.type === 'buy')
    ) {
      return;
    }
    const t = pieceTva(d, b);
    const cat = b.lien ? CATS[b.lien.id] : undefined;
    if (
      t &&
      (!b.lien ||
        (b.lien.type === 'other' && (b.lien.id === 'autre' || !cat || !/^6/.test(cat[1]))))
    ) {
      nc += t;
      c++;
    }
  });
  d.pieces.forEach((p) => {
    if (p.bankId || p.sens === 'vente' || p.achatId || !(num(p.tva) > 0) || !inQq(p.date)) return;
    if (d.achats.some((x) => x.pieceId === p.id)) return;
    nl += num(p.tva);
    a++;
  });
  return { nc: r2(nc), c, nl: r2(nl), a };
}

/** La TVA en attente, expliquée en une phrase (vide s'il n'y en a pas). */
export function tvaAttenteTxt(d: Dossier, y: number, q: number): string {
  const w = tvaAttente(d, y, q);
  const L: string[] = [];
  if (w.c) {
    L.push(
      eur(w.nc) +
        ' de TVA sur ' +
        w.c +
        ' paiement' +
        (w.c > 1 ? 's qui ont leur' : ' qui a sa') +
        " facture mais pas de catégorie : classe-les dans l'onglet Banque (fournitures, carburant…) pour la déduire",
    );
  }
  if (w.a) {
    L.push(
      eur(w.nl) +
        ' de TVA sur ' +
        w.a +
        ' justificatif' +
        (w.a > 1 ? 's' : '') +
        ' pas encore relié' +
        (w.a > 1 ? 's' : '') +
        ' à un paiement : relie-' +
        (w.a > 1 ? 'les' : 'le') +
        " dans l'onglet Justificatifs",
    );
  }
  return L.join('. ');
}

/** TVA d'une période. */
export interface Tva {
  ventesHT: number;
  /** TVA collectée. */
  coll: number;
  /** TVA déductible. */
  ded: number;
  /** Base des importations. */
  base: number;
  /** TVA à l'import autoliquidée : due et déduite. */
  auto: number;
  /** TVA à payer (négatif : crédit de TVA). */
  net: number;
}

const CLES_TVA = ['ventesHT', 'coll', 'ded', 'base', 'auto'] as const;

/** TVA d'un mois (1 à 12). */
export function tvaMonth(d: Dossier, y: number, m: number): Tva {
  const o: Tva = { ventesHT: 0, coll: 0, ded: 0, base: 0, auto: 0, net: 0 };
  d.factures.forEach((f) => {
    if (inM(f.date, y, m)) {
      const t = invT(f);
      o.ventesHT += t.ht;
      o.coll += t.tva;
    }
  });
  d.achats.forEach((a) => {
    if (inM(a.date, y, m)) {
      const t = buyT(a);
      o.ded += t.tva;
      o.base += t.base;
      o.auto += t.auto;
    }
  });
  d.banque.forEach((b) => {
    if (inM(b.date, y, m)) {
      o.ded += bankTva(d, b);
      const v = bankSale(b);
      if (v) {
        o.ventesHT += v.ht;
        o.coll += v.tva;
      }
    }
  });
  for (const k of CLES_TVA) o[k] = r2(o[k]);
  o.net = r2(o.coll + o.auto - o.ded - o.auto);
  return o;
}

/** TVA d'un trimestre (1 à 4) ou de l'année entière (0) : somme des mois. */
export function tvaQ(d: Dossier, y: number, q: number): Tva {
  const o: Tva = { ventesHT: 0, coll: 0, ded: 0, base: 0, auto: 0, net: 0 };
  for (let m = q ? q * 3 - 2 : 1; m <= (q ? q * 3 : 12); m++) {
    const t = tvaMonth(d, y, m);
    for (const k of [...CLES_TVA, 'net'] as const) o[k] = r2(o[k] + t[k]);
  }
  return o;
}

/** Une ligne de la déclaration CA3 : numéro de ligne, libellé, montant. */
export type LigneCa3 = [ligne: string, libelle: string, montant: number];

/**
 * Lignes de la déclaration CA3 (formulaire n° 3310-CA3), avec les numéros de
 * ligne de la v1.
 */
export function ca3(t: Tva): LigneCa3[] {
  return [
    ['A1', 'Ventes, prestations de services (base HT)', t.ventesHT],
    ['A4', 'Importations (base, préremplie par la douane)', t.base],
    ['08', 'Taux normal 20 % : base', r2(t.ventesHT + t.base)],
    ['08', 'Taux normal 20 % : taxe due', r2(t.coll + t.auto)],
    ['20', 'Autres biens et services : TVA déductible', r2(t.ded + t.auto)],
    ['24', 'Dont TVA déductible sur importations', t.auto],
    [t.net >= 0 ? '28' : '25', t.net >= 0 ? 'TVA nette due' : 'Crédit de TVA', Math.abs(t.net)],
  ];
}

/** Tableau de TVA de l'année : une ligne par mois et un total par trimestre. */
export function tvaRows(d: Dossier, y: number): (string | number)[][] {
  const rows: (string | number)[][] = [
    [
      'Mois',
      'Ventes HT',
      'TVA collectée',
      'Base import',
      'TVA import due',
      'TVA déductible',
      'TVA import déduite',
      'À payer',
    ],
  ];
  const ligne = (l: string, t: Tva): (string | number)[] => [
    l,
    t.ventesHT,
    t.coll,
    t.base,
    t.auto,
    t.ded,
    t.auto,
    t.net,
  ];
  for (let q = 1; q <= 4; q++) {
    for (let m = q * 3 - 2; m <= q * 3; m++) rows.push(ligne(MOIS[m - 1] ?? '', tvaMonth(d, y, m)));
    rows.push(ligne('Trimestre ' + q, tvaQ(d, y, q)));
  }
  return rows;
}

/** L'écran TVA : tableau de l'année, TVA en attente et déclaration CA3 de la période. */
export interface EcranTva {
  /** Une ligne par mois et un total par trimestre (`trimestre` : ligne de total). */
  lignes: { libelle: string; trimestre: boolean; t: Tva }[];
  /** Phrase sur la TVA pas encore déduite (vide s'il n'y en a pas). */
  attente: string;
  /** Titre de la déclaration. */
  titreCa3: string;
  ca3: LigneCa3[];
}

export function ecranTva(d: Dossier, y: number, q: number): EcranTva {
  const lignes: EcranTva['lignes'] = [];
  for (let k = 1; k <= 4; k++) {
    for (let m = k * 3 - 2; m <= k * 3; m++) {
      lignes.push({ libelle: MOIS[m - 1] ?? '', trimestre: false, t: tvaMonth(d, y, m) });
    }
    lignes.push({ libelle: 'Trimestre ' + k, trimestre: true, t: tvaQ(d, y, k) });
  }
  const w = tvaAttenteTxt(d, y, q);
  return {
    lignes,
    attente: w ? 'TVA pas encore déduite ce trimestre : ' + w + '.' : '',
    titreCa3: q
      ? 'Ta déclaration CA3 · ' + perLab(y, q)
      : "Totaux de l'année " + y + ' (somme de tes 4 déclarations CA3)',
    ca3: ca3(tvaQ(d, y, q)),
  };
}
