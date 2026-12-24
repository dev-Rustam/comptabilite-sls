/**
 * Bilan de départ repris du dernier bilan de l'expert-comptable : lecture de la
 * liasse (tableau 2033-A) ou du fichier des écritures comptables (FEC) de
 * l'exercice d'avant. Rien n'est enregistré ici : chaque montant est proposé
 * avec sa provenance, puis validé par l'utilisateur.
 */
import { apportsDe } from './apports';
import { firstDataYear } from './bilan';
import { frDate, pad } from './dates';
import type { MorceauPdf } from './lecture';
import { NATURES_IMMO, natureImmo } from './liasse';
import { num, r2 } from './nombres';
import { stockValue } from './stock';
import { cmp, eur, normTxt } from './texte';
import type { Dossier, Ouverture, SoldeTiers, SourceFiscale } from './types';

/** Les montants du bilan de départ. */
export const CHAMPS_DEPART = [
  'capital',
  'reserveLegale',
  'reserves',
  'ran',
  'immoBrut',
  'immoAmort',
  'immoFin',
  'banque',
  'clients',
  'autresCreances',
  'capitalNonVerse',
  'emprunts',
  'fournisseurs',
  'cca',
  'autresDettes',
] as const;

export type ChampDepart = (typeof CHAMPS_DEPART)[number];

/** Un montant lu, et d'où il vient (« cases 134 et 136 », « comptes 512, 530 »). */
export interface MontantLu {
  montant: number;
  detail: string;
}

/** Ce qui a été lu dans la liasse ou le FEC. */
export interface LectureDepart {
  origine: 'liasse' | 'fec';
  /** Date de clôture du bilan lu, AAAA-MM-JJ (vide si elle n'est pas trouvée). */
  cloture: string;
  champs: Partial<Record<ChampDepart, MontantLu>>;
  /** Stock du bilan lu : le logiciel, lui, le calcule d'après les fiches produits. */
  stock: number;
  /** Le solde de chaque client et de chaque fournisseur (FEC seulement). */
  tiers: SoldeTiers[];
  /** Ce que le document répond aux questions de la liasse (immobilisations par nature, pertes). */
  reponses: ReponseLue[];
  /** SIREN écrit dans le document, s'il y en a un. */
  siren: string;
  alertes: string[];
}

/** Une réponse trouvée dans le document : la question, son choix et ses montants. */
export interface ReponseLue {
  cle: 'immosdepart' | 'deficits';
  choix: 'oui' | 'non';
  /** Montant par sous-question (`transport:brut`), ou clé vide pour celui de la question. */
  montants: Readonly<Record<string, number>>;
}

/** Un document qui n'a pas pu être lu, avec ce qu'il faut faire. */
export interface LectureRefusee {
  refus: string;
}

export const estRefus = (x: object): x is LectureRefusee => 'refus' in x;

const totaux = (
  champs: LectureDepart['champs'],
  stock: number,
): { actif: number; passif: number } => {
  const v = (k: ChampDepart): number => champs[k]?.montant ?? 0;
  return {
    actif: r2(
      v('immoBrut') -
        v('immoAmort') +
        v('immoFin') +
        stock +
        v('banque') +
        v('clients') +
        v('autresCreances') +
        v('capitalNonVerse'),
    ),
    passif: r2(
      v('capital') +
        v('reserveLegale') +
        v('reserves') +
        v('ran') +
        v('emprunts') +
        v('fournisseurs') +
        v('cca') +
        v('autresDettes'),
    ),
  };
};

// ───────────── Fichier des écritures comptables (FEC) ─────────────

export const messagesFec = {
  pasUnFec:
    "Ce fichier n'est pas un FEC. Demande à ton expert-comptable le « fichier des écritures comptables » de l'année : un fichier texte dont le nom finit par FEC et la date de clôture.",
  vide: 'Ce FEC ne contient aucune écriture.',
  desequilibre: (ecart: number): string =>
    `Dans ce FEC, le total des débits et celui des crédits sont différents (écart ${eur(ecart)}) : demande un nouveau fichier à ton expert-comptable.`,
} as const;

/** Un montant de FEC : « 1234,56 », « 1 234.56 » ou « -12,00 ». */
const montantFec = (s: string | undefined): number => num((s ?? '').trim());

/** Où va le solde d'un compte (débit moins crédit) dans le bilan de départ. Classes du plan comptable général. */
function posteDe(c: string, solde: number): { poste: ChampDepart | 'stock'; signe: 1 | -1 } {
  const actif = (poste: ChampDepart | 'stock'): { poste: ChampDepart | 'stock'; signe: 1 } => ({
    poste,
    signe: 1,
  });
  const passif = (poste: ChampDepart): { poste: ChampDepart; signe: -1 } => ({ poste, signe: -1 });
  // capital souscrit non appelé (109) et associés, opérations sur le capital (456)
  if (/^109/.test(c) || (/^456/.test(c) && solde > 0)) return actif('capitalNonVerse');
  if (/^10[18]/.test(c)) return passif('capital');
  if (/^1061/.test(c)) return passif('reserveLegale');
  // le résultat de l'année rejoint le report à nouveau tant que son affectation n'est pas votée
  if (/^(1[12]|[67])/.test(c)) return passif('ran');
  if (/^1[034]/.test(c)) return passif('reserves');
  if (/^1[67]/.test(c)) return passif('emprunts');
  if (/^1/.test(c)) return passif('autresDettes');
  if (/^2[89]/.test(c)) return passif('immoAmort');
  if (/^2[67]/.test(c)) return actif('immoFin');
  if (/^2/.test(c)) return actif('immoBrut');
  if (/^3/.test(c)) return actif('stock');
  if (/^40(?!9)/.test(c)) return passif('fournisseurs');
  if (/^(41(?!9)|491)/.test(c)) return actif('clients');
  if (/^455/.test(c) && solde < 0) return passif('cca');
  if (/^5[1-8]/.test(c)) return actif('banque');
  return solde > 0 ? actif('autresCreances') : passif('autresDettes');
}

/** « comptes 512, 530 et 3 autres » */
function listeCourte(mot: string, L: readonly string[]): string {
  const vus = [...new Set(L)].sort();
  const montres = vus.slice(0, 5);
  const reste = vus.length - montres.length;
  return (
    mot +
    (vus.length > 1 ? 's' : '') +
    ' ' +
    montres.join(', ') +
    (reste ? ` et ${reste} autre${reste > 1 ? 's' : ''}` : '')
  );
}

/**
 * Lit un FEC (article A47 A-1 du livre des procédures fiscales : 18 colonnes
 * séparées par une tabulation ou « | », montants en débit/crédit ou en
 * montant/sens) et en sort le bilan de clôture.
 *
 * @param nom le nom du fichier : SIREN, « FEC », puis la date de clôture
 */
export function lireFec(texte: string, nom = ''): LectureDepart | LectureRefusee {
  const lignes = texte.replace(/^\ufeff/, '').split(/\r\n|\n|\r/);
  const titres = lignes[0] ?? '';
  const sep = ['\t', '|', ';'].find((s) => titres.split(s).length >= 10);
  if (!sep) return { refus: messagesFec.pasUnFec };
  const T = titres.split(sep).map((t) => normTxt(t).replace(/[^a-z]/g, ''));
  const col = (n: string): number => T.indexOf(n);
  const [cDate, cCompte, cLib, cAux, cAuxLib] = [
    col('ecrituredate'),
    col('comptenum'),
    col('comptelib'),
    col('compauxnum'),
    col('compauxlib'),
  ] as [number, number, number, number, number];
  const [cDebit, cCredit, cMontant, cSens] = [
    col('debit'),
    col('credit'),
    col('montant'),
    col('sens'),
  ] as [number, number, number, number];
  const debitCredit = cDebit >= 0 && cCredit >= 0;
  if (cDate < 0 || cCompte < 0 || (!debitCredit && (cMontant < 0 || cSens < 0))) {
    return { refus: messagesFec.pasUnFec };
  }

  const soldes = new Map<string, number>();
  const tiers = new Map<string, { compte: '411' | '401'; code: string; nom: string; v: number }>();
  let derniere = '';
  let ecart = 0;
  let n = 0;
  for (const l of lignes.slice(1)) {
    if (!l.trim()) continue;
    const c = l.split(sep).map((x) => x.trim().replace(/^"(.*)"$/, '$1'));
    const compte = (c[cCompte] ?? '').replace(/\s/g, '').toUpperCase();
    if (!/^[1-8]/.test(compte)) continue;
    // la classe 8 (engagements) n'entre pas dans le bilan
    if (compte.startsWith('8')) continue;
    const date = (c[cDate] ?? '').replace(/\D/g, '');
    if (date.length === 8 && date > derniere) derniere = date;
    let v: number;
    if (debitCredit) v = montantFec(c[cDebit]) - montantFec(c[cCredit]);
    else {
      const sens = (c[cSens] ?? '').toUpperCase();
      v = montantFec(c[cMontant]) * (sens === 'C' || sens === '-1' ? -1 : 1);
    }
    n++;
    ecart = r2(ecart + v);
    soldes.set(compte, r2((soldes.get(compte) ?? 0) + v));
    const classe = compte.startsWith('411') ? '411' : compte.startsWith('401') ? '401' : null;
    if (classe) {
      // sans compte auxiliaire, certains logiciels mettent le tiers dans le numéro : 411DUPONT
      const code = (cAux >= 0 && c[cAux]) || compte.slice(3).replace(/^0+$/, '');
      if (code) {
        const cle = classe + '|' + code;
        const t = tiers.get(cle) ?? { compte: classe, code, nom: '', v: 0 };
        t.nom ||= (cAux >= 0 && c[cAux] ? c[cAuxLib] : c[cLib]) || code;
        t.v = r2(t.v + v);
        tiers.set(cle, t);
      }
    }
  }
  if (!n) return { refus: messagesFec.vide };

  const postes: Partial<Record<ChampDepart | 'stock', { v: number; comptes: string[] }>> = {};
  for (const [c, solde] of soldes) {
    if (Math.abs(solde) < 0.005) continue;
    const { poste, signe } = posteDe(c, solde);
    const p = (postes[poste] ??= { v: 0, comptes: [] });
    p.v = r2(p.v + signe * solde);
    p.comptes.push(/^[67]/.test(c) ? c.slice(0, 1) : c.slice(0, 3));
  }
  // un total de fournisseurs débiteur est une créance, un total de clients créditeur est une dette
  const inverser = (de: ChampDepart, vers: ChampDepart): void => {
    const p = postes[de];
    if (!p || p.v >= 0) return;
    const q = (postes[vers] ??= { v: 0, comptes: [] });
    q.v = r2(q.v - p.v);
    q.comptes.push(...p.comptes);
    delete postes[de];
  };
  inverser('fournisseurs', 'autresCreances');
  inverser('clients', 'autresDettes');

  const champs: LectureDepart['champs'] = {};
  for (const k of CHAMPS_DEPART) {
    const p = postes[k];
    if (!p || Math.abs(p.v) < 0.005) continue;
    const gestion = p.comptes.some((c) => c === '6' || c === '7');
    const comptes = p.comptes.filter((c) => c.length > 1);
    champs[k] = {
      montant: p.v,
      detail: [
        comptes.length ? listeCourte('compte', comptes) : '',
        gestion ? "résultat de l'année (classes 6 et 7)" : '',
      ]
        .filter(Boolean)
        .join(' et '),
    };
  }
  // les immobilisations et leurs amortissements, par nature
  const immos: Record<string, number> = {};
  for (const [c, solde] of soldes) {
    const nature = natureImmo(c);
    if (!nature || nature === 'financieres' || Math.abs(solde) < 0.005) continue;
    const cle = `${nature}:${/^28/.test(c) ? 'amort' : 'brut'}`;
    immos[cle] = r2((immos[cle] ?? 0) + (/^28/.test(c) ? -solde : solde));
  }
  const duNom = nom.match(/^(\d{9})?.*?FEC(\d{8})/i);
  const cloture = duNom?.[2] || derniere;
  return {
    origine: 'fec',
    cloture: cloture ? `${cloture.slice(0, 4)}-${cloture.slice(4, 6)}-${cloture.slice(6, 8)}` : '',
    champs,
    stock: postes.stock?.v ?? 0,
    tiers: [...tiers.values()]
      .filter((t) => Math.abs(t.v) >= 0.005)
      .map((t) => ({
        compte: t.compte,
        code: t.code,
        nom: t.nom,
        montant: t.compte === '411' ? t.v : r2(-t.v),
      }))
      .sort((a, b) => cmp(a.compte + a.nom, b.compte + b.nom)),
    reponses: Object.keys(immos).length
      ? [{ cle: 'immosdepart', choix: 'oui', montants: immos }]
      : [],
    siren: duNom?.[1] ?? '',
    alertes: Math.abs(ecart) >= 0.01 ? [messagesFec.desequilibre(Math.abs(ecart))] : [],
  };
}

// ───────────── Liasse : bilan simplifié 2033-A ─────────────

export const messagesLiasse = {
  normal:
    "Cette liasse est au régime réel normal (formulaires 2050 et suivants) : le logiciel ne sait pas lire ses cases. Dépose plutôt le FEC de la même année, demandé à ton expert-comptable : c'est aussi plus précis.",
  illisible:
    "Le bilan (tableau 2033-A) n'a pas été trouvé dans ce fichier. Dépose le PDF donné par ton expert-comptable, ou plutôt le FEC de la même année : c'est plus précis.",
  ecart: (e: number): string =>
    `Les montants lus ne tombent pas juste (écart ${eur(Math.abs(e))} entre l'actif et le passif) : compare-les avec ta liasse avant d'enregistrer.`,
  arrondi: (e: number): string =>
    `La liasse est arrondie à l'euro : il reste un écart de ${eur(Math.abs(e))}. Corrige le montant de la banque avec ton relevé, ou dépose le FEC, qui donne les centimes.`,
} as const;

/**
 * Cases du bilan simplifié, formulaire n° 2033-A-SD (millésime 2026, cerfa 15948*08,
 * https://www.impots.gouv.fr/formulaire/2033-sd/liasse-bicsi-regime-rsi-tableaux-ndeg-2033-sd-2033-g-sd).
 * Pour chaque case, celle qui peut la suivre sur la même ligne.
 */
const SUIVANTE: Readonly<Record<string, string>> = {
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
  '131': '132',
  '169': '172',
};
const CASES = new Set([
  ...Object.keys(SUIVANTE),
  ...Object.values(SUIVANTE),
  ...['120', '124', '126', '130', '134', '136', '137', '140', '142', '154', '156', '164', '166'],
  ...['173', '174', '175', '176', '180'],
]);

/** Une grille de cases à lire : celle qui suit chaque case sur sa ligne, et toutes les cases. */
interface Grille {
  suivante: Readonly<Record<string, string>>;
  cases: ReadonlySet<string>;
}
const BILAN: Grille = { suivante: SUIVANTE, cases: CASES };

/** Tableau 2033-C : chaque ligne a quatre cases, du début à la fin de l'exercice. */
const LIGNES_C = [
  ...NATURES_IMMO.flatMap((n) => [n.brut, ...(n.usure ? [n.usure] : [])]).map((L) =>
    L.map((c) => c.slice(1)),
  ),
  ['490', '492', '494', '496'],
  ['570', '572', '574', '576'],
];
const IMMOS: Grille = {
  suivante: Object.fromEntries(
    LIGNES_C.flatMap((L) => L.slice(0, -1).map((c, i) => [c, L[i + 1] as string])),
  ),
  cases: new Set(LIGNES_C.flat()),
};
/** Tableau 2033-D, cadre II : les déficits reportables. */
const PERTES: Grille = { suivante: {}, cases: new Set(['982', '983', '984', '860', '870']) };

interface Cellule {
  s: string;
  x: number;
  fin: number;
}

/** Les lignes d'une page, chacune coupée en cellules : deux morceaux proches font la même cellule. */
function cellules(
  items: readonly (MorceauPdf & { width?: number })[],
  CASES: ReadonlySet<string>,
): Cellule[][] {
  const rangs: { y: number; L: Cellule[] }[] = [];
  for (const it of items) {
    const s = it.str.replace(/[\u00a0\u202f]/g, ' ').trim();
    if (!s) continue;
    const y = it.transform[5] as number;
    const x = it.transform[4] as number;
    let r = rangs.find((q) => Math.abs(q.y - y) <= 3);
    if (!r) rangs.push((r = { y, L: [] }));
    r.L.push({ s, x, fin: x + (it.width ?? 0) });
  }
  return rangs
    .sort((a, b) => b.y - a.y)
    .map(({ L }) => {
      const out: Cellule[] = [];
      for (const c of L.sort((a, b) => a.x - b.x)) {
        const p = out.at(-1);
        // « 12 » et « 500 » écrits en deux morceaux forment le même nombre, sauf si l'un est un numéro de case
        if (p && c.x - p.fin < 5 && !CASES.has(p.s) && !CASES.has(c.s)) {
          p.s += ' ' + c.s;
          p.fin = Math.max(p.fin, c.fin);
        } else out.push({ ...c });
      }
      return out;
    });
}

const RE_MONTANT = /^\(?\s*-?\s*\d[\d .]*(?:,\d{1,2})?\s*\)?-?$/;
const montantCase = (s: string): number => {
  const v = num(s.replace(/[()\s-]/g, '').replace(/\.(?=\d{3})/g, ''));
  return /[(-]/.test(s) ? -v : v;
};

/** Les montants de chaque case trouvée dans une page (du 2033-A, sauf autre grille). */
export function casesDePage(
  items: readonly (MorceauPdf & { width?: number })[],
  { suivante, cases }: Grille = BILAN,
): Record<string, number> {
  const C: Record<string, number> = {};
  for (const L of cellules(items, cases)) {
    for (let i = 0; i < L.length; i++) {
      const c = (L[i] as Cellule).s;
      if (!cases.has(c) || c in C) continue;
      const v = L[i + 1]?.s;
      // case vide : la suivante est le numéro de la case d'à côté
      if (v === undefined || v === suivante[c] || !RE_MONTANT.test(v)) {
        C[c] = 0;
        continue;
      }
      C[c] = montantCase(v);
      i++;
    }
  }
  return C;
}

/** Range les cases du 2033-A dans les champs du bilan de départ. */
export function departDepuisCases(
  C: Readonly<Record<string, number>>,
  cloture: string,
  siren = '',
): LectureDepart {
  const v = (k: string): number => C[k] ?? 0;
  const champs: LectureDepart['champs'] = {};
  const poser = (k: ChampDepart, plus: readonly string[], moins: readonly string[] = []): void => {
    const montant = r2(plus.reduce((s, c) => s + v(c), 0) - moins.reduce((s, c) => s + v(c), 0));
    if (montant)
      champs[k] = { montant, detail: listeCourte('case', [...plus, ...moins].filter(v)) };
  };
  poser('capital', ['120']);
  poser('reserveLegale', ['126']);
  poser('reserves', ['124', '130', '132', '137', '140']);
  poser('ran', ['134', '136']);
  poser('immoBrut', ['010', '014', '028']);
  poser('immoAmort', ['012', '016', '030']);
  poser('immoFin', ['040'], ['042']);
  poser('banque', ['084'], ['086']);
  poser('clients', ['068'], ['070']);
  poser('autresCreances', ['064', '072', '080', '092'], ['066', '074', '082', '094']);
  poser('emprunts', ['156']);
  poser('fournisseurs', ['166']);
  // Avant, la case 172 comptait toutes les autres dettes, « dont comptes courants d'associés » en 169.
  // Sur le formulaire 2026, ils ont leur case (173), comme les autres dettes (175) ; 169 est la TVA.
  if ('173' in C || '175' in C) {
    poser('cca', ['173']);
    poser('autresDettes', ['154', '164', '172', '174', '175']);
  } else {
    poser('cca', ['169']);
    poser('autresDettes', ['154', '164', '172', '174'], ['169']);
  }
  const stock = r2(v('050') - v('052') + v('060') - v('062'));
  const t = totaux(champs, stock);
  const e = r2(t.actif - t.passif);
  const alertes: string[] = [];
  if (Math.abs(e) > 5) alertes.push(messagesLiasse.ecart(e));
  else if (Math.abs(e) >= 0.01) alertes.push(messagesLiasse.arrondi(e));
  return { origine: 'liasse', cloture, champs, stock, tiers: [], reponses: [], siren, alertes };
}

/** La date de clôture écrite sur la liasse : « Exercice N clos le 31/12/2025 ». */
export function clotureEcrite(texte: string): string {
  const t = texte.replace(/\s+/g, ' ');
  const dates = [...t.matchAll(/clos\s*(?:le)?\s*:?\s*(.{0,60})/gi)]
    .map((m) => (m[1] as string).match(/(\d{2})\s*[/.-]?\s*(\d{2})\s*[/.-]?\s*(20\d{2})/))
    .filter((m) => m !== null)
    .map((m) => ({ j: Number(m[1]), m: Number(m[2]), a: Number(m[3]) }))
    .filter(({ j, m }) => j >= 1 && j <= 31 && m >= 1 && m <= 12)
    .map(({ j, m, a }) => `${a}-${pad(m)}-${pad(j)}`)
    .sort();
  return dates.at(-1) ?? '';
}

/** Les immobilisations par nature (2033-C), gardées seulement si leur total est celui du bilan. */
function immosLues(C: Readonly<Record<string, number>>, L: LectureDepart): ReponseLue[] {
  const montants: Record<string, number> = {};
  const totalDe = { brut: 0, amort: 0 };
  for (const n of NATURES_IMMO) {
    if (n.cle === 'financieres') continue;
    for (const [quoi, cols] of [
      ['brut', n.brut],
      ['amort', n.usure],
    ] as const) {
      const v = C[(cols?.[3] ?? '').slice(1)] ?? 0;
      if (v) montants[`${n.cle}:${quoi}`] = v;
      totalDe[quoi] += v;
    }
  }
  const proche = (a: number, b: number): boolean => Math.abs(a - b) <= 5;
  return totalDe.brut &&
    proche(totalDe.brut, L.champs.immoBrut?.montant ?? 0) &&
    proche(totalDe.amort, L.champs.immoAmort?.montant ?? 0)
    ? [{ cle: 'immosdepart', choix: 'oui', montants }]
    : [];
}

/** Les pertes à reporter (2033-D, case 870), si elles tombent juste avec les cases 984 et 860. */
function pertesLues(C: Readonly<Record<string, number>>): ReponseLue[] {
  const v = (c: string): number => C[c] ?? 0;
  if (!('870' in C) || Math.abs(v('870') - v('984') - v('860')) > 1) return [];
  return [
    v('870') > 0
      ? { cle: 'deficits', choix: 'oui', montants: { '': v('870') } }
      : { cle: 'deficits', choix: 'non', montants: {} },
  ];
}

/**
 * Lit le tableau 2033-A d'une liasse en PDF, à partir des morceaux de texte de
 * ses pages (leur place sert à savoir quel montant va avec quelle case).
 */
export function lireLiasse(
  pages: readonly (readonly (MorceauPdf & { width?: number })[])[],
): LectureDepart | LectureRefusee {
  const textes = pages.map((p) => p.map((i) => i.str).join(' '));
  const poids = (C: Record<string, number>): number => Object.values(C).filter(Boolean).length;
  /** La page de ce tableau : celle où le plus de cases sont remplies. */
  const lire = (titre: RegExp, grille?: Grille): Record<string, number> => {
    let meilleure: Record<string, number> = {};
    pages.forEach((p, i) => {
      if (!titre.test(textes[i] as string)) return;
      const C = casesDePage(p, grille);
      if (poids(C) > poids(meilleure) || !Object.keys(meilleure).length) meilleure = C;
    });
    return meilleure;
  };
  const meilleure = lire(/2033\s*-?\s*A|bilan\s+simplifi/i);
  // un bilan a au moins un total et deux montants
  if (poids(meilleure) < 3 || !(meilleure['110'] || meilleure['180'])) {
    const tout = textes.join(' ');
    return {
      refus:
        /\b205[0-9]\b/.test(tout) && !poids(meilleure)
          ? messagesLiasse.normal
          : messagesLiasse.illisible,
    };
  }
  const siret = textes.join(' ').match(/\b(\d{3}) ?(\d{3}) ?(\d{3}) ?\d{5}\b/);
  const L = departDepuisCases(
    meilleure,
    clotureEcrite(textes.join('\n')),
    siret ? `${siret[1]}${siret[2]}${siret[3]}` : '',
  );
  L.reponses = [
    ...immosLues(lire(/2033\s*-?\s*C|immobilisations/i, IMMOS), L),
    ...pertesLues(lire(/2033\s*-?\s*D|d[ée]ficits\s+reportables/i, PERTES)),
  ];
  return L;
}

/** Ce qu'on demande à l'IA de sortir d'une liasse ou d'un bilan. */
export const CONSIGNE_LIASSE = `Tu lis le dernier bilan d'une société française (liasse fiscale 2033-A, 2050-2051, ou comptes annuels). Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"trouve":true si le document contient un bilan sinon false,"cloture":"date de clôture AAAA-MM-JJ ou ''","siren":"9 chiffres ou ''","capital":nombre,"reserveLegale":nombre,"reserves":autres réserves, primes, écarts de réévaluation, subventions d'investissement et provisions réglementées,"ran":report à nouveau plus résultat de l'exercice (perte en négatif),"immoBrut":immobilisations incorporelles et corporelles en valeur brute,"immoAmort":leurs amortissements et dépréciations (nombre positif),"immoFin":immobilisations financières nettes,"stock":stocks nets,"clients":créances clients nettes,"autresCreances":toutes les autres créances, avances versées, placements et charges constatées d'avance,"capitalNonVerse":capital souscrit non versé,"banque":disponibilités,"emprunts":emprunts et dettes assimilées, découverts compris,"fournisseurs":dettes fournisseurs,"cca":comptes courants d'associés au passif,"autresDettes":toutes les autres dettes, provisions pour risques, avances reçues et produits constatés d'avance}
Montants de l'exercice N seulement (pas N-1), en euros avec un point décimal, 0 si la case est vide. Recopie ce qui est écrit, n'invente rien.`;

/** Vérifie et range ce que l'IA a répondu pour une liasse. */
export function departDepuisIa(
  o: Readonly<Record<string, unknown>>,
): LectureDepart | LectureRefusee {
  const champs: LectureDepart['champs'] = {};
  for (const k of CHAMPS_DEPART) {
    const montant = r2(num(o[k]));
    if (montant && Number.isFinite(montant)) champs[k] = { montant, detail: "lu par l'IA" };
  }
  if (o.trouve === false || Object.keys(champs).length < 2)
    return { refus: messagesLiasse.illisible };
  const stock = r2(num(o.stock));
  const cloture =
    typeof o.cloture === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(o.cloture) ? o.cloture : '';
  const siren = typeof o.siren === 'string' ? o.siren.replace(/\D/g, '') : '';
  const t = totaux(champs, stock);
  const e = r2(t.actif - t.passif);
  return {
    origine: 'liasse',
    cloture,
    champs,
    stock,
    tiers: [],
    reponses: [],
    siren: siren.length === 9 ? siren : '',
    alertes:
      Math.abs(e) > 5
        ? [messagesLiasse.ecart(e)]
        : Math.abs(e) >= 0.01
          ? [messagesLiasse.arrondi(e)]
          : [],
  };
}

// ───────────── Vérifier et proposer ─────────────

/** Ce que le document répond aux questions de la liasse, en clair. */
export const reponsesEnClair = (R: readonly ReponseLue[]): string[] =>
  R.map((r) =>
    r.cle === 'immosdepart'
      ? 'tes immobilisations par nature (véhicules, outillage, informatique…)'
      : r.choix === 'non'
        ? 'aucune perte à reporter'
        : `${eur(r.montants[''] ?? 0)} de pertes à déduire des prochains bénéfices`,
  );

/** Le bilan de départ proposé : un montant par champ, et ce qu'il faut savoir avant d'enregistrer. */
export interface PropositionDepart {
  /** Premier exercice suivi : l'année qui suit le bilan lu. */
  annee: number;
  champs: { cle: ChampDepart; libelle: string; valeur: string; detail: string; avant: string }[];
  alertes: string[];
}

const LIBELLES: Readonly<Record<ChampDepart, string>> = {
  capital: 'Capital social',
  reserveLegale: 'Réserve légale',
  reserves: 'Autres réserves',
  ran: 'Report à nouveau, résultat compris (perte en négatif)',
  immoBrut: 'Matériel et logiciels, prix d’achat',
  immoAmort: 'Amortissements déjà comptés',
  immoFin: 'Dépôts de garantie et titres',
  banque: 'Argent en banque et en caisse',
  clients: 'Ce que les clients devaient',
  autresCreances: 'Autres sommes à recevoir (TVA, État…)',
  capitalNonVerse: 'Capital pas encore versé par les associés',
  emprunts: 'Emprunts restant dus',
  fournisseurs: 'Ce qui était dû aux fournisseurs',
  cca: "Comptes courants d'associés",
  autresDettes: 'Autres dettes (TVA, URSSAF, impôts…)',
};

export const libelleDepart = (k: ChampDepart): string => LIBELLES[k];

/** Ce qui vient d'être lu, comparé à ce que le logiciel sait déjà. */
export function proposerDepart(d: Dossier, L: LectureDepart, annee: number): PropositionDepart {
  const alertes = [...L.alertes];
  const siren = String(d.cfg.siret ?? '')
    .replace(/\D/g, '')
    .slice(0, 9);
  if (L.siren && siren.length === 9 && L.siren !== siren) {
    alertes.unshift(
      `Attention : ce document porte le SIREN ${L.siren}, et ta société le ${siren}. Vérifie que c'est bien le bon.`,
    );
  }
  const an = L.cloture ? Number(L.cloture.slice(0, 4)) + 1 : annee;
  if (L.cloture && !L.cloture.endsWith('-12-31')) {
    alertes.push(
      `Ce bilan est arrêté au ${frDate(L.cloture)}, alors que le logiciel compte du 1er janvier au 31 décembre : vois avec ton expert-comptable avant de l'utiliser.`,
    );
  }
  if (!L.cloture) {
    alertes.push(
      "La date de clôture n'a pas été trouvée : vérifie l'année du premier exercice suivi ici.",
    );
  }
  const premiere = firstDataYear(d, an);
  if (premiere < an) {
    alertes.push(
      `Le logiciel contient déjà des opérations de ${premiere}. Le bilan commencera au 1er janvier ${an} : elles sont déjà comprises dans ces montants et ne seront pas comptées deux fois.`,
    );
  }
  const stock = stockValue(d, `${an - 1}-12-31`);
  if (Math.abs(r2(L.stock - stock)) >= 0.01) {
    alertes.push(
      `Le stock vaut ${eur(L.stock)} dans ce document et ${eur(stock)} dans tes fiches produits : complète le stock de départ dans l'onglet Stock, sinon le bilan ne tombera pas juste.`,
    );
  }
  const O = d.ouv as Readonly<Record<string, unknown>>;
  return {
    annee: an,
    champs: CHAMPS_DEPART.map((cle) => {
      const lu = L.champs[cle];
      const ancien = num(O[cle]);
      return {
        cle,
        libelle: LIBELLES[cle],
        valeur: lu ? lu.montant.toFixed(2).replace('.', ',') : '',
        detail: lu?.detail ?? '',
        avant: ancien && Math.abs(ancien - (lu?.montant ?? 0)) >= 0.01 ? eur(ancien) : '',
      };
    }),
    alertes,
  };
}

/**
 * Une société créée pendant l'exercice le reste quand on corrige ses montants à
 * la main, tant que rien ne montre qu'elle avait déjà une histoire (réserves,
 * bénéfices ou pertes passés, amortissements).
 */
export const resteNouvelle = (
  d: Dossier,
  origine: SourceFiscale,
  saisie: Readonly<Partial<Record<ChampDepart, string>>>,
): boolean =>
  d.ouv.nouvelle === 'oui' &&
  origine === 'saisie' &&
  !(['reserveLegale', 'reserves', 'ran', 'immoAmort'] as const).some((k) => num(saisie[k]));

/**
 * Les biens durables apportés à une société qui vient d'être créée : ils
 * s'ajoutent tout seuls à l'actif, on ne les retape pas dans les immobilisations.
 */
export const biensAuDepart = (
  d: Dossier,
  origine: SourceFiscale,
  saisie: Readonly<Partial<Record<ChampDepart, string>>>,
): number => (resteNouvelle(d, origine, saisie) ? apportsDe(d).biens : 0);

/** L'écart entre l'actif et le passif pendant la vérification, stock des fiches produits compris. */
export function controleDepart(
  d: Dossier,
  annee: number,
  saisie: Readonly<Partial<Record<ChampDepart, string>>>,
  origine: SourceFiscale = 'saisie',
): { equilibre: boolean; texte: string } {
  const champs = Object.fromEntries(
    CHAMPS_DEPART.map((k) => [k, { montant: num(saisie[k]), detail: '' }]),
  );
  const T = totaux(champs, stockValue(d, `${annee - 1}-12-31`));
  const biens = biensAuDepart(d, origine, saisie);
  const actif = r2(T.actif + biens);
  const passif = T.passif;
  const e = r2(actif - passif);
  const equilibre = Math.abs(e) < 0.01;
  const texte = equilibre
    ? `Ça tombe juste : ${eur(actif)} de chaque côté.`
    : `Actif ${eur(actif)}, passif ${eur(passif)} : il reste un écart de ${eur(Math.abs(e))}.`;
  return {
    equilibre,
    texte:
      biens && !equilibre && num(saisie.immoBrut)
        ? `${texte} Les biens apportés (${eur(biens)}) sont déjà comptés : ne les remets pas dans « ${libelleDepart('immoBrut')} ».`
        : texte,
  };
}

/** Le bilan d'ouverture à enregistrer, d'après ce qui a été vérifié. */
export function ouvertureDepuisDepart(
  annee: number,
  saisie: Readonly<Partial<Record<ChampDepart, string>>>,
  tiers: readonly SoldeTiers[],
): Ouverture {
  const o: Record<string, unknown> = { annee };
  for (const k of CHAMPS_DEPART) {
    const v = String(saisie[k] ?? '').trim();
    if (v !== '') o[k] = r2(num(v));
  }
  if (tiers.length) o.tiers = tiers.map((t) => ({ ...t }));
  return o;
}
