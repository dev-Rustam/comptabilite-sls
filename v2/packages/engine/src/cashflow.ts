/**
 * Le camembert de l'accueil : où part l'argent du mois, et ce qui reste (ajouté par la v2).
 *
 * C'est une vue de trésorerie : on compte l'argent qui sort de la banque, toutes taxes comprises, le
 * jour où il sort. Le cercle entier est l'argent dont la société dispose ce mois-ci : ce qu'elle avait
 * en banque au 1er, plus ce qui est rentré depuis.
 *
 * Les montants « à venir » du mois en cours sont une estimation, jamais une écriture comptable.
 */
import { MOIS, endOfMonth, moisPlus } from './dates';
import { permet, type Droits } from './droits';
import { payT } from './ecritures';
import { regler, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { RULES, compteDe } from './plan-comptable';
import { tvaQ, ventilationBanque } from './tva';
import type { Achat, ConfigSociete, Dossier, LigneBanque } from './types';
import { ventilationAchat } from './ventilation';

/** Rouge, orange, noir, gris et vert. */
export type CouleurCashflow = 'fixe' | 'flexible' | 'stock' | 'aclasser' | 'surplus';

export const COULEURS_CASHFLOW: Readonly<Record<CouleurCashflow, string>> = {
  fixe: 'Charges fixes',
  flexible: 'Charges flexibles',
  stock: 'Stock et investissements',
  aclasser: 'À classer',
  surplus: 'Surplus',
};
const ORDRE: readonly CouleurCashflow[] = ['fixe', 'flexible', 'stock', 'aclasser', 'surplus'];

/** Les familles de dépenses, et leur couleur tant qu'on n'en a pas choisi une autre. */
const FAMILLES = {
  salaires: ['Salaires', 'fixe'],
  cotisations: ['Cotisations sociales', 'fixe'],
  loyer: ['Loyers et locations', 'fixe'],
  energie: ['Électricité, eau et énergie', 'fixe'],
  assurances: ['Assurances', 'fixe'],
  telecom: ['Téléphone, internet et poste', 'fixe'],
  abonnements: ['Logiciels et abonnements', 'fixe'],
  honoraires: ['Comptable et honoraires', 'fixe'],
  emprunts: ['Emprunts', 'fixe'],
  banque: ['Frais bancaires', 'fixe'],
  impots: ['Impôts et TVA', 'fixe'],
  carburant: ['Carburant', 'flexible'],
  deplacements: ['Déplacements, hôtels et péages', 'flexible'],
  repas: ['Repas et restaurants', 'flexible'],
  vehicule: ['Entretien et réparations', 'flexible'],
  publicite: ['Publicité', 'flexible'],
  fournitures: ['Matériel et fournitures', 'flexible'],
  notes: ['Notes de frais remboursées', 'flexible'],
  autres: ['Autres dépenses', 'flexible'],
  marchandises: ['Achats de marchandises', 'stock'],
  investissements: ['Investissements', 'stock'],
  aclasser: ['Pas encore classé', 'aclasser'],
} as const satisfies Record<string, readonly [string, CouleurCashflow]>;
export type FamilleDepense = keyof typeof FAMILLES;

/** Ce qui sort sans être une dépense : une part de l'argent, mais pas du camembert. */
type Hors = 'associes' | 'hors';

/** Le premier motif qui correspond au numéro de compte donne la famille. */
const PAR_COMPTE: readonly (readonly [RegExp, FamilleDepense | Hors])[] = [
  [/^2/, 'investissements'],
  [/^(3|60[127]|6031|6037|6241)/, 'marchandises'],
  [/^(42|641|644)/, 'salaires'],
  [/^(43|645|646|647)/, 'cotisations'],
  [/^(44|63|69)/, 'impots'],
  [/^(16|661)/, 'emprunts'],
  [/^(612|613|614)/, 'loyer'],
  [/^6061/, 'energie'],
  [/^606/, 'fournitures'],
  [/^615/, 'vehicule'],
  [/^616/, 'assurances'],
  [/^622/, 'honoraires'],
  [/^623/, 'publicite'],
  [/^(6256|6257)/, 'repas'],
  [/^625/, 'deplacements'],
  [/^626/, 'telecom'],
  [/^627/, 'banque'],
  [/^651/, 'abonnements'],
  [/^45/, 'associes'],
  // capital, client remboursé, virement entre ses comptes, caisse
  [/^(1|41|5|7)/, 'hors'],
  [/^471/, 'aclasser'],
];

/** L'électricité et le carburant ont le même compte (6061) : le libellé tranche, puis la catégorie choisie. */
function energieOuCarburant(texte: string, cle: string): FamilleDepense {
  const regle = RULES.find(([re, k]) => (k === 'energie' || k === 'carbu') && re.test(texte));
  const choix = regle ? regle[1] : cle;
  return choix === 'carbu' ? 'carburant' : 'energie';
}

function familleDuCompte(compte: string, texte: string, cle = ''): FamilleDepense | Hors {
  const f = PAR_COMPTE.find(([re]) => re.test(compte))?.[1] ?? 'autres';
  return f === 'energie' ? energieOuCarburant(texte, cle) : f;
}

export interface PartDepense {
  famille: FamilleDepense;
  montant: number;
}
type PartSortie = { famille: FamilleDepense | Hors; montant: number };

/** Répartit une somme selon des poids, au centime : la dernière part prend le reste. */
function partager(total: number, poids: readonly number[]): number[] {
  const somme = poids.reduce((s, p) => s + p, 0);
  let reste = total;
  return poids.map((p, i) => {
    const part = i === poids.length - 1 ? reste : somme ? r2((total * p) / somme) : 0;
    reste = r2(reste - part);
    return part;
  });
}

/** Range les sorties d'argent d'un dossier ; les achats et les virements de paie ne sont cherchés qu'une fois. */
function classeur(d: Dossier): (b: LigneBanque) => PartSortie[] {
  const achats = new Map(d.achats.map((a) => [a.id, a]));
  const paie = new Set(d.paie.flatMap((x) => x.virements ?? []));
  const selon = (a: Achat, total: number): PartSortie[] => {
    const L = ventilationAchat(a);
    const parts = partager(
      total,
      L.map((l) => l.ht),
    );
    const texte = `${a.fournisseur ?? ''} ${a.libelle ?? ''}`;
    return L.map((l, i) => ({
      famille: familleDuCompte(l.compte, texte, a.cat),
      montant: parts[i] ?? 0,
    }));
  };
  return (b) => {
    const montant = r2(-num(b.montant));
    if (montant <= 0) return [];
    const { lien } = b;
    if (paie.has(b.id)) return [{ famille: 'salaires', montant }];
    if (!lien) return [{ famille: 'aclasser', montant }];
    if (lien.type === 'inv') return [{ famille: 'hors', montant }];
    if (lien.type === 'buy') {
      const a = achats.get(lien.id);
      return a ? selon(a, montant) : [{ famille: 'aclasser', montant }];
    }
    if (b.frais) return [{ famille: 'notes', montant }];
    const texte = b.libelle ?? '';
    const V = ventilationBanque(d, b);
    if (V)
      return V.map((l) => ({
        famille: familleDuCompte(l.compte, `${texte} ${l.libelle}`, lien.id),
        montant: r2(l.ht + l.tva),
      }));
    return [{ famille: familleDuCompte(compteDe(lien.id) ?? '471', texte, lien.id), montant }];
  };
}

/** Les familles d'une sortie d'argent ; vide si ce n'est pas une dépense. */
export const familleDepense = (d: Dossier, b: LigneBanque): PartDepense[] =>
  classeur(d)(b).filter((p): p is PartDepense => estFamille(p.famille));

const estFamille = (f: string): f is FamilleDepense => Object.hasOwn(FAMILLES, f);

/** Rouge ou orange : ce sont les deux couleurs qu'une dépense peut échanger. */
export type CouleurAuChoix = Extract<CouleurCashflow, 'fixe' | 'flexible'>;
const auChoix = (c: unknown): c is CouleurAuChoix => c === 'fixe' || c === 'flexible';

function couleurDe(cfg: ConfigSociete, f: FamilleDepense): CouleurCashflow {
  const depart = FAMILLES[f][1];
  const choisie = cfg.couleurs && Object.hasOwn(cfg.couleurs, f) ? cfg.couleurs[f] : undefined;
  return auChoix(depart) && auChoix(choisie) ? choisie : depart;
}

export interface FamilleCashflow {
  cle: FamilleDepense;
  nom: string;
  /** Déjà sorti de la banque. */
  paye: number;
  /** Attendu d'ici la fin du mois. */
  avenir: number;
}

export interface PartCashflow {
  cle: CouleurCashflow;
  nom: string;
  montant: number;
  paye: number;
  avenir: number;
  /** Part du cercle, en % entier : le total fait toujours 100. */
  pct: number;
  /** Du plus lourd au plus léger. */
  familles: FamilleCashflow[];
}

export interface Cashflow {
  /** Mois AAAA-MM, et son nom (« décembre 2026 »). */
  mois: string;
  nom: string;
  /** Le mois en cours porte des estimations ; un mois passé, seulement ce qui s'est passé. */
  enCours: boolean;
  /** En banque aujourd'hui, ou au dernier jour d'un mois passé (inconnu sans solde de départ). */
  solde: number | null;
  /** Le cercle entier : en banque au 1er, plus ce qui est rentré depuis. */
  disponible: number;
  parts: PartCashflow[];
  /** Ce qui manque pour tout payer ; 0 s'il y a un surplus. */
  manque: number;
  /** Viré aux associés dans le mois : hors du cercle. */
  associes: number;
  /** Nombre de mois qui servent à l'estimation (six au plus). */
  surMois: number;
}

/** Mois d'avant utilisés pour estimer. */
const HISTORIQUE = 6;

function mediane(L: readonly number[]): number {
  const T = [...L].sort((a, b) => a - b);
  const m = T.length >> 1;
  return T.length ? r2(T.length % 2 ? T[m]! : (T[m - 1]! + T[m]!) / 2) : 0;
}

const moisDe = (b: LigneBanque): string =>
  /^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(String(b.date)) ? String(b.date).slice(0, 7) : '';

/** Le solde de la banque à une date : le solde connu, corrigé de ce qui a bougé entre les deux. */
function soldeAu(d: Dossier, date: string): number | null {
  const { soldeBanque, soldeDate } = d.cfg;
  if (soldeBanque === '' || soldeBanque == null || !soldeDate) return null;
  const entre = (de: string, a: string): number =>
    d.banque.reduce((s, b) => (b.date && b.date > de && b.date <= a ? s + num(b.montant) : s), 0);
  return r2(
    num(soldeBanque) + (date >= soldeDate ? entre(soldeDate, date) : -entre(date, soldeDate)),
  );
}

/** On ne remonte pas plus loin que trois ans. */
const MOIS_MAXIMUM = 36;

/** Les mois qu'on peut regarder : depuis la première opération de banque, jusqu'au mois en cours. */
export function moisDuCashflow(d: Dossier, aujourdhui: string): string[] {
  const actuel = aujourdhui.slice(0, 7);
  const premier = d.banque.reduce((p, b) => {
    const m = moisDe(b);
    return m && m < p ? m : p;
  }, actuel);
  const L = [actuel];
  while (L.length < MOIS_MAXIMUM && L[0]! > premier) L.unshift(moisPlus(L[0]!, -1));
  return L;
}

/** Les pourcentages entiers les plus proches, dont la somme fait 100. */
function pourcentages(L: readonly number[]): number[] {
  const total = L.reduce((s, x) => s + x, 0);
  if (!(total > 0)) return L.map(() => 0);
  const exacts = L.map((x) => (x * 100) / total);
  const pct = exacts.map(Math.floor);
  const reste = 100 - pct.reduce((s, x) => s + x, 0);
  exacts
    .map((x, i) => [x - Math.floor(x), i] as const)
    .sort((a, b) => b[0] - a[0])
    .slice(0, reste)
    .forEach(([, i]) => pct[i]!++);
  return pct;
}

/**
 * Le cashflow d'un mois.
 *
 * Pour le mois en cours, on ajoute à ce qui est payé ce qui est attendu d'ici la fin du mois :
 * - rouge, dépense par dépense : la médiane des six mois d'avant ; à défaut, une charge payée tous les
 *   trois mois ou une fois par an est retrouvée le mois où elle revient. Les salaires viennent des
 *   bulletins du mois quand ils sont faits, la TVA du trimestre est comptée le mois qui le suit ;
 * - orange, sur le total : la médiane des six mois d'avant ;
 * - noir et gris : rien, ils ne se devinent pas.
 *
 * @param mois AAAA-MM ; le mois en cours si rien n'est dit
 */
export function cashflow(
  d: Dossier,
  aujourdhui: string,
  mois: string = aujourdhui.slice(0, 7),
): Cashflow {
  const enCours = mois === aujourdhui.slice(0, 7);
  const [y = 0, m = 1] = mois.split('-').map(Number);

  const sorties = new Map<string, Map<FamilleDepense | Hors, number>>();
  const ranger = classeur(d);
  for (const b of d.banque) {
    const quand = moisDe(b);
    if (!quand || (enCours && (b.date ?? '') > aujourdhui)) continue;
    const S = sorties.get(quand) ?? new Map<FamilleDepense | Hors, number>();
    for (const p of ranger(b)) S.set(p.famille, r2((S.get(p.famille) ?? 0) + p.montant));
    sorties.set(quand, S);
  }
  const sorti = (quand: string, f: FamilleDepense | Hors): number =>
    sorties.get(quand)?.get(f) ?? 0;
  const duMois = Object.keys(FAMILLES).filter(estFamille);
  const deCouleur = (c: CouleurCashflow): FamilleDepense[] =>
    duMois.filter((f) => couleurDe(d.cfg, f) === c);

  const avant = moisDuCashflow(d, mois + '-01')
    .slice(0, -1)
    .slice(-HISTORIQUE);
  const nets = (quand: string): number[] =>
    d.paie.filter((x) => x.mois === quand).map((x) => payT(x).net);

  /** Ce qu'une charge fixe coûte d'habitude ce mois-ci. */
  const attendu = (f: FamilleDepense): number => {
    const habitude = mediane(avant.map((q) => sorti(q, f)));
    if (f === 'salaires') {
      const N = nets(mois);
      const total = r2(N.reduce((s, n) => s + n, 0));
      const complets = N.length > 0 && N.length >= nets(moisPlus(mois, -1)).length;
      return complets ? total : Math.max(total, habitude);
    }
    if (f === 'impots' && [1, 4, 7, 10].includes(m)) {
      const tva = m === 1 ? tvaQ(d, y - 1, 4).net : tvaQ(d, y, (m - 1) / 3).net;
      return Math.max(tva, habitude, 0);
    }
    if (habitude) return habitude;
    const trimestre = [-3, -6].map((k) => sorti(moisPlus(mois, k), f));
    return trimestre.every((x) => x > 0) ? mediane(trimestre) : sorti(moisPlus(mois, -12), f);
  };

  const depenses = ORDRE.filter((c) => c !== 'surplus').map((cle) => {
    const F = deCouleur(cle);
    const familles = F.map((f): FamilleCashflow => {
      const paye = sorti(mois, f);
      const avenir = enCours && cle === 'fixe' ? Math.max(0, r2(attendu(f) - paye)) : 0;
      return { cle: f, nom: FAMILLES[f][0], paye, avenir };
    })
      .filter((x) => x.paye > 0 || x.avenir > 0)
      .sort((a, b) => b.paye + b.avenir - a.paye - a.avenir);
    const paye = r2(familles.reduce((s, x) => s + x.paye, 0));
    const habitude = (): number =>
      mediane(avant.map((q) => r2(F.reduce((s, f) => s + sorti(q, f), 0))));
    const avenir =
      enCours && cle === 'flexible'
        ? Math.max(0, r2(habitude() - paye))
        : r2(familles.reduce((s, x) => s + x.avenir, 0));
    return { cle, nom: COULEURS_CASHFLOW[cle], montant: r2(paye + avenir), paye, avenir, familles };
  });

  const paye = r2(depenses.reduce((s, p) => s + p.paye, 0));
  const avenir = r2(depenses.reduce((s, p) => s + p.avenir, 0));
  const solde = soldeAu(d, enCours ? aujourdhui : endOfMonth(mois));
  const reste = solde == null ? 0 : r2(solde - avenir);
  const surplus = Math.max(0, reste);
  const parts = [
    ...depenses,
    {
      cle: 'surplus' as const,
      nom: COULEURS_CASHFLOW.surplus,
      montant: surplus,
      paye: surplus,
      avenir: 0,
      familles: [],
    },
  ].filter((p) => p.montant > 0);
  const pct = pourcentages(parts.map((p) => p.montant));
  return {
    mois,
    nom: `${MOIS[m - 1] ?? ''} ${y}`,
    enCours,
    solde,
    disponible: solde == null ? 0 : r2(solde + paye),
    parts: parts.map((p, i) => ({ ...p, pct: pct[i] ?? 0 })),
    manque: Math.max(0, -reste),
    associes: sorti(mois, 'associes'),
    surMois: avant.length,
  };
}

/** Passe une dépense de rouge à orange, ou l'inverse. Remise à sa couleur de départ, elle ne laisse rien. */
export function changerCouleur(
  cfg: ConfigSociete,
  famille: string,
  couleur: CouleurAuChoix,
): ResultatSaisie {
  if (!estFamille(famille) || !auChoix(FAMILLES[famille][1]))
    return { ok: false, message: 'Cette dépense ne change pas de couleur' };
  const { [famille]: _, ...autres } = cfg.couleurs ?? {};
  const couleurs =
    couleur === FAMILLES[famille][1] ? autres : { ...autres, [famille]: couleur as string };
  return {
    ok: true,
    modifications: [regler('societe', { ...cfg, couleurs })],
    message: `${FAMILLES[famille][0]} : maintenant dans « ${COULEURS_CASHFLOW[couleur]} »`,
  };
}

/** Le cashflow montre les salaires, et la TVA se calcule sur les ventes et les achats : il faut voir tout cela. */
export const voitCashflow = (droits: Droits | null): boolean =>
  (['banque', 'bulletins', 'ventes', 'achats'] as const).every((r) => permet(droits, r, 'voir'));
