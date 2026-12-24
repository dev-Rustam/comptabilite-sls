/**
 * La liasse fiscale complète du régime simplifié : les montants des sept
 * tableaux 2033-A à 2033-G (formulaires DGFiP n° 2033-A-SD à 2033-G-SD,
 * millésime 2026, cerfa n° 15948*08, et leur notice n° 2033-NOT-SD,
 * https://www.impots.gouv.fr/formulaire/2033-sd/bilan-simplifie).
 *
 * La comptabilité donne les montants, les réponses aux questions donnent ce
 * qu'elle ne sait pas, et une case corrigée à la main passe avant tout. Les
 * montants sont à l'euro, et chaque total est la somme de ses cases.
 *
 * Les tableaux 2033-A et 2033-B de la v1 (`bilan.ts`) suivent l'ancien
 * formulaire et restent ceux des écrans Bilan et Résultat.
 */
import { detailDeDepart, ouvYear } from './bilan';
import { tiersDuBilan } from './comptes-tiers';
import { entries } from './ecritures';
import { formeEtCapital, impotDeLaForme, sansAssocies } from './forme-societe';
import { immoLab, plan } from './immobilisations';
import { casesCorrigees, montantReponse, reponseFiscale } from './liasse-reponses';
import { num, r2 } from './nombres';
import { accLab } from './plan-comptable';
import { resultat } from './resultat';
import { stockValue } from './stock';
import { cmp, eur } from './texte';
import type { ConfigFiscale, ConfigSociete, Dossier, Immobilisation } from './types';

// ───────────── Une case ─────────────

/** D'où vient le montant d'une case. */
export type SourceCase =
  /** Les écritures de la comptabilité. */
  | 'calcul'
  /** Une réponse à une question. */
  | 'reponse'
  /** Corrigé à la main. */
  | 'tape'
  /** Un total, ou une case reprise d'un autre tableau : elle ne se corrige pas ici. */
  | 'total'
  | 'reprise';

/** Une ligne du détail d'une case : un compte, une réponse… au centime. */
export interface DetailCase {
  libelle: string;
  montant: number;
}

export interface CaseLiasse {
  /** Lettre du tableau et numéro de la case : `A068`. */
  cle: string;
  /** À l'euro. */
  montant: number;
  /** Ce que le logiciel avait calculé, avant une correction à la main. */
  calcule: number;
  source: SourceCase;
  detail: DetailCase[];
  /** Les cases d'où vient une case reprise. */
  de: string;
}

/**
 * Montant à l'euro le plus proche : « La fraction d'euro égale à 0,50 est
 * comptée pour 1 » (notice n° 2033-NOT-SD, « Les arrondis fiscaux »).
 */
export const euros = (v: number): number => (v < 0 ? -1 : 1) * Math.round(Math.abs(r2(v))) || 0;

// ───────────── Immobilisations par nature (2033-C) ─────────────

/** Les lignes du tableau des immobilisations, et les comptes de chacune. */
export const NATURES_IMMO = [
  {
    cle: 'fonds',
    libelle: 'Fonds commercial',
    compte: /^20[67]/,
    amort: /^280[67]/,
    brut: ['C400', 'C402', 'C404', 'C406'],
    usure: ['C495', 'C497', 'C498', 'C499'],
  },
  {
    cle: 'incorporel',
    libelle: 'Autres immobilisations incorporelles (logiciels, marques…)',
    compte: /^20/,
    amort: /^280/,
    brut: ['C410', 'C412', 'C414', 'C416'],
    usure: ['C500', 'C502', 'C504', 'C506'],
  },
  {
    cle: 'terrains',
    libelle: 'Terrains',
    compte: /^21[12]/,
    amort: /^281[12]/,
    brut: ['C420', 'C422', 'C424', 'C426'],
    usure: ['C510', 'C512', 'C514', 'C516'],
  },
  {
    cle: 'constructions',
    libelle: 'Constructions et leurs agencements',
    compte: /^21[34]/,
    amort: /^281[34]/,
    brut: ['C430', 'C432', 'C434', 'C436'],
    usure: ['C520', 'C522', 'C524', 'C526'],
  },
  {
    cle: 'techniques',
    libelle: 'Installations techniques, matériel et outillage industriels',
    compte: /^215/,
    amort: /^2815/,
    brut: ['C440', 'C442', 'C444', 'C446'],
    usure: ['C530', 'C532', 'C534', 'C536'],
  },
  {
    cle: 'agencements',
    libelle: 'Installations générales, agencements, aménagements divers',
    compte: /^2181/,
    amort: /^28181/,
    brut: ['C450', 'C452', 'C454', 'C456'],
    usure: ['C540', 'C542', 'C544', 'C546'],
  },
  {
    cle: 'transport',
    libelle: 'Matériel de transport',
    compte: /^2182/,
    amort: /^28182/,
    brut: ['C460', 'C462', 'C464', 'C466'],
    usure: ['C550', 'C552', 'C554', 'C556'],
  },
  {
    cle: 'autres',
    libelle: 'Autres immobilisations corporelles (informatique, mobilier…)',
    compte: /^2[1-5]/,
    amort: /^28/,
    brut: ['C470', 'C472', 'C474', 'C476'],
    usure: ['C560', 'C562', 'C564', 'C566'],
  },
  {
    cle: 'financieres',
    libelle: 'Immobilisations financières (dépôts de garantie…)',
    compte: /^2[67]/,
    amort: null,
    brut: ['C480', 'C482', 'C484', 'C486'],
    usure: null,
  },
] as const;

export type NatureImmo = (typeof NATURES_IMMO)[number]['cle'];
type Colonnes = readonly [debut: string, plus: string, moins: string, fin: string];

/** La nature d'un compte d'immobilisation (2…) ou d'amortissement (28…), ou `null`. */
export function natureImmo(compte: string): NatureImmo | null {
  const c = /^28/.test(compte) ? 'amort' : 'compte';
  return NATURES_IMMO.find((n) => n[c]?.test(compte))?.cle ?? null;
}

/** Les provisions du 2033-D : comptes et cases (début, dotations, reprises, fin). */
export const NATURES_PROVISION: readonly {
  libelle: string;
  compte: RegExp;
  cases: Colonnes;
}[] = [
  {
    libelle: 'Amortissements dérogatoires',
    compte: /^145/,
    cases: ['D600', 'D602', 'D604', 'D606'],
  },
  {
    libelle: 'Autres provisions réglementées',
    compte: /^14/,
    cases: ['D610', 'D612', 'D614', 'D616'],
  },
  {
    libelle: 'Provisions pour risques et charges',
    compte: /^15/,
    cases: ['D620', 'D622', 'D624', 'D626'],
  },
  { libelle: 'Sur immobilisations', compte: /^29/, cases: ['D630', 'D632', 'D634', 'D636'] },
  { libelle: 'Sur stocks et en cours', compte: /^39/, cases: ['D640', 'D642', 'D644', 'D646'] },
  { libelle: 'Sur comptes clients', compte: /^491/, cases: ['D650', 'D652', 'D654', 'D656'] },
  {
    libelle: 'Autres provisions pour dépréciation',
    compte: /^(49|59)/,
    cases: ['D660', 'D662', 'D664', 'D666'],
  },
];

// ───────────── Règles fiscales ─────────────

/**
 * Prix au-delà duquel l'amortissement d'une voiture de tourisme n'est plus
 * déductible, selon ses grammes de CO2 par kilomètre (norme WLTP), pour une
 * voiture achetée depuis le 1er janvier 2021 (article 39, 4 du CGI ; montants
 * repris dans la notice n° 2033-NOT-SD 2026, case 330).
 */
export const LIMITES_VOITURE: readonly (readonly [cle: string, libelle: string, limite: number])[] =
  [
    ['co2-0', 'Moins de 20 g de CO2 par km (électrique)', 30000],
    ['co2-20', 'De 20 à 49 g (hybride rechargeable)', 20300],
    ['co2-50', 'De 50 à 160 g', 18300],
    ['co2-161', 'Plus de 160 g', 9900],
  ];

/** Chiffre d'affaires au-dessus duquel le 2033-E est à remplir (notice n° 2033-NOT-SD 2026). */
export const SEUIL_VALEUR_AJOUTEE = 152500;

/**
 * Plafonds du régime simplifié : 840 000 € pour la vente de biens, 254 000 €
 * pour les autres activités (notice n° 2033-NOT-SD 2026).
 */
export const PLAFONDS_SIMPLIFIE = { biens: 840000, services: 254000 } as const;

/**
 * Pertes des années passées déductibles d'un bénéfice : 1 000 000 €, plus la
 * moitié de ce qui dépasse (article 209, I du CGI, repris dans la notice
 * n° 2033-NOT-SD 2026, case 360).
 */
export const deficitImputable = (benefice: number): number =>
  Math.min(benefice, 1_000_000 + Math.max(0, benefice - 1_000_000) / 2);

/** Impôt sur les sociétés d'un bénéfice fiscal, à l'euro : mêmes taux que `resultat` (v1). */
export function impotSur(benefice: number, cfg: ConfigSociete): number {
  if (benefice <= 0) return 0;
  const plafond = num(cfg.isPlafond || 42500);
  return euros(
    cfg.isReduit === 'non'
      ? 0.25 * benefice
      : 0.15 * Math.min(benefice, plafond) + 0.25 * Math.max(0, benefice - plafond),
  );
}

/** La société paie-t-elle l'impôt sur les sociétés ? La réponse donnée, sinon ce que dit sa forme. */
export function aLImpotSocietes(d: Dossier, annee: number): boolean {
  const r = reponseFiscale(d.fiscal, annee, 'impot');
  return r ? r.texte !== 'ir' : impotDeLaForme(d.cfg.forme) !== 'ir';
}

/** Nombre de mois de l'exercice : 12, ou moins l'année de la création. */
export function dureeExercice(d: Dossier, annee: number): number {
  const creation = String(d.cfg.creation ?? '');
  if (!/^\d{4}-\d{2}/.test(creation)) return 12;
  const an = Number(creation.slice(0, 4));
  return an > annee ? 0 : an === annee ? 13 - Number(creation.slice(5, 7)) : 12;
}

/**
 * Effectif moyen : « la moyenne arithmétique des effectifs à la fin de chacun
 * des trimestres de l'exercice » (notice n° 2033-NOT-SD, case 376). Stagiaires,
 * intérimaires et personnes mises à disposition n'ont pas de contrat de
 * travail payé par l'entreprise.
 */
export function effectifMoyen(d: Dossier, annee: number, apprentis = false): number {
  const fins = ['03-31', '06-30', '09-30', '12-31'].map((j) => `${annee}-${j}`);
  const n = d.salaries
    .filter((s) => !/^(stage|int[ée]rim|mise à disposition)/i.test(s.contrat ?? ''))
    .filter((s) => !apprentis || /^apprentissage/i.test(s.contrat ?? ''))
    .reduce(
      (t, s) =>
        t + fins.filter((f) => (!s.entree || s.entree <= f) && (!s.sortie || s.sortie >= f)).length,
      0,
    );
  return r2(n / 4);
}

// ───────────── Les comptes ─────────────

interface Mouvement {
  de: number;
  cr: number;
}
type Sens = 'solde' | 'debit' | 'credit';

/** Les mouvements de chaque compte, année par année, depuis le premier exercice suivi. */
export interface ComptesAnnuels {
  d: Dossier;
  y0: number;
  annees: Map<number, Map<string, Mouvement>>;
}

export function comptesAnnuels(d: Dossier, y0: number, y: number): ComptesAnnuels {
  const annees = new Map<number, Map<string, Mouvement>>();
  for (const e of entries(d, (x) => !!x && x >= y0 + '-01-01' && x <= y + '-12-31')) {
    const an = Number(e.d.slice(0, 4));
    let M = annees.get(an);
    if (!M) annees.set(an, (M = new Map<string, Mouvement>()));
    const m = M.get(e.c) ?? { de: 0, cr: 0 };
    M.set(e.c, { de: r2(m.de + e.de), cr: r2(m.cr + e.cr) });
  }
  return { d, y0, annees };
}

/** Le détail des comptes choisis, de l'année `de` à l'année `a` (débits en plus). */
export function detailComptes(
  K: ComptesAnnuels,
  re: RegExp,
  de: number,
  a: number,
  sens: Sens = 'solde',
  sauf?: RegExp,
): DetailCase[] {
  const T = new Map<string, number>();
  for (let an = de; an <= a; an++) {
    for (const [c, m] of K.annees.get(an) ?? []) {
      if (!re.test(c) || sauf?.test(c)) continue;
      const v = sens === 'solde' ? m.de - m.cr : sens === 'debit' ? m.de : m.cr;
      T.set(c, r2((T.get(c) ?? 0) + v));
    }
  }
  return [...T]
    .filter(([, v]) => v)
    .sort((x, y) => cmp(x[0], y[0]))
    .map(([c, montant]) => ({ libelle: `${c} · ${accLab(c) || immoLab(c)}`, montant }));
}

export const somme = (D: readonly DetailCase[]): number => r2(D.reduce((s, x) => s + x.montant, 0));
const inverse = (D: readonly DetailCase[]): DetailCase[] =>
  D.map((x) => ({ ...x, montant: r2(-x.montant) }));
const ligne = (libelle: string, montant: number): DetailCase[] =>
  montant ? [{ libelle, montant: r2(montant) }] : [];

/** Les comptes de résultat et leur case du 2033-B : la première règle qui convient l'emporte. */
const POSTES: readonly (readonly [cle: string, comptes: RegExp])[] = [
  // « Production vendue de services » : travaux, études et prestations (notice, case 218), donc 704 et 705
  ['B210', /^(707|7097|709$)/],
  ['B214', /^70(9?)[123]/],
  ['B218', /^70/],
  ['B222', /^71/],
  ['B224', /^72/],
  ['B226', /^74/],
  ['B280', /^7(6|86)/],
  ['B290', /^7(7|87)/],
  ['B230', /^7/],
  ['B234', /^60(9?)7/],
  ['B238', /^60(9?)[12]/],
  ['B240', /^603/],
  ['B242', /^6[012]/],
  ['B244', /^63/],
  ['B250', /^(64[1-4]|649|691)/],
  ['B252', /^64/],
  ['B254', /^681([12]|$)/],
  ['B256', /^681/],
  ['B262', /^65/],
  ['B294', /^6(6|86)/],
  ['B300', /^6(7|87)/],
];
/** Variation du stock (calculée à part) et impôt payé (il solde la dette de l'État). */
const HORS_RESULTAT = /^(6037|69[5-9])/;

const posteDe = (c: string): string => POSTES.find(([, re]) => re.test(c))?.[0] ?? 'B262';

/** Le résultat de l'année avant impôt, au centime, case par case. */
function postesResultat(K: ComptesAnnuels, an: number): Map<string, DetailCase[]> {
  const P = new Map<string, DetailCase[]>();
  for (const x of detailComptes(K, /^[67]/, an, an, 'solde', HORS_RESULTAT)) {
    const compte = x.libelle.split(' ')[0] as string;
    const cle = posteDe(compte);
    const L = P.get(cle) ?? [];
    L.push(/^7/.test(compte) ? { ...x, montant: r2(-x.montant) } : x);
    P.set(cle, L);
  }
  const debut = stockValue(K.d, an - 1 + '-12-31');
  const fin = stockValue(K.d, an + '-12-31');
  P.set('B236', [
    ...ligne('Stock de marchandises au début', debut),
    ...ligne('Stock de marchandises à la fin', -fin),
  ]);
  return P;
}
const PRODUITS = /^B(21|22|230|280|290)/;
const avantImpot = (P: ReadonlyMap<string, DetailCase[]>): number =>
  r2([...P].reduce((s, [k, D]) => s + (PRODUITS.test(k) ? 1 : -1) * somme(D), 0));

// ───────────── Le calcul d'une année ─────────────

/** Un bien vendu ou mis au rebut dans l'année (2033-C, cadre III). */
export interface Cession {
  libelle: string;
  valeur: number;
  amortissements: number;
  residuelle: number;
  prix: number;
  courtTerme: number;
  longTerme: number;
}

export interface AnneeLiasse {
  annee: number;
  impotSocietes: boolean;
  cases: Map<string, CaseLiasse>;
  cessions: Cession[];
  /** Résultat avant impôt au centime, et impôt retenu. */
  avantImpot: number;
  impot: number;
  /** Écart entre l'actif et le passif, dans les comptes puis dans les cases. */
  ecartComptes: number;
  ecart: number;
}

/**
 * Biens sortis dans l'année. À l'impôt sur les sociétés, tout est à court terme
 * (le long terme ne concerne que des titres : notice, 2033-C, cadre III). À
 * l'impôt sur le revenu, article 39 duodecies du CGI : à court terme si le bien
 * a moins de deux ans, sinon à hauteur des amortissements déduits (gain), ou en
 * entier s'il s'amortit (perte).
 */
function cessionsDe(d: Dossier, an: number, impotSocietes: boolean): Cession[] {
  const sorti = (im: Immobilisation): boolean => String(im.sortie?.date ?? '').startsWith(an + '-');
  return d.immos.filter(sorti).map((im) => {
    const cum = plan(im).at(-1)?.cum ?? 0;
    const [valeur, amortissements, prix] = [num(im.valeur), cum, num(im.sortie?.prix)].map(
      euros,
    ) as [number, number, number];
    const residuelle = valeur - amortissements;
    const gain = prix - residuelle;
    const deuxAns = (im.dateAcq || im.dateService || '').replace(/^\d{4}/, (a) => String(+a + 2));
    const court =
      impotSocietes || String(im.sortie?.date) < deuxAns
        ? gain
        : gain >= 0
          ? Math.min(gain, amortissements)
          : num(im.duree) > 0
            ? gain
            : 0;
    return {
      libelle: im.libelle || immoLab(String(im.compte ?? '')),
      valeur,
      amortissements,
      residuelle,
      prix,
      courtTerme: court,
      longTerme: gain - court,
    };
  });
}

type ParNature = Partial<Record<NatureImmo, { brut: number; amort: number }>>;

/** La répartition donnée des immobilisations du bilan de départ, ou `null` si elle le dépasse. */
export function repartitionDepart(d: Dossier, y0: number): ParNature | null {
  const R: ParNature = {};
  const reste = { brut: num(d.ouv.immoBrut), amort: num(d.ouv.immoAmort) };
  for (const n of NATURES_IMMO) {
    const lu = (quoi: 'brut' | 'amort'): number => {
      const v = montantReponse(d.fiscal, y0, `immosdepart:${n.cle}:${quoi}`);
      reste[quoi] = r2(reste[quoi] - v);
      return v;
    };
    R[n.cle] = { brut: lu('brut'), amort: lu('amort') };
  }
  // une liasse est à l'euro : ses arrondis ne comptent pas
  return reste.brut < -5 || reste.amort < -5 ? null : R;
}

/** Les immobilisations du bilan de départ par nature : ce qui n'est pas réparti est dans « autres ». */
export function immosDeDepart(d: Dossier, y0: number): Required<ParNature> {
  const R = repartitionDepart(d, y0) ?? {};
  const somme = (quoi: 'brut' | 'amort'): number =>
    Object.values(R).reduce((s, x) => s + x[quoi], 0);
  const vide = { brut: 0, amort: 0 };
  const autres = {
    brut: r2(num(d.ouv.immoBrut) - somme('brut') + (R.autres?.brut ?? 0)),
    amort: r2(num(d.ouv.immoAmort) - somme('amort') + (R.autres?.amort ?? 0)),
  };
  return {
    ...(Object.fromEntries(NATURES_IMMO.map((n) => [n.cle, vide])) as Required<ParNature>),
    ...R,
    autres,
    financieres: { brut: num(d.ouv.immoFin), amort: 0 },
  };
}

/** Ce que les années d'avant laissent : résultats, impôts et pertes à reporter. */
interface Report {
  resultats: number;
  impots: number;
  deficits: number;
}

function calculer(
  K: ComptesAnnuels,
  an: number,
  avant: Report,
  corrections: ReadonlyMap<string, number>,
  arrondi: ReadonlyMap<string, number>,
): AnneeLiasse & { exacts: Map<string, number> } {
  const { d, y0 } = K;
  const F: ConfigFiscale = d.fiscal;
  const O = d.ouv;
  const cases = new Map<string, CaseLiasse>();
  const exacts = new Map<string, number>();
  const v = (cle: string): number => cases.get(cle)?.montant ?? 0;
  const noter = (
    cle: string,
    exact: number,
    detail: DetailCase[],
    source: 'calcul' | 'reponse',
  ): number => {
    exacts.set(cle, exact);
    const calcule = euros(exact) + (arrondi.get(cle) ?? 0);
    const tape = corrections.get(cle);
    cases.set(cle, {
      cle,
      montant: tape ?? calcule,
      calcule,
      source: tape === undefined ? source : 'tape',
      detail,
      de: '',
    });
    return v(cle);
  };
  /** Une case remplie par ce détail. */
  const poser = (cle: string, D: DetailCase[], source: 'calcul' | 'reponse' = 'calcul'): number =>
    noter(cle, somme(D), D, source);
  /** Un total, ou une case reprise d'un autre endroit : elle ne se corrige pas. */
  const total = (cle: string, montant: number, de = ''): number => {
    const m = montant || 0;
    cases.set(cle, {
      cle,
      montant: m,
      calcule: m,
      source: de ? 'reprise' : 'total',
      detail: [],
      de,
    });
    return m;
  };
  const plus = (...cles: readonly string[]): number => cles.reduce((s, c) => s + v(c), 0);
  const compte = (re: RegExp, sauf?: RegExp): DetailCase[] =>
    detailComptes(K, re, y0, an, 'solde', sauf);
  const reponse = (cle: string, libelle: string): DetailCase[] =>
    ligne(libelle, montantReponse(F, an, cle));
  const impotSocietes = aLImpotSocietes(d, an);
  const individuelle = sansAssocies(formeEtCapital(d.cfg.forme ?? '').forme);

  // ── 2033-C : immobilisations et amortissements ──
  const depart = immosDeDepart(d, y0);
  /** Début, augmentations, diminutions, fin : la fin d'une année est toujours le début de la suivante. */
  const tableau = (
    cols: Colonnes,
    ouverture: number,
    re: RegExp,
    signe: 1 | -1,
    sauf?: RegExp,
  ): void => {
    const signer = (D: DetailCase[]): DetailCase[] => (signe === 1 ? D : inverse(D));
    const debut = [
      ...ligne('Bilan de départ', ouverture),
      ...signer(detailComptes(K, re, y0, an - 1, 'solde', sauf)),
    ];
    const [entrees, sorties] = (signe === 1 ? ['debit', 'credit'] : ['credit', 'debit']) as [
      Sens,
      Sens,
    ];
    const D = detailComptes(K, re, an, an, entrees, sauf);
    const S = detailComptes(K, re, an, an, sorties, sauf);
    poser(cols[0], debut);
    poser(cols[2], S);
    const fin = euros(somme(debut) + somme(D) - somme(S));
    noter(cols[1], fin - euros(somme(debut)) + euros(somme(S)), D, 'calcul');
    total(cols[3], v(cols[0]) + v(cols[1]) - v(cols[2]));
  };
  const totauxColonnes = (cols: Colonnes, lignes: readonly Colonnes[]): void =>
    cols.forEach((c, i) => total(c, plus(...lignes.map((l) => l[i] as string))));
  let dejaPris: RegExp | undefined;
  let dejaUses: RegExp | undefined;
  const ou = (a: RegExp | undefined, b: RegExp): RegExp =>
    a ? new RegExp(`${a.source}|${b.source}`) : b;
  for (const n of NATURES_IMMO) {
    tableau(n.brut, depart[n.cle].brut, n.compte, 1, dejaPris);
    dejaPris = ou(dejaPris, n.compte);
    if (!n.usure) continue;
    tableau(n.usure, depart[n.cle].amort, n.amort, -1, dejaUses);
    dejaUses = ou(dejaUses, n.amort);
  }
  totauxColonnes(
    ['C490', 'C492', 'C494', 'C496'],
    NATURES_IMMO.map((n) => n.brut),
  );
  totauxColonnes(
    ['C570', 'C572', 'C574', 'C576'],
    NATURES_IMMO.flatMap((n) => (n.usure ? [n.usure] : [])),
  );
  const cessions = cessionsDe(d, an, impotSocietes);
  const cumul = (k: Exclude<keyof Cession, 'libelle'>): number =>
    cessions.reduce((s, c) => s + c[k], 0);
  total('C578', cumul('valeur'));
  total('C580', cumul('amortissements'));
  total('C582', cumul('residuelle'));
  total('C584', cumul('prix'));
  total('C586', cumul('courtTerme'));
  total('C587', cumul('longTerme'));
  for (const c of ['C590', 'C594']) poser(c, []);
  total('C596', plus('C586', 'C590'));
  total('C597', plus('C587', 'C594'));

  // ── 2033-D, cadre I : provisions ──
  let provisionsVues: RegExp | undefined;
  for (const n of NATURES_PROVISION) {
    tableau(n.cases, 0, n.compte, -1, provisionsVues);
    provisionsVues = ou(provisionsVues, n.compte);
  }
  for (const c of ['D601', 'D603', 'D605', 'D607']) poser(c, []);
  totauxColonnes(
    ['D680', 'D682', 'D684', 'D686'],
    NATURES_PROVISION.map((n) => n.cases),
  );
  for (const n of [68, 70, 71, 72, 73, 74, 75, 76]) {
    poser(`D${n}${n === 68 ? 1 : 0}`, []);
    poser(`D${n}${n === 68 ? 3 : 5}`, []);
  }
  total('D770', plus('D681', ...[70, 71, 72, 73, 74, 75, 76].map((n) => `D${n}0`)));
  total('D775', plus('D683', ...[70, 71, 72, 73, 74, 75, 76].map((n) => `D${n}5`)));
  poser('D780', reponse('provisions', 'Provisions non déductibles'), 'reponse');

  // ── 2033-B, cadre A : résultat comptable ──
  const P = postesResultat(K, an);
  const poste = (cle: string): DetailCase[] => P.get(cle) ?? [];
  for (const c of ['B209', 'B215', 'B217']) {
    poser(c, reponse('etranger:' + c.slice(1), 'Ventes à l’étranger'), 'reponse');
  }
  for (const c of ['B210', 'B214', 'B218', 'B222', 'B224', 'B226', 'B230']) poser(c, poste(c));
  total('B232', plus('B210', 'B214', 'B218', 'B222', 'B224', 'B226', 'B230'));
  for (const c of ['B234', 'B236', 'B238', 'B240', 'B242', 'B244', 'B250', 'B252', 'B262']) {
    poser(c, poste(c));
  }
  /** La même dotation est dans deux tableaux : l'arrondi du 2033-B suit celui du 2033-C ou du 2033-D. */
  const dotation = (cle: string, autre: readonly string[]): void => {
    const D = poste(cle);
    const la = r2(autre.reduce((s, c) => s + (somme(cases.get(c)?.detail ?? []) || 0), 0));
    if (la === somme(D)) noter(cle, plus(...autre), D, 'calcul');
    else poser(cle, D);
  };
  dotation(
    'B254',
    NATURES_IMMO.flatMap((n) => (n.usure ? [n.usure[1]] : [])),
  );
  dotation('B256', ['D622', 'D632', 'D642', 'D652', 'D662']);
  poser('Bmobilier', detailComptes(K, /^612[^5]|^612$/, an, an));
  poser('Bimmobilier', detailComptes(K, /^6125/, an, an));
  // contribution économique territoriale : CFE et CVAE
  poser('B243', detailComptes(K, /^63511/, an, an));
  poser('B380', detailComptes(K, /^646/, an, an));
  for (const c of ['B255', 'B259', 'B260', 'B347', 'B348']) poser(c, []);
  total(
    'B264',
    plus('B234', 'B236', 'B238', 'B240', 'B242', 'B244', 'B250', 'B252', 'B254', 'B256', 'B262'),
  );
  total('B270', v('B232') - v('B264'));
  for (const c of ['B280', 'B290', 'B294', 'B300']) poser(c, poste(c));

  // ── 2033-B, cadre B : résultat fiscal ──
  poser('B316', reponse('perso', 'Dépenses personnelles payées par l’entreprise'), 'reponse');
  poser('B318', voituresNonDeductibles(d, an), 'reponse');
  total('B322', v('D780'), '2033-D, case 780');
  const taxeVoitures = reponse('taxevoiture', 'Taxe sur les voitures de la société');
  poser(
    'B247',
    reponse('interets', 'Intérêts versés aux associés au-dessus du maximum'),
    'reponse',
  );
  poser('B248', []);
  const longTerme = impotSocietes ? 0 : v('C587');
  poser(
    'B330',
    [
      ...reponse('amendes', 'Amendes et pénalités'),
      ...reponse('dons', 'Dons'),
      ...reponse('loyervoiture', 'Loyers de voiture non déductibles'),
      ...ligne('Intérêts versés aux associés au-dessus du maximum', v('B247')),
      ...ligne('Perte à long terme sur un bien vendu', Math.max(0, -longTerme)),
    ],
    'reponse',
  );
  for (const c of ['B249', 'B251', 'B998', 'B999', 'B997']) poser(c, []);
  const ZONES = ['986', '987', '989', '127', '138', '991', '181', '345', '344', '992', '993'].map(
    (n) => 'B' + n,
  );
  const DIVERS = ['346', '655', '643', '645', '647', '648', '641', '990', '649'].map(
    (n) => 'B' + n,
  );
  for (const c of [...ZONES, ...DIVERS]) poser(c, []);
  total('B342', plus(...ZONES));
  poser('B350', [
    ...ligne('Cases « dont »', plus(...DIVERS)),
    ...ligne('Gain à long terme sur un bien vendu, taxé à part', Math.max(0, longTerme)),
  ]);
  // pertes des années d'avant : la dernière liasse la première année, puis la case 870 de l'an passé
  if (impotSocietes) {
    if (an === y0) poser('D982', reponse('deficits', 'Pertes des années d’avant'), 'reponse');
    else poser('D982', ligne(`Case 870 de la liasse ${an - 1}`, avant.deficits));
  } else poser('D982', []);
  poser('D982bis', []);
  poser('D982ter', []);

  const reintegrations = ['B316', 'B318', 'B322', 'B324', 'B330', 'B251', 'B998', 'B999'];
  // l'impôt est lui-même réintégré (case 324) : le résultat fiscal n'en dépend pas, sauf case corrigée
  let impot = 0;
  for (let tour = 0; tour < 30; tour++) {
    poser('B306', ligne('Impôt sur les sociétés calculé', impot));
    total('B310', plus('B270', 'B280', 'B290') - plus('B294', 'B300', 'B306'));
    total('B312', Math.max(0, v('B310')), 'case 310');
    total('B314', Math.max(0, -v('B310')), 'case 310');
    noter(
      'B324',
      v('B306') + somme(taxeVoitures),
      [...ligne('Impôt sur les sociétés (case 306)', v('B306')), ...taxeVoitures],
      'calcul',
    );
    const fiscal = v('B312') - v('B314') + plus(...reintegrations) - plus('B997', 'B342', 'B350');
    total('B352', Math.max(0, fiscal));
    total('B354', Math.max(0, -fiscal));
    poser('B356', []);
    poser(
      'B360',
      ligne(
        'Pertes des années d’avant',
        Math.min(plus('D982', 'D982bis'), Math.floor(deficitImputable(v('B352')))),
      ),
    );
    total('B370', Math.max(0, v('B352') - v('B360')));
    total('B372', Math.max(0, v('B354') - v('B356')));
    const suivant = impotSocietes ? impotSur(v('B370'), d.cfg) : 0;
    if (suivant === impot) break;
    impot = suivant;
  }

  // ── 2033-D, cadres II à IV ──
  if (impotSocietes) {
    total('D983', v('B360'), '2033-B, case 360');
    total('D984', plus('D982', 'D982bis') - v('D983'));
    total('D860', v('B372'), '2033-B, case 372');
    total('D870', plus('D984', 'D860'));
  } else for (const c of ['D983', 'D984', 'D860', 'D870']) total(c, 0);
  for (const c of ['D325', 'D381', 'D327', 'D398', 'D397', 'D690', 'D691']) poser(c, []);
  const dansLAnnee = (re: RegExp, signe: 1 | -1): DetailCase[] => {
    const D = detailComptes(K, re, an, an);
    return signe === 1 ? D : inverse(D);
  };
  // la TVA des importations est due et déduite sur la même déclaration : elle est des deux côtés
  poser('D374', dansLAnnee(/^445(7|2)/, -1));
  poser('D378', dansLAnnee(/^44566/, 1));
  poser('D399', individuelle ? detailComptes(K, /^(455|108)/, an, an, 'debit') : []);
  // revenu brut social (notice, cases 692 et 693) ; pour les gérants de société, il se calcule associé par associé
  const social =
    individuelle && !impotSocietes
      ? v('B312') -
        v('B314') +
        plus('B380', 'B348', 'B316', 'B318', 'B322', 'B324', 'B330', 'B251') -
        v('B350') +
        plus('B655', 'B643', 'B645', 'B647', 'B648', 'B641', 'B990', 'B649', 'D690') -
        v('D691')
      : 0;
  total('D692', Math.max(0, -social));
  total('D693', Math.max(0, social));

  // ── 2033-A : bilan ──
  const usure = (de: string, re: RegExp): DetailCase[] => [
    ...ligne('Amortissements (2033-C)', plus(...de.split(' '))),
    ...inverse(compte(re)),
  ];
  const reprise = (cle: string, ...de: readonly string[]): number =>
    total(
      cle,
      plus(...de),
      `2033-C, case${de.length > 1 ? 's' : ''} ${de.map((c) => c.slice(1)).join(', ')}`,
    );
  reprise('A010', 'C406');
  reprise('A014', 'C416');
  reprise('A028', 'C426', 'C436', 'C446', 'C456', 'C466', 'C476');
  reprise('A040', 'C486');
  poser('A012', usure('C499', /^290[67]/));
  poser('A016', usure('C506', /^290[^67]|^290$/));
  poser('A030', usure('C516 C526 C536 C546 C556 C566', /^29[1-5]/));
  poser('A042', inverse(compte(/^29[67]/)));
  total('A044', plus('A010', 'A014', 'A028', 'A040'));
  total('A048', plus('A012', 'A016', 'A030', 'A042'));

  const stock = stockValue(d, an + '-12-31');
  poser('A050', compte(/^3/, /^3[79]/));
  poser('A052', inverse(compte(/^39[1-6]/)));
  poser('A060', ligne('Stock de marchandises au coût moyen', stock));
  poser('A062', inverse(compte(/^39/, /^39[1-6]/)));

  // Clients et fournisseurs : compte par compte si le détail de départ est connu, sinon au total.
  const avances = compte(/^409/);
  const fin = an + '-12-31';
  const T = detailDeDepart(d) ? tiersDuBilan(d, y0, fin) : null;
  const clientsNets = r2(num(O.clients) + somme(compte(/^41/)));
  const fournisseursNets = r2(num(O.fournisseurs) - somme(compte(/^40/, /^409/)));
  const clients = T ? T.clients : Math.max(0, clientsNets);
  const clientsCrediteurs = T ? T.clientsCrediteurs : Math.max(0, -clientsNets);
  const fournisseurs = T ? T.fournisseurs : Math.max(0, fournisseursNets);
  const fournisseursDebiteurs = T ? T.fournisseursDebiteurs : Math.max(0, -fournisseursNets);

  // Les autres comptes de tiers, par groupe comme en v1 (positif : une créance).
  const etatImpots = r2(somme(compte(/^(44|69[5-9])/)) - avant.impots - v('B306'));
  const groupes = {
    etat: etatImpots,
    social: somme(compte(/^4[23]/)),
    // une charge ou un produit d'avance repris sans avoir été compté ici vient du bilan de départ
    divers: r2(
      somme(compte(/^(4[678]|58|8)/, /^48[67]/)) +
        Math.min(0, somme(compte(/^486/))) +
        Math.max(0, somme(compte(/^487/))),
    ),
  };
  // Ce qui était dû ou à recevoir au départ se solde avec ce qui a été payé ou reçu depuis.
  let dettesDepart = num(O.autresDettes);
  let creancesDepart = num(O.autresCreances);
  for (const g of ['etat', 'social', 'divers'] as const) {
    if (groupes[g] > 0 && dettesDepart > 0) {
      const t = Math.min(groupes[g], dettesDepart);
      groupes[g] = r2(groupes[g] - t);
      dettesDepart = r2(dettesDepart - t);
    } else if (groupes[g] < 0 && creancesDepart > 0) {
      const t = Math.min(-groupes[g], creancesDepart);
      groupes[g] = r2(groupes[g] + t);
      creancesDepart = r2(creancesDepart - t);
    }
  }
  const NOMS = {
    etat: 'État : TVA et impôts (44)',
    social: 'Personnel et organismes sociaux (42, 43)',
    divers: "Débiteurs, créditeurs et compte d'attente (46, 47, 58)",
  } as const;
  const cote = (g: keyof typeof groupes, signe: 1 | -1): DetailCase[] =>
    ligne(NOMS[g], Math.max(0, signe * groupes[g]));
  // comptes courants : le départ et les mouvements (455), moins le capital encore à verser (456)
  const associes = r2(num(O.cca) - somme(compte(/^45/)) - num(O.capitalNonVerse));
  const courant = individuelle ? 0 : associes;

  poser('A064', ligne('Avances versées aux fournisseurs (409)', Math.max(0, somme(avances))));
  poser('A066', []);
  poser('A068', ligne('Factures clients à encaisser (41)', clients));
  poser('A070', inverse(compte(/^49[01]/)));
  poser('A072', [
    ...ligne('Autres créances du bilan de départ', creancesDepart),
    ...ligne('Fournisseurs payés en trop ou d’avance (40)', fournisseursDebiteurs),
    ...cote('etat', 1),
    ...cote('social', 1),
    ...cote('divers', 1),
    ...ligne('Associés (45)', Math.max(0, -courant)),
  ]);
  poser('A074', inverse(compte(/^49/, /^49[01]/)));
  poser('A092', somme(compte(/^486/)) > 0 ? compte(/^486/) : []);
  poser('A094', []);
  poser('A080', compte(/^50/));
  poser('A082', inverse(compte(/^59/)));
  const banque = r2(num(O.banque) + somme(compte(/^5[1-7]/)));
  poser('A084', ligne('Banque et caisse (51, 53)', Math.max(0, banque)));
  poser('A086', []);
  total('A096', plus('A050', 'A060', 'A064', 'A068', 'A072', 'A092', 'A080', 'A084'));
  total('A098', plus('A052', 'A062', 'A066', 'A070', 'A074', 'A094', 'A082', 'A086'));
  total('A110', plus('A044', 'A096'));
  total('A112', plus('A048', 'A098'));

  poser('A120', [
    ...ligne(individuelle ? "Compte de l'exploitant au départ" : 'Capital', num(O.capital)),
    ...inverse(compte(/^10[1-48]/)),
    ...(individuelle
      ? [
          ...ligne('Apports et retraits (45)', associes),
          ...ligne('Résultats des années d’avant', avant.resultats - avant.impots),
        ]
      : []),
  ]);
  poser('A124', inverse(compte(/^10[57]/)));
  poser('A126', [...ligne('Bilan de départ', num(O.reserveLegale)), ...inverse(compte(/^1061/))]);
  poser('A130', inverse(compte(/^106[24]/)));
  poser('A131', []);
  poser('A132', [
    ...ligne('Bilan de départ', num(O.reserves)),
    ...inverse(compte(/^10/, /^10([1-578]|6[124])/)),
  ]);
  poser('A134', [
    ...ligne('Bilan de départ', num(O.ran)),
    ...(individuelle
      ? []
      : ligne('Résultats des années d’avant, après impôt', avant.resultats - avant.impots)),
    ...inverse(compte(/^1[12]/)),
  ]);
  total('A136', v('B310'), '2033-B, case 310');
  poser('A137', inverse(compte(/^13/)));
  total('A140', plus('D606', 'D616'), '2033-D, cases 606 et 616');
  total('A142', plus('A120', 'A124', 'A126', 'A130', 'A132', 'A134', 'A136', 'A137', 'A140'));
  total('A154', v('D626'), '2033-D, case 626');
  poser('A156', [
    ...ligne('Emprunts restant dus au départ', num(O.emprunts)),
    ...inverse(compte(/^1[678]/)),
    ...ligne('Découvert en banque', Math.max(0, -banque)),
  ]);
  poser('A164', ligne('Avances et trop-perçus des clients (41)', clientsCrediteurs));
  poser('A166', [
    ...ligne('Factures fournisseurs à payer (40)', fournisseurs),
    ...ligne('Fournisseurs débiteurs (409)', Math.max(0, -somme(avances))),
  ]);
  poser('A172', [
    ...cote('etat', -1),
    ...cote('social', -1),
    ...ligne('Autres dettes du bilan de départ', dettesDepart),
  ]);
  const tva = Math.max(0, -somme(compte(/^445/)));
  poser('A169', ligne('TVA à payer (445)', Math.min(tva, Math.max(0, exacts.get('A172') ?? 0))));
  poser('A173', ligne('Comptes courants d’associés (455)', Math.max(0, courant)));
  poser('A175', cote('divers', -1));
  poser('A174', somme(compte(/^487/)) < 0 ? inverse(compte(/^487/)) : []);
  total('A176', plus('A156', 'A164', 'A166', 'A172', 'A173', 'A175', 'A174'));
  total('A180', plus('A142', 'A154', 'A176'));
  poser('A193', []);
  poser('A195', reponse('emprunts', 'Emprunts à rembourser dans plus d’un an'), 'reponse');
  poser('A197', []);
  poser('A199', ligne('Associés (455)', Math.max(0, -courant - num(O.capitalNonVerse))));
  total('A182', v('C492'), '2033-C, case 492');
  total('A184', v('C584'), '2033-C, case 584');

  // ── 2033-E : effectifs et valeur ajoutée ──
  /** Un nombre de personnes : une moyenne, qui garde ses décimales. */
  const personnes = (cle: string, n: number, source: 'calcul' | 'reponse'): void => {
    const tape = corrections.get(cle);
    cases.set(cle, {
      cle,
      montant: tape ?? n,
      calcule: n,
      source: tape === undefined ? source : 'tape',
      detail: [],
      de: '',
    });
  };
  personnes('E376', effectifMoyen(d, an), 'calcul');
  personnes('E657', montantReponse(F, an, 'apprentis:657'), 'reponse');
  personnes('E651', montantReponse(F, an, 'apprentis:651'), 'reponse');
  personnes('E861', 0, 'calcul');
  const annee = (re: RegExp, signe: 1 | -1, sauf?: RegExp): DetailCase[] => {
    const D = detailComptes(K, re, an, an, 'solde', sauf);
    return signe === 1 ? D : inverse(D);
  };
  const cession = r2(somme(annee(/^757/, -1)) - somme(annee(/^657/, 1)));
  poser('E108', annee(/^70/, -1));
  poser('E118', annee(/^751/, -1));
  poser('E119', []);
  total('E106', plus('E108', 'E118', 'E119'));
  poser('E115', [
    ...annee(/^75/, -1, /^75[157]/),
    ...ligne('Gain sur les biens vendus (757 − 657)', Math.max(0, cession)),
  ]);
  poser('E143', annee(/^72/, -1));
  poser('E113', annee(/^74/, -1));
  const variation = [...poste('B236'), ...annee(/^(603|713)/, 1, /^6037/)];
  poser('E111', somme(variation) < 0 ? inverse(variation) : []);
  poser('E153', []);
  total('E144', plus('E115', 'E143', 'E113', 'E111', 'E153'));
  poser('E121', annee(/^60/, 1, /^603/));
  poser('E145', somme(variation) > 0 ? variation : []);
  poser('E125', annee(/^6[12]/, 1, /^61[23]/));
  // locations de plus de six mois : non déductibles de la valeur ajoutée (notice, case 146)
  const loyers = annee(/^61[23]/, 1);
  const longs = Math.min(
    reponseFiscale(F, an, 'loyers') ? montantReponse(F, an, 'loyers') : somme(loyers),
    Math.max(0, somme(loyers)),
  );
  poser('E310', [...loyers, ...ligne('Locations de plus de 6 mois', -longs)]);
  poser('E133', []);
  poser('E148', annee(/^65/, 1, /^65[57]/));
  poser('E128', []);
  poser('E135', []);
  poser('E150', ligne('Perte sur les biens vendus (657 − 757)', Math.max(0, -cession)));
  total('E152', plus('E121', 'E145', 'E125', 'E310', 'E133', 'E148', 'E128', 'E135', 'E150'));
  total('E137', plus('E106', 'E144') - v('E152'));
  poser('E117', ligne('Valeur ajoutée (case 137)', Math.max(0, v('E137'))));
  poser('E022', ligne('Case 106, sur douze mois', (v('E106') * 12) / (dureeExercice(d, an) || 12)));
  personnes('E023', v('E376'), 'calcul');
  poser('E026', []);

  const res = avantImpot(P);
  const exact = (L: readonly string[]): number =>
    r2(L.reduce((s, c) => s + (exacts.get(c) ?? v(c)), 0));
  const actifNet = r2(
    somme([
      ...ligne('', num(O.immoBrut) + num(O.immoFin) - num(O.immoAmort)),
      ...compte(/^2/),
      ...compte(/^3/, /^37/),
      ...ligne('', stock),
      ...compte(/^(49|59)/),
    ]) + exact(['A064', 'A068', 'A072', 'A092', 'A080', 'A084']),
  );
  const passif = r2(
    exact(['A120', 'A124', 'A126', 'A130', 'A132', 'A134', 'A137']) +
      res -
      v('B306') -
      somme(compte(/^1[45]/)) +
      exact(['A156', 'A164', 'A166', 'A172', 'A173', 'A175', 'A174']),
  );
  return {
    annee: an,
    impotSocietes,
    cases,
    cessions,
    avantImpot: res,
    impot: v('B306'),
    ecartComptes: r2(actifNet - passif),
    ecart: v('A110') - v('A112') - v('A180'),
    exacts,
  };
}

/** Amortissement non déductible des voitures de tourisme : la part du prix au-dessus de la limite. */
function voituresNonDeductibles(d: Dossier, an: number): DetailCase[] {
  return d.immos.flatMap((im) => {
    const x = partNonDeductible(im, an, reponseFiscale(d.fiscal, an, 'voiture:' + im.id)?.texte);
    return ligne(`${im.libelle || 'Voiture'} : prix au-dessus de la limite`, x);
  });
}

/** La dotation de l'année d'une voiture, pour la part de son prix qui dépasse la limite. */
export function partNonDeductible(
  im: Immobilisation,
  an: number,
  choix: string | undefined,
): number {
  const limite = LIMITES_VOITURE.find(([k]) => k === choix)?.[2];
  const prix = num(im.valeur);
  if (!limite || prix <= limite) return 0;
  const dot = plan(im).find((x) => x.y === an)?.dot ?? 0;
  return r2((dot * (prix - limite)) / prix);
}

type AvecExacts = ReturnType<typeof calculer>;

/** Les cases qui peuvent porter un euro d'arrondi, et leur sens dans le total. */
const PORTEUSES_RESULTAT: readonly (readonly [cle: string, sens: 1 | -1])[] = [
  ...['B210', 'B214', 'B218', 'B226', 'B230', 'B280', 'B290'].map((c) => [c, 1] as const),
  ...['B242', 'B262', 'B244', 'B234', 'B238', 'B250', 'B252', 'B294', 'B300'].map(
    (c) => [c, -1] as const,
  ),
];
const PORTEUSES_BILAN: typeof PORTEUSES_RESULTAT = [
  ...['A072', 'A068', 'A084', 'A064', 'A092'].map((c) => [c, 1] as const),
  ...['A166', 'A172', 'A175', 'A173', 'A156', 'A174', 'A164', 'A134'].map((c) => [c, -1] as const),
];

/**
 * Chaque case est arrondie seule : leur somme peut s'écarter d'un euro ou deux
 * du vrai total. L'écart est rendu, euro par euro, aux cases dont l'arrondi
 * allait déjà le plus dans l'autre sens : aucune ne bouge de plus d'un euro.
 */
function rendre(
  L: AvecExacts,
  ecart: number,
  porteuses: typeof PORTEUSES_RESULTAT,
  A: Map<string, number>,
): void {
  const pas = ecart > 0 ? -1 : 1;
  porteuses
    .flatMap(([c, sens]) => {
      const exact = L.exacts.get(c);
      return exact ? [{ c, sens, gain: pas * sens * (exact - euros(exact)) }] : [];
    })
    .sort((x, y) => y.gain - x.gain)
    .slice(0, Math.abs(ecart))
    .forEach((x) => A.set(x.c, pas * x.sens));
}

/** L'année calculée deux fois sans correction pour placer l'arrondi, puis avec les cases corrigées. */
function calculerAnnee(K: ComptesAnnuels, an: number, report: Report): AnneeLiasse {
  const A = new Map<string, number>();
  const sans = new Map<string, number>();
  const un = calculer(K, an, report, sans, A);
  const m = (c: string): number => un.cases.get(c)?.montant ?? 0;
  rendre(un, m('B310') + m('B306') - euros(un.avantImpot), PORTEUSES_RESULTAT, A);
  const deux = calculer(K, an, report, sans, A);
  rendre(deux, deux.ecart - euros(deux.ecartComptes), PORTEUSES_BILAN, A);
  const { exacts: _, ...L } = calculer(K, an, report, casesCorrigees(K.d.fiscal, an), A);
  return L;
}

// ───────────── La liasse d'une année ─────────────

export const messagesLiasseComplete = {
  avant: 'Pas de liasse avant le premier exercice suivi.',
} as const;

export interface LiasseComplete extends AnneeLiasse {
  y0: number;
  /** Ce qu'il faut savoir avant de s'en servir. */
  alertes: string[];
  notes: string[];
}

/**
 * La liasse de l'année `y`, ou `null` avant le premier exercice suivi. Les
 * années d'avant sont refaites dans l'ordre : leurs impôts et leurs pertes
 * comptent dans celle-ci.
 */
export function liasseComplete(d: Dossier, y: number): LiasseComplete | null {
  const y0 = ouvYear(d, y);
  if (y < y0) return null;
  const K = comptesAnnuels(d, y0, y);
  const report: Report = { resultats: 0, impots: 0, deficits: 0 };
  for (let an = y0; an < y; an++) {
    const L = calculerAnnee(K, an, report);
    report.resultats = r2(report.resultats + L.avantImpot);
    report.impots = r2(report.impots + L.impot);
    report.deficits = L.cases.get('D870')?.montant ?? 0;
  }
  const L = calculerAnnee(K, y, report);
  return { ...L, y0, ...avertissements(d, y, L, K) };
}

function avertissements(
  d: Dossier,
  y: number,
  L: AnneeLiasse,
  K: ComptesAnnuels,
): { alertes: string[]; notes: string[] } {
  const v = (c: string): number => L.cases.get(c)?.montant ?? 0;
  const alertes: string[] = [];
  const notes: string[] = [];
  if (L.ecart) {
    alertes.push(
      Math.abs(L.ecartComptes) >= 0.01
        ? `L'actif et le passif n'ont pas le même total (écart ${eur(Math.abs(L.ecart))}) : vérifie le bilan de départ.`
        : `Tes corrections décalent le bilan : l'actif et le passif ont ${eur(Math.abs(L.ecart))} d'écart.`,
    );
  }
  const attente = somme(detailComptes(K, /^471/, K.y0, y));
  if (attente) {
    alertes.push(
      `${eur(Math.abs(attente))} de banque ne sont pas encore classés : ils sont dans « Autres ${attente > 0 ? 'créances' : 'dettes'} ».`,
    );
  }
  const duree = dureeExercice(d, y) || 12;
  const biens = (plusDe(v, 'B210', 'B214') * 12) / duree;
  const services = (v('B218') * 12) / duree;
  if (biens + services > PLAFONDS_SIMPLIFIE.biens || services > PLAFONDS_SIMPLIFIE.services) {
    alertes.push(
      `Tes ventes de ${y} dépassent un plafond du régime simplifié (${eur(PLAFONDS_SIMPLIFIE.biens)} en tout, dont ${eur(PLAFONDS_SIMPLIFIE.services)} de services). Au régime normal, la liasse est différente (formulaires 2050 et suivants) : demande à ton expert-comptable.`,
    );
  }
  const estime = resultat(d, y).is;
  if (L.impotSocietes && Math.abs(L.impot - estime) > 1) {
    notes.push(
      `Impôt sur les sociétés : ${eur(L.impot)} ici, d'après tes réponses et tes pertes à reporter. L'onglet Comptabilité montre une estimation sans elles : ${eur(estime)}.`,
    );
  }
  if (!L.impotSocietes) {
    notes.push(
      "Ton entreprise est à l'impôt sur le revenu : pas d'impôt sur les sociétés dans la liasse, le bénéfice est repris dans ta déclaration de revenus.",
    );
  }
  return { alertes, notes };
}
const plusDe = (v: (c: string) => number, ...L: string[]): number =>
  L.reduce((s, c) => s + v(c), 0);
