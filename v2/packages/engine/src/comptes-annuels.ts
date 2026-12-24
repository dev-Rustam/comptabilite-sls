/**
 * Comptes annuels au format expert-comptable et chiffres de la plaquette
 * bancaire (`09-comptes-annuels` de la v1) : bilan détaillé, compte de
 * résultat, soldes intermédiaires de gestion, ratios, structure financière.
 *
 * Le moteur calcule les chiffres et les lignes ; le PDF est dessiné ailleurs.
 */
import { detailDeDepart, ouvYear } from './bilan';
import { tiersDuBilan } from './comptes-tiers';
import { inYear } from './dates';
import { entries } from './ecritures';
import { num, r2 } from './nombres';
import { resultat, type Resultat } from './resultat';
import { stockValue } from './stock';
import { invT } from './totaux';
import type { Dossier } from './types';

/** Texte accepté par les polices standard des PDF (tirets, espaces et guillemets simples). */
export const pdfT = (s: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  String(s ?? '')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[\u202f\u00a0\u2009]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, '...')
    // eslint-disable-next-line no-control-regex -- garde le Latin-1, comme en v1
    .replace(/[^\x00-\xff€œŒ'"]/g, '');

/** Montant arrondi à l'euro, vide si nul : 1 235. */
export const n0 = (v: number | string | null | undefined): string => {
  if (v == null || v === '') return '';
  const r = Math.round(v as number);
  if (!r) return '';
  return (
    (r < 0 ? '-' : '') +
    Math.abs(r)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  );
};

/** Variation en % entre deux années, vide si elle n'a pas de sens. */
export const pctS = (a: number, b: number): string =>
  !b || !a
    ? ''
    : Math.abs(b) < 1
      ? ''
      : (((a - b) / Math.abs(b)) * 100).toFixed(2).replace('.', ',');

/** Actif détaillé. */
export interface ActifAnnuel {
  immoIncB: number;
  immoIncA: number;
  depStock: number;
  depCli: number;
  immoCorpB: number;
  immoCorpA: number;
  immoFin: number;
  stock: number;
  avances: number;
  clients: number;
  fournDeb: number;
  personnelD: number;
  sociauxD: number;
  etatIsD: number;
  etatTvaD: number;
  autresD: number;
  dispo: number;
  cca: number;
}

/** Passif détaillé. */
export interface PassifAnnuel {
  capital: number;
  resLeg: number;
  autresRes: number;
  ran: number;
  resultat: number;
  emprunts: number;
  decouverts: number;
  associes: number;
  avancesRecues: number;
  fournisseurs: number;
  personnel: number;
  sociaux: number;
  etatIs: number;
  etatTva: number;
  autresImpots: number;
  autresDettes: number;
  pca: number;
  provisions: number;
}

/** Compte de résultat détaillé. */
export interface CompteResultat {
  ventes: number;
  ventesFr: number;
  ventesEx: number;
  prodServ: number;
  ca: number;
  prodStockee: number;
  subv: number;
  reprises: number;
  autresProd: number;
  achatsMarch: number;
  varStock: number;
  achatsMP: number;
  varMP: number;
  externes: number;
  impots: number;
  salaires: number;
  charSoc: number;
  dotations: number;
  autresCh: number;
  prodFin: number;
  chFin: number;
  prodExc: number;
  chExc: number;
  is: number;
  att: number;
  prodExpl: number;
  chExpl: number;
  resExpl: number;
  resFin: number;
  rcai: number;
  resExc: number;
  totProd: number;
  totCh: number;
  net: number;
}

export interface Annuel {
  y: number;
  /** Vrai pour le bilan d'ouverture (veille du premier exercice). */
  ouverture?: boolean;
  A: ActifAnnuel;
  P: PassifAnnuel;
  CR: CompteResultat | null;
  /** Effectif au 31/12. */
  eff?: number;
  R?: Resultat;
}

/**
 * Chiffres détaillés d'une année : bilan au 31/12 et compte de résultat.
 * L'année qui précède le premier exercice rend le bilan d'ouverture.
 */
export function annualData(d: Dossier, y: number, annee: number = y): Annuel | null {
  const O = d.ouv;
  const y0 = ouvYear(d, annee);
  if (y < y0 - 1) return null;
  const T = detailDeDepart(d) ? tiersDuBilan(d, y0, y + '-12-31') : null;
  if (y === y0 - 1) {
    const st = stockValue(d, y + '-12-31');
    return {
      y,
      ouverture: true,
      A: {
        immoIncB: 0,
        immoIncA: 0,
        depStock: 0,
        depCli: 0,
        immoCorpB: num(O.immoBrut),
        immoCorpA: num(O.immoAmort),
        immoFin: num(O.immoFin),
        stock: st,
        avances: 0,
        clients: T ? T.clients : num(O.clients),
        fournDeb: T ? T.fournisseursDebiteurs : 0,
        personnelD: 0,
        sociauxD: 0,
        etatIsD: 0,
        etatTvaD: 0,
        autresD: r2(num(O.autresCreances) + num(O.capitalNonVerse)),
        dispo: num(O.banque),
        cca: 0,
      },
      P: {
        capital: num(O.capital),
        resLeg: num(O.reserveLegale),
        autresRes: num(O.reserves),
        ran: num(O.ran),
        resultat: 0,
        emprunts: num(O.emprunts),
        decouverts: 0,
        associes: num(O.cca),
        avancesRecues: T ? T.clientsCrediteurs : 0,
        fournisseurs: T ? T.fournisseurs : num(O.fournisseurs),
        personnel: 0,
        sociaux: 0,
        etatIs: 0,
        etatTva: 0,
        autresImpots: 0,
        autresDettes: num(O.autresDettes),
        pca: 0,
        provisions: 0,
      },
      CR: null,
    };
  }
  const fin = y + '-12-31';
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
        .reduce((acc, [, v]) => acc + v, 0),
    );
  let prior = 0;
  let isCum = 0;
  const R: Record<number, Resultat> = {};
  for (let k = y0; k <= y; k++) {
    const r = resultat(d, k);
    R[k] = r;
    isCum += r.is;
    if (k < y) prior += r.net;
  }
  const Ry = R[y] as Resultat;
  const pos = (v: number): number => Math.max(0, r2(v));
  const neg = (v: number): number => Math.max(0, r2(-v));
  const banque = r2(num(O.banque) + sum(/^5[13]/));
  const g42 = sum(/^42/);
  const g43 = sum(/^43/);
  const g44 = sum(/^44/);
  // le capital encore à verser au début se solde quand il arrive en banque (456)
  const g455 = r2(sum(/^45/) + num(O.capitalNonVerse));
  const g47 = sum(/^(47|58)/);
  const g401 = sum(/^40(?!9)/);
  const g411 = sum(/^41(?!9)/) + sum(/^419/);
  const A: ActifAnnuel = {
    immoIncB: sum(/^20/),
    immoIncA: -sum(/^280/),
    immoCorpB: r2(num(O.immoBrut) + sum(/^2[1-3]/)),
    immoCorpA: r2(num(O.immoAmort) - sum(/^28[1-3]/)),
    depStock: -sum(/^39/),
    depCli: -sum(/^491/),
    immoFin: r2(num(O.immoFin) + sum(/^2[67]/)),
    stock: stockValue(d, fin),
    avances: pos(sum(/^409/)),
    clients: T ? T.clients : r2(num(O.clients) + pos(g411)),
    fournDeb: T ? T.fournisseursDebiteurs : pos(g401),
    personnelD: pos(g42),
    sociauxD: pos(g43),
    etatIsD: 0,
    etatTvaD: pos(g44),
    autresD: r2(num(O.autresCreances) + pos(g455) + pos(g47) + pos(sum(/^46/))),
    dispo: pos(banque),
    cca: pos(sum(/^486/)),
  };
  const P: PassifAnnuel = {
    capital: num(O.capital),
    resLeg: num(O.reserveLegale),
    autresRes: num(O.reserves),
    ran: r2(num(O.ran) + prior),
    resultat: Ry.net,
    emprunts: r2(num(O.emprunts) - sum(/^16/)),
    decouverts: neg(banque),
    associes: r2(num(O.cca) + neg(g455)),
    avancesRecues: T ? T.clientsCrediteurs : neg(g411),
    fournisseurs: T ? T.fournisseurs : r2(num(O.fournisseurs) + neg(g401)),
    personnel: neg(g42),
    sociaux: neg(g43),
    etatIs: r2(isCum),
    etatTva: neg(g44),
    autresImpots: 0,
    autresDettes: r2(num(O.autresDettes) + neg(g47) + neg(sum(/^46/))),
    pca: neg(sum(/^487/)),
    provisions: neg(sum(/^15/)),
  };
  // compte de résultat
  const Ey = entries(d, (x) => inYear(x, y));
  const s = (re: RegExp): number =>
    r2(Ey.filter((e) => re.test(e.c)).reduce((acc, e) => acc + e.de - e.cr, 0));
  const ventes = -s(/^707/);
  const prodServ = -s(/^70[1-68]/);
  const exportHT = Math.min(
    ventes,
    r2(
      d.factures
        .filter((f) => inYear(f.date, y) && num(f.taux) === 0)
        .reduce((acc, f) => acc + invT(f).ht, 0),
    ),
  );
  const base = {
    ventes,
    ventesFr: r2(ventes - exportHT),
    ventesEx: exportHT,
    prodServ,
    ca: r2(ventes + prodServ),
    prodStockee: 0,
    subv: -s(/^74/),
    reprises: -s(/^78/),
    autresProd: -s(/^75/),
    achatsMarch: s(/^607/),
    varStock: Ry.vs,
    achatsMP: s(/^60[12]/),
    varMP: 0,
    externes: s(/^(60[3-689]|61|62)/) - s(/^603/),
    impots: s(/^63/),
    salaires: s(/^64[1-4]/),
    charSoc: s(/^64[5-8]/),
    dotations: s(/^681/),
    autresCh: s(/^65/),
    prodFin: -s(/^76/),
    chFin: s(/^66/),
    prodExc: -s(/^77/),
    chExc: s(/^67/),
    is: Ry.is,
    att: Ry.att,
  };
  const prodExpl = r2(base.ca + base.prodStockee + base.subv + base.reprises + base.autresProd);
  const chExpl = r2(
    base.achatsMarch +
      base.varStock +
      base.achatsMP +
      base.varMP +
      base.externes +
      base.impots +
      base.salaires +
      base.charSoc +
      base.dotations +
      base.autresCh,
  );
  const resExpl = r2(prodExpl - chExpl);
  const resFin = r2(base.prodFin - base.chFin);
  const rcai = r2(resExpl + resFin);
  const resExc = r2(base.prodExc - base.chExc);
  const totProd = r2(prodExpl + base.prodFin + base.prodExc);
  const totCh = r2(chExpl + base.chFin + base.chExc + base.is);
  const CR: CompteResultat = {
    ...base,
    prodExpl,
    chExpl,
    resExpl,
    resFin,
    rcai,
    resExc,
    totProd,
    totCh,
    net: r2(totProd - totCh),
  };
  P.resultat = CR.net;
  const eff = d.salaries.filter(
    (x) => (!x.entree || x.entree <= fin) && (!x.sortie || x.sortie >= fin),
  ).length;
  return { y, A, P, CR, eff, R: Ry };
}

/** Totaux du bilan détaillé. */
export interface TotauxAnnuels {
  immoB: number;
  immoA: number;
  immoNet: number;
  circB: number;
  circDep: number;
  circ: number;
  actif: number;
  /** Capitaux propres. */
  cp: number;
  prov: number;
  dettes: number;
  passif: number;
  /** Écart entre actif et passif (0 si le bilan est équilibré). */
  ecart: number;
}

export function annualTotals(D: Annuel | null): TotauxAnnuels | null {
  if (!D) return null;
  const A = D.A;
  const P = D.P;
  const immoNet = r2(A.immoIncB - A.immoIncA + A.immoCorpB - A.immoCorpA + A.immoFin);
  const circB = r2(
    A.stock +
      A.avances +
      A.clients +
      A.fournDeb +
      A.personnelD +
      A.sociauxD +
      A.etatIsD +
      A.etatTvaD +
      A.autresD +
      A.dispo +
      A.cca,
  );
  const circ = r2(circB - A.depStock - A.depCli);
  const cp = r2(P.capital + P.resLeg + P.autresRes + P.ran + P.resultat);
  const prov = r2(P.provisions || 0);
  const dettes = r2(
    P.emprunts +
      P.decouverts +
      P.associes +
      P.avancesRecues +
      P.fournisseurs +
      P.personnel +
      P.sociaux +
      P.etatIs +
      P.etatTva +
      P.autresImpots +
      P.autresDettes +
      P.pca,
  );
  return {
    immoB: r2(A.immoIncB + A.immoCorpB + A.immoFin),
    immoA: r2(A.immoIncA + A.immoCorpA),
    immoNet,
    circB,
    circDep: r2(A.depStock + A.depCli),
    circ,
    actif: r2(immoNet + circ),
    cp,
    prov,
    dettes,
    passif: r2(cp + prov + dettes),
    ecart: r2(immoNet + circ - cp - prov - dettes),
  };
}

/** Identité de la société pour les documents. */
export interface InfosSociete {
  nom: string;
  forme: string;
  adr: string;
  adr1: string;
  ville: string;
  /** SIREN en trois groupes de trois chiffres. */
  siren: string;
  rcs: string;
  naf: string;
}

export function coInfo(d: Dossier): InfosSociete {
  const c = d.cfg;
  const siren = String(c.siret || '')
    .replace(/\D/g, '')
    .slice(0, 9);
  return {
    nom: c.nom || 'Ma société',
    forme: c.forme || '',
    adr: [c.adr, c.ville].filter(Boolean).join(' '),
    adr1: c.adr || '',
    ville: c.ville || '',
    siren: siren ? siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : '',
    rcs: c.rcs || '',
    naf: c.naf || '',
  };
}

/** Soldes intermédiaires de gestion. */
export interface Sig {
  ventes: number;
  /** Marge commerciale. */
  mc: number;
  /** Production vendue. */
  prod: number;
  /** Consommations externes. */
  conso: number;
  /** Valeur ajoutée. */
  va: number;
  /** Excédent brut d'exploitation. */
  ebe: number;
  /** Résultat d'exploitation, courant avant impôt, exceptionnel. */
  rex: number;
  rcai: number;
  rexc: number;
  is: number;
  net: number;
  /** Capacité d'autofinancement. */
  caf: number;
  ca: number;
  /** Charges de personnel. */
  perso: number;
}

export function sigOf(C: CompteResultat): Sig {
  const mc = r2(C.ventes - C.achatsMarch - C.varStock);
  const prod = r2(C.prodServ + C.prodStockee);
  const conso = r2(C.achatsMP + C.varMP + C.externes);
  const va = r2(mc + prod - conso);
  const ebe = r2(va + C.subv - C.impots - C.salaires - C.charSoc);
  return {
    ventes: C.ventes,
    mc,
    prod,
    conso,
    va,
    ebe,
    rex: C.resExpl,
    rcai: C.rcai,
    rexc: C.resExc,
    is: C.is,
    net: C.net,
    caf: r2(C.net + C.dotations),
    ca: C.ca,
    perso: r2(C.salaires + C.charSoc),
  };
}

/** Montant court pour un chiffre clé : 1,25 M€, 48 k€, 950 €. */
export const eurK = (v: number): string => {
  const a = Math.abs(v);
  return (
    (v < 0 ? '-' : '') +
    (a >= 1e6
      ? (a / 1e6).toFixed(2).replace('.', ',') + ' M€'
      : a >= 1e4
        ? Math.round(a / 1e3).toLocaleString('fr-FR') + ' k€'
        : Math.round(a).toLocaleString('fr-FR') + ' €')
  );
};

/** Évolution en % par rapport à l'année précédente (`null` si elle n'a pas de sens). */
export const evo = (a: number, b: number | null | undefined): number | null =>
  b == null || !b ? null : ((a - b) / Math.abs(b)) * 100;

/** Un indicateur de la plaquette : libellé, valeur affichée, explication. */
export type Indicateur = readonly [libelle: string, valeur: string, explication: string];

export interface Indicateurs {
  /** Dettes à court terme. */
  dettesCT: number;
  /** Besoin en fonds de roulement. */
  bfr: number;
  /** Fonds de roulement. */
  fr: number;
  /** Trésorerie nette. */
  tn: number;
  /** Les 9 ratios de la plaquette. */
  ratios: Indicateur[];
}

/** Les ratios et l'équilibre financier d'une année (chiffres de la plaquette bancaire). */
export function indicateurs(N: Annuel & { CR: CompteResultat }, TN: TotauxAnnuels): Indicateurs {
  const G = sigOf(N.CR);
  const caTTC = r2(N.CR.ventesFr * 1.2 + N.CR.ventesEx + N.CR.prodServ * 1.2);
  const achTTC = r2((N.CR.achatsMarch + N.CR.externes) * 1.2);
  const dettesCT = r2(TN.dettes - N.P.emprunts);
  const bfr = r2(
    N.A.stock +
      N.A.clients +
      N.A.avances +
      N.A.fournDeb +
      N.A.personnelD +
      N.A.sociauxD +
      N.A.etatTvaD +
      N.A.autresD +
      N.A.cca -
      N.P.fournisseurs -
      N.P.personnel -
      N.P.sociaux -
      N.P.etatIs -
      N.P.etatTva -
      N.P.autresImpots -
      N.P.autresDettes -
      N.P.avancesRecues -
      N.P.pca,
  );
  const pct1 = (a: number, b: number): string =>
    b ? ((a / b) * 100).toFixed(1).replace('.', ',') + ' %' : '-';
  const ratios: Indicateur[] = [
    ['Taux de marge commerciale', pct1(G.mc, G.ventes), 'Marge sur les ventes de marchandises'],
    ["EBE / chiffre d'affaires", pct1(G.ebe, G.ca), "Rentabilité de l'exploitation"],
    ['Rentabilité nette', pct1(G.net, G.ca), "Résultat net / chiffre d'affaires"],
    [
      'Autonomie financière',
      TN.actif ? ((TN.cp / TN.actif) * 100).toFixed(0) + ' %' : '-',
      'Capitaux propres / total du bilan',
    ],
    [
      'Liquidité générale',
      dettesCT ? (TN.circ / dettesCT).toFixed(2).replace('.', ',') : '-',
      'Actif circulant / dettes à court terme',
    ],
    ['Besoin en fonds de roulement', eurK(bfr), "Stock + créances - dettes d'exploitation"],
    [
      'Délai de paiement clients',
      caTTC ? Math.round((N.A.clients / caTTC) * 360) + ' jours' : '-',
      'Créances clients / CA TTC × 360',
    ],
    [
      'Délai de paiement fournisseurs',
      achTTC ? Math.round((N.P.fournisseurs / achTTC) * 360) + ' jours' : '-',
      'Dettes fournisseurs / achats TTC × 360',
    ],
    [
      'Endettement financier',
      TN.cp > 0 ? ((r2(N.P.emprunts + N.P.decouverts) / TN.cp) * 100).toFixed(0) + ' %' : '-',
      'Emprunts et découverts / capitaux propres',
    ],
  ];
  return {
    dettesCT,
    bfr,
    fr: r2(TN.cp + N.P.emprunts - TN.immoNet),
    tn: r2(N.A.dispo - N.P.decouverts),
    ratios,
  };
}
