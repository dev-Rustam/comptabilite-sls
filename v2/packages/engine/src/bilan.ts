/**
 * Bilan d'ouverture, bilan au 31 décembre et liasse fiscale 2033-A / 2033-B
 * (`07-bilan-social` de la v1). Les numéros de ligne sont ceux de la v1.
 */
import { tiersDuBilan } from './comptes-tiers';
import { entries } from './ecritures';
import { inYear } from './dates';
import { regler, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { resultat, type Resultat } from './resultat';
import { stockValue } from './stock';
import { eur } from './texte';
import type { Dossier, Ouverture } from './types';

/** Champs du bilan d'ouverture : clé, libellé, type de saisie. */
export const OUV_F: readonly (readonly [cle: string, libelle: string, type: 'int' | 'dec'])[] = [
  ['annee', 'Premier exercice suivi dans le logiciel (année)', 'int'],
  ['capital', 'Capital social (101)', 'dec'],
  ['reserveLegale', 'Réserve légale (1061)', 'dec'],
  ['reserves', 'Autres réserves (1068)', 'dec'],
  ['ran', 'Report à nouveau au début (110 ou 119, perte en négatif)', 'dec'],
  ['immoBrut', 'Immobilisations corporelles, valeur brute (21)', 'dec'],
  ['immoAmort', 'Amortissements cumulés (281)', 'dec'],
  ['immoFin', 'Immobilisations financières : dépôts de garantie (27)', 'dec'],
  ['banque', "Banque au début de l'exercice (512)", 'dec'],
  ['clients', 'Clients restant à encaisser au début (411)', 'dec'],
  ['autresCreances', 'Autres créances au début (TVA à récupérer…)', 'dec'],
  ['emprunts', 'Emprunts restant dus au début (164)', 'dec'],
  ['fournisseurs', 'Fournisseurs restant à payer au début (401)', 'dec'],
  ['cca', "Compte courant d'associé au début (455)", 'dec'],
  ['autresDettes', 'Autres dettes au début (TVA, URSSAF, impôts…)', 'dec'],
];

/** Première année qui a des données ; `annee` (l'année affichée) s'il n'y en a pas. */
export function firstDataYear(d: Dossier, annee: number): number {
  const ys = [
    ...d.factures.map((x) => x.date),
    ...d.achats.map((x) => x.date),
    ...d.banque.map((x) => x.date),
    ...d.paie.map((x) => x.mois),
  ]
    .filter(Boolean)
    .map((x) => +String(x).slice(0, 4))
    .filter(Boolean);
  return ys.length ? Math.min(...ys) : annee;
}

/** Premier exercice suivi : celui du bilan d'ouverture, sinon la première année de données. */
export function ouvYear(d: Dossier, annee: number): number {
  return parseInt(String(d.ouv.annee)) || firstDataYear(d, annee);
}

/**
 * Vrai si le bilan de départ dit ce que devait chaque client et ce qui était dû à
 * chaque fournisseur : le bilan se fait alors compte par compte, et un paiement
 * reçu pour une facture d'avant solde bien ce qui était dû.
 */
export const detailDeDepart = (d: Dossier): boolean => !!d.ouv.tiers?.length;

export interface TotauxOuverture {
  actif: number;
  passif: number;
  /** Stock à la veille du premier exercice. */
  st: number;
  ecart: number;
}

/** Totaux du bilan d'ouverture et écart entre actif et passif. */
export function ouvTotals(d: Dossier, annee: number): TotauxOuverture {
  const O = d.ouv;
  const y0 = ouvYear(d, annee);
  const st = stockValue(d, y0 - 1 + '-12-31');
  const actif = r2(
    num(O.immoBrut) -
      num(O.immoAmort) +
      num(O.immoFin) +
      st +
      num(O.banque) +
      num(O.clients) +
      num(O.autresCreances) +
      num(O.capitalNonVerse),
  );
  const passif = r2(
    num(O.capital) +
      num(O.reserveLegale) +
      num(O.reserves) +
      num(O.ran) +
      num(O.emprunts) +
      num(O.fournisseurs) +
      num(O.cca) +
      num(O.autresDettes),
  );
  return { actif, passif, st, ecart: r2(actif - passif) };
}

/** Un groupe de comptes de tiers : créance s'il est positif, dette s'il est négatif. */
export interface GroupeTiers {
  l: string;
  v: number;
}

export interface Bilan {
  y: number;
  /** Premier exercice suivi. */
  y0: number;
  /** Actif : lignes de la 2033-A (brut et amortissements), et `net`. */
  A: Record<string, number>;
  /** Passif : lignes de la 2033-A. */
  P: Record<string, number>;
  G: GroupeTiers[];
  /** Résultat de l'exercice. */
  cur: Resultat;
  /** Stock final. */
  sf: number;
  /** Banque au 31/12 d'après les écritures. */
  banque: number;
  /** Impôt sur les sociétés estimé, cumulé depuis le premier exercice. */
  isCum: number;
  /** Écart entre actif net et passif (0 si le bilan est équilibré). */
  ecart: number;
  /** Solde du compte d'attente 471. */
  attente: number;
  ouv: TotauxOuverture;
}

/**
 * Bilan au 31 décembre de l'année `y` : bilan d'ouverture plus toutes les
 * écritures depuis le premier exercice. Rien avant le premier exercice.
 *
 * `annee` est l'année affichée : elle ne sert que si le dossier est vide.
 */
export function bilanData(d: Dossier, y: number, annee: number = y): Bilan | null {
  const O = d.ouv;
  const y0 = ouvYear(d, annee);
  const fin = y + '-12-31';
  if (y < y0) return null;
  const debut = y0 + '-01-01';
  const E = entries(d, (x) => !!x && x >= debut && x <= fin);
  const bal: Record<string, number> = {};
  E.forEach((e) => {
    bal[e.c] = r2((bal[e.c] || 0) + e.de - e.cr);
  });
  const sum = (re: RegExp): number =>
    r2(
      Object.entries(bal)
        .filter(([c]) => re.test(c))
        .reduce((s, [, v]) => s + v, 0),
    );
  const R: Record<number, Resultat> = {};
  let prior = 0;
  let isCum = 0;
  for (let k = y0; k <= y; k++) {
    const r = resultat(d, k);
    R[k] = r;
    isCum += r.is;
    if (k < y) prior += r.net;
  }
  const cur = R[y] as Resultat;
  const sf = stockValue(d, fin);
  const grp: [string, RegExp][] = [
    ['Personnel et organismes sociaux', /^4[23]/],
    ['État : TVA et impôts', /^44/],
    ['Associés', /^45/],
    ["Compte d'attente et virements internes", /^(46|47|58)/],
  ];
  const G = grp.map(([l, re]) => {
    let v = sum(re);
    if (l.startsWith('État')) v = r2(v - isCum);
    // le capital que les associés devaient encore verser au début se solde quand il arrive en banque (456)
    if (l === 'Associés') v = r2(v + num(O.capitalNonVerse));
    return { l, v };
  });
  // la caisse n'existe que dans une situation ; ailleurs, le bilan est celui de la v1
  const banque = r2(num(O.banque) + sum(d.bis ? /^5[13]/ : /^51/));
  const four = r2(-sum(/^40/));
  const cli = sum(/^41/);
  const avances = sum(/^409/);
  // sans le détail de départ, le calcul est celui de la v1 : le total de départ s'ajoute à celui des écritures
  const T = detailDeDepart(d)
    ? tiersDuBilan(d, y0, fin)
    : {
        clients: r2(num(O.clients) + Math.max(0, cli)),
        clientsCrediteurs: Math.max(0, -cli),
        fournisseurs: r2(num(O.fournisseurs) + Math.max(0, four)),
        fournisseursDebiteurs: Math.max(0, -four),
      };
  const ass = G.find((g) => g.l === 'Associés');
  const A: Record<string, number> = {
    '010': 0,
    '012': 0,
    '014': sum(/^20/),
    '016': -sum(/^280/),
    '028': r2(num(O.immoBrut) + sum(/^2[1-3]/)),
    '030': r2(num(O.immoAmort) - sum(/^28[1-3]/)),
    '040': r2(num(O.immoFin) + sum(/^2[67]/)),
    '050': 0,
    '060': sf,
    '064': Math.max(0, avances),
    '068': T.clients,
    '072': r2(
      num(O.autresCreances) +
        T.fournisseursDebiteurs +
        G.filter((g) => g.v > 0).reduce((s, g) => s + g.v, 0),
    ),
    '080': 0,
    '084': Math.max(0, banque),
    '092': Math.max(0, sum(/^486/)),
    '062': -sum(/^39/),
    '070': -sum(/^491/),
  };
  const P: Record<string, number> = {
    '120': num(O.capital),
    '124': 0,
    '126': num(O.reserveLegale),
    '130': 0,
    '132': num(O.reserves),
    '134': r2(num(O.ran) + prior),
    '136': cur.net,
    '140': 0,
    '154': Math.max(0, -sum(/^15/)),
    '156': r2(num(O.emprunts) - sum(/^16/) + Math.max(0, -banque)),
    '164': T.clientsCrediteurs,
    '166': T.fournisseurs,
    '169': r2(num(O.cca) + Math.max(0, -(ass ? ass.v : 0))),
    '172': r2(
      num(O.cca) + num(O.autresDettes) + G.filter((g) => g.v < 0).reduce((s, g) => s - g.v, 0),
    ),
    '174': Math.max(0, -sum(/^487/)),
  };
  const a = (k: string): number => A[k] as number;
  const p = (k: string): number => P[k] as number;
  A['044'] = r2(a('014') + a('028') + a('040'));
  A['048'] = r2(a('016') + a('030'));
  A['096'] = r2(a('060') + a('064') + a('068') + a('072') + a('084') + a('092'));
  A['098'] = r2(a('062') + a('070'));
  A['110'] = r2(a('044') + a('096'));
  A['112'] = r2(a('048') + a('098'));
  A.net = r2(a('110') - a('112'));
  P['142'] = r2(p('120') + p('126') + p('132') + p('134') + p('136'));
  P['176'] = r2(p('156') + p('164') + p('166') + p('172') + p('174'));
  P['180'] = r2(p('142') + p('154') + p('176'));
  return {
    y,
    y0,
    A,
    P,
    G,
    cur,
    sf,
    banque,
    isCum,
    ecart: r2(a('net') - p('180')),
    attente: sum(/^471/),
    ouv: ouvTotals(d, annee),
  };
}

export interface Liasse {
  /** Lignes du compte de résultat simplifié (2033-B). */
  L: Record<string, number>;
  R: Resultat;
  attente: number;
}

/** Compte de résultat de la liasse (2033-B) pour l'année `y`. */
export function liasseB(d: Dossier, y: number): Liasse {
  const E = entries(d, (x) => inYear(x, y));
  const s = (re: RegExp): number =>
    r2(E.filter((e) => re.test(e.c)).reduce((acc, e) => acc + e.de - e.cr, 0));
  const R = resultat(d, y);
  const L: Record<string, number> = {
    '210': -s(/^707/),
    '214': -s(/^70[1-5]/),
    '218': -s(/^70[68]/),
    '222': 0,
    '224': 0,
    '226': -s(/^74/),
    '230': -s(/^(75|78)/),
  };
  const l = (k: string): number => L[k] as number;
  L['232'] = r2(l('210') + l('214') + l('218') + l('226') + l('230'));
  Object.assign(L, {
    '234': s(/^607/),
    '236': R.vs,
    '238': s(/^60[12]/),
    '240': 0,
    '242': s(/^(60[456]|60[89]|61|62)/),
    '244': s(/^63/),
    '250': s(/^64[1-4]/),
    '252': s(/^64[5-8]/),
    '254': s(/^681[12]/),
    '256': s(/^681[5-7]/),
    '262': s(/^65/),
  });
  L['264'] = r2(
    ['234', '236', '238', '240', '242', '244', '250', '252', '254', '256', '262'].reduce(
      (acc, k) => acc + l(k),
      0,
    ),
  );
  L['270'] = r2(l('232') - l('264'));
  L['280'] = -s(/^76/);
  L['290'] = -s(/^77/);
  L['294'] = s(/^66/);
  L['300'] = s(/^67/);
  L['306'] = R.is;
  L['310'] = r2(l('270') + l('280') + l('290') - l('294') - l('300') - l('306'));
  return { L, R, attente: R.att };
}

type Rubrique = readonly [ligne: string, libelle: string];

/** Actif de la 2033-A : numéro de ligne (colonne « brut ») et libellé. */
export const LIB_A: readonly Rubrique[] = [
  ['010', 'Fonds commercial'],
  ['014', 'Autres immobilisations incorporelles'],
  ['028', 'Immobilisations corporelles'],
  ['040', 'Immobilisations financières'],
  ['044', 'Total I (actif immobilisé)'],
  ['050', 'Matières premières, approvisionnements, en cours'],
  ['060', 'Marchandises'],
  ['064', 'Avances et acomptes versés sur commandes'],
  ['068', 'Créances clients et comptes rattachés'],
  ['072', 'Autres créances'],
  ['080', 'Valeurs mobilières de placement'],
  ['084', 'Disponibilités'],
  ['092', "Charges constatées d'avance"],
  ['096', 'Total II (actif circulant)'],
  ['110', 'Total général (I + II)'],
];

/** Pour chaque ligne d'actif, la ligne de la colonne « amortissements et provisions ». */
export const AMORT: Readonly<Record<string, string>> = {
  '010': '012',
  '014': '016',
  '028': '030',
  '040': '042',
  '044': '048',
  '050': '052',
  '060': '062',
  '064': '066',
  '068': '070',
  '072': '074',
  '080': '082',
  '084': '086',
  '092': '094',
  '096': '098',
  '110': '112',
};

/** Passif de la 2033-A. */
export const LIB_P: readonly Rubrique[] = [
  ['120', 'Capital social'],
  ['124', 'Écarts de réévaluation'],
  ['126', 'Réserve légale'],
  ['130', 'Réserves réglementées'],
  ['132', 'Autres réserves'],
  ['134', 'Report à nouveau'],
  ['136', "Résultat de l'exercice (bénéfice ou perte)"],
  ['140', 'Provisions réglementées'],
  ['142', 'Total I (capitaux propres)'],
  ['154', 'Provisions pour risques et charges (Total II)'],
  ['156', 'Emprunts et dettes assimilées'],
  ['164', 'Avances et acomptes reçus sur commandes en cours'],
  ['166', 'Fournisseurs et comptes rattachés'],
  ['172', 'Autres dettes'],
  ['169', "dont comptes courants d'associés"],
  ['174', "Produits constatés d'avance"],
  ['176', 'Total III (dettes)'],
  ['180', 'Total général (I + II + III)'],
];

/** Compte de résultat de la 2033-B. */
export const LIB_B: readonly Rubrique[] = [
  ['210', 'Ventes de marchandises'],
  ['214', 'Production vendue : biens'],
  ['218', 'Production vendue : services'],
  ['222', 'Production stockée'],
  ['224', 'Production immobilisée'],
  ['226', "Subventions d'exploitation reçues"],
  ['230', 'Autres produits'],
  ['232', "Total des produits d'exploitation hors TVA (I)"],
  ['234', 'Achats de marchandises (y compris droits de douane)'],
  ['236', 'Variation de stock (marchandises)'],
  ['238', 'Achats de matières premières et autres approvisionnements'],
  ['240', 'Variation de stock (matières premières)'],
  ['242', 'Autres charges externes'],
  ['244', 'Impôts, taxes et versements assimilés'],
  ['250', 'Rémunérations du personnel'],
  ['252', 'Charges sociales'],
  ['254', 'Dotations aux amortissements'],
  ['256', 'Dotations aux provisions'],
  ['262', 'Autres charges'],
  ['264', "Total des charges d'exploitation (II)"],
  ['270', "Résultat d'exploitation (I − II)"],
  ['280', 'Produits financiers (III)'],
  ['290', 'Produits exceptionnels (IV)'],
  ['294', 'Charges financières (V)'],
  ['300', 'Charges exceptionnelles (VI)'],
  ['306', 'Impôt sur les bénéfices (VII) (estimé)'],
  ['310', 'Bénéfice ou perte'],
];

/** Lignes de total du bilan. */
export const estTotalBilan = (k: string): boolean => /^(044|096|110|142|176|180)$/.test(k);

const FORMAT_ENTIER = new Intl.NumberFormat('fr-FR');

/** Montant arrondi à l'euro, comme sur la liasse : 1 235. */
export const euro0 = (v: number): string =>
  FORMAT_ENTIER.format(Math.round(v)).replace(/[\u202f\u00a0]/g, ' ');

// ───────────── Écran Bilan et liasse ─────────────

/** Une ligne de la liasse : numéro(s) de ligne, rubrique, montant à l'euro. */
export interface LigneLiasse {
  ligne: string;
  libelle: string;
  montant: string;
  total: boolean;
}

export interface EcranBilan {
  B: Bilan;
  actif: { k: string; libelle: string; brut: number; amort: number; net: number; total: boolean }[];
  /** `retrait` : sous-ligne affichée en retrait (dont compte courant d'associé). */
  passif: { k: string; libelle: string; montant: number; total: boolean; retrait: boolean }[];
  equilibre: boolean;
  /** « Le bilan est équilibré… » ou l'écart et sa cause probable. */
  etat: string;
  /** Rappel des montants encore en compte d'attente (vide s'il n'y en a pas). */
  attente: string;
  note: string;
  liasse: {
    actif: LigneLiasse[];
    passif: LigneLiasse[];
    resultat: LigneLiasse[];
    note: string;
  };
}

/** Avant le premier exercice suivi, il n'y a pas de bilan. */
export const pasDeBilan = (premierExercice: number): string =>
  `Le premier exercice suivi est ${premierExercice} : pas de bilan avant.`;

const NOTE_LIASSE =
  "Montants arrondis à l'euro, comme sur la déclaration. Liasse du régime réel simplifié (formulaires 2033) : si ta société est au réel normal, ce sont les formulaires 2050 à 2059, demande à ton expert-comptable. Les tableaux 2033-C à 2033-G (immobilisations, provisions, résultat fiscal, effectifs) et les écritures d'inventaire (amortissements, charges à payer, produits constatés d'avance) restent à faire par ton expert-comptable. La liasse se dépose en ligne avec ton expert-comptable ou sur impots.gouv.fr.";

/**
 * L'onglet Bilan : bilan au 31 décembre, contrôle de l'équilibre et liasse
 * 2033-A / 2033-B. Rend `null` avant le premier exercice suivi.
 */
export function ecranBilan(d: Dossier, y: number): EcranBilan | null {
  const B = bilanData(d, y);
  if (!B) return null;
  const ok = Math.abs(B.ecart) < 0.01;
  const o = B.ouv;
  const L = liasseB(d, y);
  const amortDe = (k: string): number => B.A[AMORT[k] ?? ''] || 0;
  return {
    B,
    actif: LIB_A.map(([k, l]) => {
      const b = B.A[k] || 0;
      const a = amortDe(k);
      return { k, libelle: l, brut: b, amort: a, net: r2(b - a), total: estTotalBilan(k) };
    }),
    passif: LIB_P.map(([k, l]) => ({
      k,
      libelle: l,
      montant: B.P[k] || 0,
      total: estTotalBilan(k),
      retrait: k === '169',
    })),
    equilibre: ok,
    etat: ok
      ? 'Le bilan est équilibré : actif = passif = ' + eur(B.A.net) + '.'
      : 'Écart entre actif et passif : ' +
        eur(B.ecart) +
        '. ' +
        (Math.abs(o.ecart) >= 0.01
          ? "Le bilan d'ouverture n'est pas équilibré (écart " +
            eur(o.ecart) +
            ') : complète-le avec le dernier bilan de ton expert-comptable.'
          : "Il manque probablement des opérations (relevés bancaires non importés, bilan d'ouverture incomplet)."),
    attente: B.attente
      ? eur(Math.abs(B.attente)) +
        " sont encore en compte d'attente (471) : classe-les dans l'onglet Banque, sinon ils restent dans « Autres créances » ou « Autres dettes »."
      : '',
    note:
      "Banque au 31/12 d'après les écritures : " +
      eur(B.banque) +
      (d.cfg.soldeBanque !== '' && d.cfg.soldeBanque != null && d.cfg.soldeDate
        ? ' · compare avec ton relevé Qonto du 31/12'
        : '') +
      '. Stock de marchandises au coût moyen : ' +
      eur(B.sf) +
      ". Impôt sur les sociétés estimé et pas encore réglé : compris dans « Autres dettes » s'il n'a pas été payé. Résultats des années précédentes ajoutés au report à nouveau tant que l'affectation n'est pas votée.",
    liasse: {
      actif: LIB_A.map(([k, l]) => ({
        ligne: k + (amortDe(k) ? ' / ' + AMORT[k] : ''),
        libelle: l,
        montant: euro0(B.A[k] || 0) + (amortDe(k) ? ' / ' + euro0(amortDe(k)) : ''),
        total: estTotalBilan(k),
      })),
      passif: LIB_P.map(([k, l]) => ({
        ligne: k,
        libelle: l,
        montant: euro0(B.P[k] || 0),
        total: estTotalBilan(k),
      })),
      resultat: LIB_B.map(([k, l]) => ({
        ligne: k,
        libelle: l,
        montant: euro0(L.L[k] || 0),
        total: /^(232|264|270|310)$/.test(k),
      })),
      note: NOTE_LIASSE,
    },
  };
}

// ───────────── Bilan d'ouverture ─────────────

/** Le formulaire du bilan d'ouverture : aide (avec le stock de départ) et valeur de chaque champ. */
export function ficheOuverture(
  d: Dossier,
  annee: number,
): {
  aide: string;
  champs: { cle: string; libelle: string; type: 'int' | 'dec'; valeur: string }[];
} {
  const O = d.ouv as Record<string, unknown>;
  const y0 = ouvYear(d, annee);
  const st = stockValue(d, y0 - 1 + '-12-31');
  return {
    aide:
      "Les chiffres au 1er janvier du premier exercice suivi ici. Prends-les dans le dernier bilan fait par ton expert-comptable. Si la société vient d'être créée, mets seulement le capital et l'argent en banque. Le stock de départ vient des fiches produits : " +
      eur(st) +
      '.',
    champs: OUV_F.map(([k, l, t]) => ({
      cle: k,
      libelle: l,
      type: t,
      // eslint-disable-next-line @typescript-eslint/no-base-to-string -- valeur simple, comme en v1
      valeur: String(k === 'annee' ? O.annee || y0 : (O[k] ?? '')),
    })),
  };
}

/**
 * Contrôle affiché pendant la saisie du bilan d'ouverture : total de l'actif
 * (stock de départ compris), total du passif, et l'écart s'il y en a un.
 */
export function controleOuverture(
  d: Dossier,
  annee: number,
  saisie: Readonly<Record<string, string>>,
): { actif: number; passif: number; equilibre: boolean; texte: string } {
  const st = stockValue(d, ouvYear(d, annee) - 1 + '-12-31');
  const v = (k: string): number => num(saisie[k]);
  const a = r2(
    v('immoBrut') -
      v('immoAmort') +
      v('immoFin') +
      st +
      v('banque') +
      v('clients') +
      v('autresCreances') +
      num(d.ouv.capitalNonVerse),
  );
  const p = r2(
    v('capital') +
      v('reserveLegale') +
      v('reserves') +
      v('ran') +
      v('emprunts') +
      v('fournisseurs') +
      v('cca') +
      v('autresDettes'),
  );
  const equilibre = Math.abs(a - p) < 0.01;
  return {
    actif: a,
    passif: p,
    equilibre,
    texte:
      'Actif ' +
      eur(a) +
      ' · passif ' +
      eur(p) +
      (equilibre ? ' · équilibré' : ' · écart ' + eur(a - p)),
  };
}

/**
 * Enregistre le bilan d'ouverture tapé (par clé). Un champ vide reste vide.
 *
 * @param avant le bilan d'ouverture déjà enregistré : ce que ce formulaire ne montre pas est gardé
 */
export function enregistrerOuverture(
  saisie: Readonly<Record<string, string>>,
  avant: Readonly<Ouverture> = {},
): ResultatSaisie {
  const b: Record<string, unknown> = {};
  for (const k of ['capitalNonVerse', 'nouvelle', 'tiers'] as const) {
    if (avant[k] !== undefined) b[k] = avant[k];
  }
  OUV_F.forEach(([k, , t]) => {
    const v = String(saisie[k] ?? '').trim();
    b[k] = t === 'int' ? parseInt(v) || '' : v === '' ? '' : num(v);
  });
  return {
    ok: true,
    modifications: [regler('ouverture', b)],
    message: "Bilan d'ouverture enregistré",
  };
}
