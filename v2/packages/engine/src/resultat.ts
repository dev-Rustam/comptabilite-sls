/**
 * Résultat de l'année, impôt sur les sociétés estimé et prévision de trésorerie
 * (`resultat` et `tresorerie` de la v1).
 */
import { MOIS, frDate, inYear, moisPlus, pad } from './dates';
import { entries } from './ecritures';
import { num, r2 } from './nombres';
import { accLab } from './plan-comptable';
import { resteAPayer } from './reglements-ventes';
import { stockValue } from './stock';
import { eur } from './texte';
import { tvaQ } from './tva';
import type { Dossier, LigneBanque } from './types';

export interface Resultat {
  /** Chiffre d'affaires (comptes 70). */
  ca: number;
  /** Autres produits (comptes 71 à 79). */
  autP: number;
  /** Achats de marchandises (607). */
  achats: number;
  /** Stock au début et à la fin de l'année, et variation. */
  sd: number;
  sf: number;
  vs: number;
  /** Autres charges, par compte, et leur total. */
  ext: Record<string, number>;
  extT: number;
  /** Salaires bruts (641) et charges patronales (645). */
  sal: number;
  soc: number;
  /** Mouvements pas encore classés (compte d'attente 471). */
  att: number;
  /** Résultat avant impôt. */
  res: number;
  /** Impôt sur les sociétés estimé, et résultat après impôt. */
  is: number;
  net: number;
  /** Ventes et charges de chaque mois. */
  months: { ca: number; ch: number }[];
}

/**
 * Résultat estimé de l'année `y`.
 *
 * Impôt sur les sociétés : taux réduit de 15 % jusqu'au plafond de la société
 * (42 500 € par défaut) puis 25 %, ou 25 % sur tout si la société n'a pas droit
 * au taux réduit. Ces valeurs sont celles de la v1.
 */
export function resultat(d: Dossier, y: number): Resultat {
  const E = entries(d, (date) => inYear(date, y));
  const sum = (f: (c: string) => boolean): number =>
    r2(E.filter((e) => f(e.c)).reduce((s, e) => s + e.de - e.cr, 0));
  const ca = -sum((c) => c.startsWith('70'));
  const achats = sum((c) => c === '607');
  const sd = stockValue(d, y - 1 + '-12-31');
  const sf = stockValue(d, y + '-12-31');
  const vs = r2(sd - sf);
  const ext: Record<string, number> = {};
  E.filter(
    (e) => e.c[0] === '6' && !['607', '641', '645'].includes(e.c) && !/^(603|695)/.test(e.c),
  ).forEach((e) => {
    ext[e.c] = r2((ext[e.c] || 0) + e.de - e.cr);
  });
  const extT = r2(Object.values(ext).reduce((s, v) => s + v, 0));
  const sal = sum((c) => c === '641');
  const soc = sum((c) => c === '645');
  const att = sum((c) => c === '471');
  const autP = -sum((c) => /^7[1-9]/.test(c));
  const res = r2(ca + autP - achats - vs - extT - sal - soc);
  const plaf = num(d.cfg.isPlafond || 42500);
  const red = d.cfg.isReduit !== 'non';
  const is =
    res <= 0
      ? 0
      : r2(red ? 0.15 * Math.min(res, plaf) + 0.25 * Math.max(0, res - plaf) : 0.25 * res);
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = y + '-' + pad(i + 1);
    const Em = E.filter((e) => e.d.startsWith(m));
    return {
      ca: r2(-Em.filter((e) => e.c.startsWith('70')).reduce((s, e) => s + e.de - e.cr, 0)),
      ch: r2(
        Em.filter((e) => e.c[0] === '6' && !/^(603|695)/.test(e.c)).reduce(
          (s, e) => s + e.de - e.cr,
          0,
        ),
      ),
    };
  });
  return {
    ca,
    autP,
    achats,
    sd,
    sf,
    vs,
    ext,
    extT,
    sal,
    soc,
    att,
    res,
    is,
    net: r2(res - is),
    months,
  };
}

/** Prévision d'un mois. */
export interface MoisTresorerie {
  /** Mois AAAA-MM. */
  mm: string;
  /** Factures à encaisser. */
  enc: number;
  /** Dépenses habituelles. */
  out: number;
  /** TVA à payer ce mois-là. */
  tva: number;
  /** Solde prévu en fin de mois (inconnu sans solde de départ). */
  fin: number | null;
}

export interface Tresorerie {
  /** Argent sur le compte aujourd'hui (inconnu si le solde n'est pas renseigné). */
  solde: number | null;
  base: string;
  rows: MoisTresorerie[];
  /** Moyenne des dépenses des trois derniers mois. */
  out: number;
}

/**
 * Trésorerie : solde d'aujourd'hui et prévision sur trois mois.
 *
 * Dépenses habituelles : moyenne des sorties des trois derniers mois, hors
 * virements internes et comptes d'associés. La TVA du trimestre est comptée le
 * mois qui suit le trimestre.
 */
export function tresorerie(d: Dossier, aujourdhui: string): Tresorerie {
  const cfg = d.cfg;
  let solde: number | null = null;
  let base = '';
  if (cfg.soldeBanque !== '' && cfg.soldeBanque != null && cfg.soldeDate) {
    const depuis = cfg.soldeDate;
    solde = r2(
      num(cfg.soldeBanque) +
        d.banque
          .filter((b) => typeof b.date === 'string' && b.date > depuis)
          .reduce((s, b) => s + num(b.montant), 0),
    );
    base = 'solde du ' + frDate(cfg.soldeDate) + ' + mouvements importés';
  }
  const ex = (b: LigneBanque): boolean =>
    !!b.lien && b.lien.type === 'other' && ['interne', 'perso'].includes(b.lien.id);
  const m0 = aujourdhui.slice(0, 7);
  const prevM = [1, 2, 3].map((k) => moisPlus(m0, -k));
  const out = r2(
    prevM.reduce(
      (s, m) =>
        s +
        d.banque
          .filter((b) => (b.date ?? '').startsWith(m) && num(b.montant) < 0 && !ex(b))
          .reduce((a, b) => a - num(b.montant), 0),
      0,
    ) / 3,
  );
  const rows: MoisTresorerie[] = [];
  const reste = resteAPayer(d);
  let cur = solde;
  for (let k = 0; k < 3; k++) {
    const mm = moisPlus(m0, k);
    const annee = +mm.slice(0, 4);
    const mon = +mm.slice(5, 7);
    const enc = r2(
      d.factures
        .filter((f) => {
          const du = f.echeance || f.date || '';
          return !f.payee && (k === 0 ? du.slice(0, 7) <= mm : du.startsWith(mm));
        })
        .reduce((s, f) => s + reste(f), 0),
    );
    let tva = 0;
    if ([1, 4, 7, 10].includes(mon)) {
      const q = mon === 1 ? 4 : (mon - 1) / 3;
      const yy = mon === 1 ? annee - 1 : annee;
      tva = Math.max(0, tvaQ(d, yy, q).net);
    }
    const fin = cur == null ? null : r2(cur + enc - out - tva);
    rows.push({ mm, enc, out, tva, fin });
    cur = fin;
  }
  return { solde, base, rows, out };
}

// ───────────── Écran Résultat ─────────────

const MOIS_COURTS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
] as const;

export interface EcranResultat {
  R: Resultat;
  /** « Bénéfice estimé 2026 avant impôt » ou « Perte estimée … ». */
  titre: string;
  /** « Ventes … − charges …. » */
  phrase: string;
  /** Les quatre chiffres clés. */
  cles: { libelle: string; valeur: number; note: string }[];
  /** La phrase sur l'impôt sur les sociétés. */
  impot: string;
  /** Ventes et charges de chaque mois, avec la largeur des barres en %. */
  mois: { nom: string; ca: number; ch: number; largeurCa: number; largeurCh: number }[];
  /** Le compte de résultat ligne à ligne. */
  lignes: { libelle: string; valeur: number; gras?: boolean; total?: boolean }[];
  tresorerie: {
    T: Tresorerie;
    /** Solde d'aujourd'hui (« — » s'il n'est pas renseigné) et d'où il vient. */
    solde: string;
    base: string;
    mois: {
      nom: string;
      enc: string;
      out: string;
      tva: string;
      fin: string;
      /** Solde prévu négatif. */
      alerte: boolean;
    }[];
    note: string;
  };
  /** Mouvements bancaires pas encore classés (vide s'il n'y en a pas). */
  attente: { alerte: string; suite: string } | null;
  note: string;
}

/** L'onglet Résultat : résultat estimé, impôt, mois par mois et prévision de trésorerie. */
export function ecranResultat(d: Dossier, y: number, aujourdhui: string): EcranResultat {
  const R = resultat(d, y);
  const mc = r2(R.ca - R.achats - R.vs);
  const mx = Math.max(1, ...R.months.map((m) => Math.max(m.ca, m.ch)));
  const T = tresorerie(d, aujourdhui);
  return {
    R,
    titre: (R.res < 0 ? 'Perte estimée ' : 'Bénéfice estimé ') + y + ' avant impôt',
    phrase: 'Ventes ' + eur(R.ca) + ' − charges ' + eur(r2(R.ca - R.res)) + '.',
    cles: [
      {
        libelle: 'Marge commerciale',
        valeur: mc,
        note: R.ca ? Math.round((mc / R.ca) * 100) + ' % des ventes' : '',
      },
      { libelle: 'Frais généraux', valeur: R.extT, note: '' },
      { libelle: 'Salaires et charges', valeur: r2(R.sal + R.soc), note: '' },
      { libelle: 'Valeur du stock au 31/12', valeur: R.sf, note: '' },
    ],
    impot:
      R.res > 0
        ? 'Impôt sur les sociétés estimé : ' +
          eur(R.is) +
          (d.cfg.isReduit !== 'non'
            ? " (15 % jusqu'à " + eur(num(d.cfg.isPlafond || 42500)) + ', puis 25 %)'
            : ' (25 %)') +
          '. Bénéfice après impôt : ' +
          eur(R.net) +
          '.'
        : "Pas d'impôt sur les sociétés sur une perte.",
    mois: R.months.map((m, i) => ({
      nom: MOIS_COURTS[i] ?? '',
      ca: m.ca,
      ch: m.ch,
      largeurCa: (Math.max(0, m.ca) / mx) * 100,
      largeurCh: (Math.max(0, m.ch) / mx) * 100,
    })),
    lignes: [
      { libelle: 'Ventes de marchandises (707)', valeur: R.ca, gras: true },
      { libelle: 'Achats de marchandises et droits de douane (607)', valeur: -R.achats },
      {
        libelle: 'Variation de stock (début ' + eur(R.sd) + ', fin ' + eur(R.sf) + ')',
        valeur: -R.vs,
      },
      { libelle: 'Marge commerciale', valeur: mc, gras: true },
      ...Object.entries(R.ext)
        .sort((a, b) => b[1] - a[1])
        .map(([c, v]) => ({ libelle: (accLab(c) || c) + ' (' + c + ')', valeur: -v })),
      { libelle: 'Salaires bruts (641)', valeur: -R.sal },
      { libelle: 'Charges sociales patronales (645)', valeur: -R.soc },
      { libelle: 'Résultat avant impôt', valeur: R.res, total: true },
      { libelle: 'Impôt sur les sociétés estimé', valeur: -R.is },
      { libelle: 'Résultat net estimé', valeur: R.net, gras: true },
    ],
    tresorerie: {
      T,
      solde: T.solde == null ? '—' : eur(T.solde),
      base:
        T.solde == null ? "Indique ton solde bancaire et sa date dans l'onglet Société." : T.base,
      mois: T.rows.map((r) => ({
        nom: MOIS[+r.mm.slice(5) - 1] ?? '',
        enc: eur(r.enc),
        out: '−' + eur(r.out),
        tva: r.tva ? '−' + eur(r.tva) : '—',
        fin: r.fin == null ? '—' : eur(r.fin),
        alerte: r.fin != null && r.fin < 0,
      })),
      note: "Dépenses habituelles : moyenne de tes sorties d'argent des 3 derniers mois (hors virements internes et associés). À encaisser : factures non payées, par échéance.",
    },
    attente: R.att
      ? {
          alerte: eur(Math.abs(R.att)) + ' de mouvements bancaires ne sont pas encore classés',
          suite:
            " (compte d'attente 471) : classe-les dans l'onglet Banque pour un résultat juste. ",
        }
      : null,
    note: "Estimation à faire valider par ton expert-comptable : elle ne tient pas compte des amortissements, des charges à payer ni des régularisations de fin d'année. Les dépenses classées directement depuis la banque sont comptées TTC.",
  };
}
