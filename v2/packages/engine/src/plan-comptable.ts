/**
 * Plan comptable : catégories usuelles, comptes du plan 2026, propositions de
 * classement des lignes bancaires (règles sur le libellé et apprentissage).
 *
 * Tout vient de la v1 (`01-base`, `02-plan-comptable`, `04-comptabilite`).
 */
import { num } from './nombres';
import { PCG26 } from './pcg26';
import { cmp, normTxt } from './texte';
import { buyT, invT } from './totaux';
import type { Dossier, Lien, LigneBanque, RegleBanque } from './types';

/** Une catégorie : son libellé et son numéro de compte. */
export type Categorie = readonly [libelle: string, compte: string];

/** Libellés des types d'achat. */
export const TYPES: Readonly<Record<string, string>> = {
  import: 'Import Chine',
  france: 'Achat France / UE',
  frais: 'Frais (transitaire, transport…)',
};

const RACCOURCIS: Record<string, Categorie> = {
  ventes: ['Vente de marchandises (encaissement)', '707'],
  fourn: ['Petit matériel et fournitures', '6063'],
  marchandises: ['Achat de marchandises', '607'],
  carbu: ['Carburant', '6061'],
  peage: ['Péages et parking', '6251'],
  deplac: ['Voyages et déplacements', '6251'],
  repas: ['Repas et restaurants', '6256'],
  vehic: ['Entretien du véhicule', '61551'],
  assur: ['Assurances', '616'],
  loyer: ['Loyer', '6132'],
  energie: ['Électricité et énergie', '6061'],
  telecom: ['Téléphone et internet', '626'],
  abo: ['Logiciels et abonnements', '651'],
  frais: ['Frais bancaires', '627'],
  salaire: ['Salaires (TESE)', '421'],
  social: ['URSSAF et cotisations', '431'],
  impots: ['Impôts et TVA', '445'],
  perso: ["Apport ou retrait d'associé", '455'],
  interne: ['Virement entre tes comptes', '580'],
  autre: ['Autre (à voir avec le comptable)', '471'],
};

/** Les raccourcis usuels, proposés en premier. */
export const SHORT: readonly string[] = Object.keys(RACCOURCIS);

/**
 * Toutes les catégories : les raccourcis, puis chaque compte du plan 2026
 * (trois chiffres ou plus), sauf les comptes de capitaux, d'amortissements et
 * de dépréciations, qui ne servent pas à classer un paiement.
 */
export const CATS: Readonly<Record<string, Categorie>> = (() => {
  const cats: Record<string, Categorie> = { ...RACCOURCIS };
  for (const [c, l] of PCG26) {
    if (c.length >= 3 && !cats[c] && !/^(10|11|12|13|14|15|28|29|39|49|59)/.test(c)) {
      cats[c] = [l, c];
    }
  }
  return cats;
})();

/** Le compte d'une catégorie, ou rien si elle n'existe pas. */
export const compteDe = (cle: string | undefined): string | undefined =>
  cle === undefined ? undefined : CATS[cle]?.[1];

/** Le raccourci qui porte ce numéro de compte, sinon le numéro lui-même. */
export const canonAcc = (code: string): string => SHORT.find((k) => CATS[k]?.[1] === code) || code;

/** Texte montré dans la liste de choix : « Carburant (6061) » ou « 6226 · Honoraires ». */
export function pickLab(k: string): string {
  const c = CATS[k];
  if (!c) return k;
  return SHORT.includes(k) ? c[0] + ' (' + c[1] + ')' : c[1] + ' · ' + c[0];
}

/**
 * Ce que l'utilisateur a tapé ou choisi → « other|clé », ou vide si on ne
 * reconnaît rien.
 */
export function pickVal(valeur: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  const v = String(valeur || '').trim();
  if (!v) return '';
  if (/^(inv|buy|other)\|/.test(v)) return v;
  // « Voyages et déplacements (6251) » n'est pas « Péages et parking (6251) » : la v1 les confondait
  const choisi = SHORT.find((x) => pickLab(x) === v);
  if (choisi) return 'other|' + choisi;
  const m = v.match(/\((\d{3,6})\)\s*$/) || v.match(/^(\d{3,6})\b/);
  if (m?.[1] && CATS[canonAcc(m[1])]) return 'other|' + canonAcc(m[1]);
  const k = SHORT.find((x) => normTxt(CATS[x]?.[0]) === normTxt(v));
  return k ? 'other|' + k : '';
}

/** Le raccourci choisi en toutes lettres dans la liste (« Carburant (6061) »), sinon vide. */
export const raccourciChoisi = (saisie: string): string =>
  SHORT.find((k) => pickLab(k) === saisie.trim()) ?? '';

/** Les comptes à proposer dans la recherche : raccourcis d'abord, puis le plan trié. */
export function listeComptes(): string[] {
  return [
    ...SHORT.map(pickLab),
    ...Object.keys(CATS)
      .filter((k) => !SHORT.includes(k))
      .sort()
      .map(pickLab),
  ];
}

/** Une règle : si le libellé bancaire correspond, on propose cette catégorie. */
export type Regle = readonly [RegExp, string | ((montant: number) => string)];

/** Règles sur le libellé bancaire, les plus précises en premier. */
export const RULES: readonly Regle[] = [
  [/honoraires|expert[- ]?compta|cabinet compta|avocat|notaire|commissaire aux comptes/i, '6226'],
  [/infogreffe|greffe|\binpi\b|legalstart|annonce l[ée]gale|journal d'annonces/i, '6227'],
  [
    /transitaire|d[ée]douan|kuehne|\bdsv\b|bollor[ée]|geodis|schenker|cma cgm|maersk|msc\b|fret/i,
    '6241',
  ],
  [/google ads|adwords|facebook ads|meta ads|linkedin ads|pages jaunes|solocal/i, '6231'],
  [/int[ée]r[eê]ts? (?:d[ée]biteurs|emprunt|pr[eê]t)|agios/i, '6616'],
  [/[ée]ch[ée]ance pr[eê]t|remboursement pr[eê]t|\bpr[eê]t\b.*[ée]ch/i, '164'],
  [/\bcfe\b|cotisation fonci[eè]re/i, '63511'],
  [/adecco|manpower|randstad|synergie|crit interim|int[ée]rim/i, '6211'],
  [/leasing|lld|location longue|loa\b|grenke|leasecom/i, '6135'],
  [/m[ée]decine du travail|sant[ée] au travail|\bsist\b|\bpst\b/i, '6475'],
  [/formation|opco|cpf/i, '6333'],
  [/mutuelle/i, '437'],
  [/\bqonto\b/i, (m) => (Math.abs(m) >= 10 ? 'abo' : 'frais')],
  [/frais|commission|cotisation carte|agios/i, 'frais'],
  [/urssaf|retraite|pr[ée]voyance|malakoff|humanis/i, 'social'],
  [/dgfip|imp[oô]t|\bsie\b|tr[ée]sor public/i, 'impots'],
  [
    /leroy|merlin|castorama|tecnomat|brico|amazon|\bppg\b|d[ée]co|\bbut\b|encre|manomano|ikea|joybuy|darty|boulanger|cdiscount|aliexpress|point\.p|cedeo|wurth|würth|rexel/i,
    'fourn',
  ],
  [/norauto|feu vert|midas|speedy|garage|auto(?:s)?\b|maximinauto|pneu/i, 'vehic'],
  [/^total\b|totalenergies stat|esso|shell|\bbp\b|avia|s\/s|station|carbur|dyneff/i, 'carbu'],
  [/sanef|ulys|vinci autoroute|aprr|asf\b|cofiroute|parking|indigo|saemes|p[ée]age/i, 'peage'],
  [
    /etihad|air ?france|emirates|lufthansa|trip\.?com|booking|airbnb|h[oô]tel|didi|uber|ubr\*|taxi|g7|sncf|ouigo|a[ée]roport|beijing rail|rail tr|bike|whsmith/i,
    'deplac',
  ],
  [
    /restaurant|resto|kfc|mcdonal|burger|pizza|sushi|starbucks|traiteur|brasserie|caf[ée]\b/i,
    'repas',
  ],
  [/maaf|axa|allianz|\bmma\b|macif|matmut|generali|hiscox|assur/i, 'assur'],
  [/\bsci\b|loyer|foncia|nexity/i, 'loyer'],
  [/\bedf\b|engie|eni\b|ekwateur|veolia|suez|eau de/i, 'energie'],
  [/orange|\bsfr\b|bouygues|free ?mobile|free telecom|sosh|red by/i, 'telecom'],
  [
    /adobe|illustrator|google|microsoft|apple\.com|ovh|canva|notion|dropbox|openai|anthropic|claude/i,
    'abo',
  ],
  [/weixin|alipay|wechat|\bant\*/i, 'deplac'],
  [/la poste|laposte|colissimo|chronopost|dhl|ups\b|fedex/i, 'telecom'],
];

/** Un fournisseur d'électricité, de gaz ou d'eau ; TotalEnergies vend surtout du carburant. */
const ENERGIE =
  /[ée]lectri|gaz\b|(?<!total)[ée]nergi|enercoop|vattenfall|\bilek\b|octopus|\beaux?\b|\bsaur\b/i;

/**
 * L'électricité et le carburant ont le même compte (6061) : le libellé tranche, puis la catégorie
 * choisie (v2).
 */
export function estCarburant(texte: string, cle: string): boolean {
  const regle = RULES.find(([re, k]) => (k === 'energie' || k === 'carbu') && re.test(texte));
  return regle ? regle[1] === 'carbu' : cle === 'carbu' && !ENERGIE.test(texte);
}

/** Les trois premiers mots d'un libellé, sans chiffres : sert à reconnaître un même tiers. */
export const keyOf = (s: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  String(s || '')
    .toLowerCase()
    .replace(/\d+/g, ' ')
    .replace(/[^a-z\u00e0-\u00ff]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 1)
    .slice(0, 3)
    .join(' ');

/** Ce que les classements déjà faits ont appris : mots du libellé → catégorie. */
export function learned(d: Dossier): Record<string, string> {
  const m: Record<string, string> = {};
  d.banque
    // une opération répartie sur plusieurs comptes n'apprend rien : aucun n'est « le » bon
    .filter((b) => b.lien && b.lien.type === 'other' && (b.ventilation?.length ?? 0) < 2)
    .sort((a, b) => cmp(String(a.date), String(b.date)))
    .forEach((b) => {
      const k = keyOf(b.libelle);
      if (k && b.lien) m[k] = b.lien.id;
    });
  return m;
}

/** Une facture ou un achat du même montant qu'une ligne bancaire. */
export interface Candidat {
  type: 'inv' | 'buy';
  id: string;
  lab: string;
}

/** Factures (encaissement) ou achats (dépense) non reliés qui ont le montant de la ligne. */
export function candidates(d: Dossier, b: LigneBanque): Candidat[] {
  const amt = Math.abs(num(b.montant));
  const ok = (x: number): boolean => Math.abs(x - amt) < 0.011;
  const used = new Set(d.banque.flatMap((x) => (x.lien ? [x.lien.id] : [])));
  if (num(b.montant) > 0) {
    return d.factures
      .filter((f) => !used.has(f.id) && ok(invT(f).ttc))
      .map((f) => ({ type: 'inv', id: f.id, lab: 'Facture ' + f.numero + ' · ' + f.client }));
  }
  return d.achats
    .filter((a) => !used.has(a.id) && (ok(buyT(a).paye) || ok(buyT(a).ht) || ok(buyT(a).droits)))
    .map((a) => ({
      type: 'buy',
      id: a.id,
      lab: (TYPES[a.type ?? ''] || '') + ' · ' + a.fournisseur,
    }));
}

/** Une proposition de classement, avec sa raison. */
export interface Suggestion {
  /** « inv|id », « buy|id » ou « other|clé ». */
  v: string;
  why: string;
}

/**
 * Proposition pour une ligne bancaire : la facture ou l'achat du même montant
 * s'il n'y en a qu'un, sinon une règle écrite dans Banque, sinon ce qui a été fait la dernière fois pour ce tiers,
 * sinon une règle sur le libellé, sinon « vente » pour un encaissement.
 */
export function suggest(
  b: LigneBanque,
  c: readonly Candidat[],
  appris: Readonly<Record<string, string>>,
  regles: readonly RegleBanque[] = [],
): Suggestion | null {
  const seul = c.length === 1 ? c[0] : undefined;
  if (seul) return { v: seul.type + '|' + seul.id, why: 'même montant' };
  const mots = ' ' + normTxt(b.libelle) + ' ';
  for (const r of regles) {
    const mot = normTxt(r.mot);
    const cle = canonAcc(r.compte);
    if (mot && mots.includes(mot) && CATS[cle]) return { v: 'other|' + cle, why: 'ta règle' };
  }
  const k = keyOf(b.libelle);
  const dernier = k ? appris[k] : undefined;
  if (dernier && CATS[dernier]) return { v: 'other|' + dernier, why: 'comme la dernière fois' };
  for (const [re, cat] of RULES) {
    if (re.test(b.libelle || '')) {
      const v = typeof cat === 'function' ? cat(num(b.montant)) : cat;
      return { v: 'other|' + v, why: 'deviné' };
    }
  }
  if (num(b.montant) > 0) return { v: 'other|ventes', why: 'encaissement' };
  return null;
}

/** Texte du classement d'une ligne bancaire. */
export function lienLab(d: Dossier, l: Lien | null | undefined): string {
  if (!l) return '';
  if (l.type === 'inv') {
    const F = (l.ids && l.ids.length ? l.ids : [l.id]).flatMap((id) => {
      const f = d.factures.find((x) => x.id === id);
      return f ? [f] : [];
    });
    return F.length
      ? (F.length > 1 ? 'Factures ' : 'Facture ') + F.map((f) => f.numero).join(', ')
      : 'Facture supprimée';
  }
  if (l.type === 'buy') {
    const a = d.achats.find((x) => x.id === l.id);
    return a ? 'Achat · ' + a.fournisseur : 'Achat supprimé';
  }
  const c = CATS[l.id];
  return c ? (SHORT.includes(l.id) ? c[0] : c[1] + ' · ' + c[0]) : l.lab || 'Autre';
}

/** Le classement d'une ligne bancaire, ventilée ou non (vide si elle est à classer). */
export function classementBanque(d: Dossier, b: LigneBanque): string {
  const n = b.lien?.type === 'other' ? (b.ventilation?.length ?? 0) : 0;
  // le remboursement d'une note de frais dit qui a été remboursé (v2)
  if (b.frais && b.lien?.type === 'other' && n < 2) return `Note de frais · ${b.frais.nom}`;
  return n > 1 ? `Ventilé sur ${n} comptes` : lienLab(d, b.lien);
}

/** À joindre à un nouveau classement : l'ancienne ventilation de la ligne ne vaut plus. */
export const sansVentilation = (b: LigneBanque | undefined): { ventilation?: null } =>
  b?.ventilation?.length ? { ventilation: null } : {};

/** Libellés des comptes : ceux de la v1 d'abord, puis le plan comptable 2026. */
const PCG: Readonly<Record<string, string>> = (() => {
  const pcg: Record<string, string> = {
    '401': 'Fournisseurs',
    '411': 'Clients',
    '421': 'Personnel, rémunérations dues',
    '431': 'Sécurité sociale (URSSAF)',
    '4421': 'Prélèvement à la source',
    '445': 'État, impôts et taxes',
    '4452': 'TVA due autoliquidée',
    '44566': 'TVA déductible',
    '44571': 'TVA collectée',
    '455': 'Associés, comptes courants',
    '471': "Compte d'attente",
    '512': 'Banque',
    // trois chiffres au moins : le FEC le demande pour chaque compte (article A47 A-1 du LPF) (v2)
    '530': 'Caisse',
    '580': 'Virements internes',
    '6061': 'Fournitures non stockables (énergie, carburant)',
    '6063': 'Petit équipement et fournitures',
    '607': 'Achats de marchandises',
    '6132': 'Locations immobilières',
    '616': 'Assurances',
    '61551': 'Entretien du matériel de transport',
    '6241': 'Transports sur achats',
    '6251': 'Voyages et déplacements',
    '6256': 'Missions et repas',
    '626': 'Frais postaux et télécommunications',
    '627': 'Services bancaires',
    '641': 'Rémunérations du personnel',
    '645': 'Charges de sécurité sociale',
    '651': 'Redevances logiciels et abonnements',
    '707': 'Ventes de marchandises',
  };
  for (const [c, l] of PCG26) if (!pcg[c]) pcg[c] = l;
  return pcg;
})();

/** Intitulé d'un compte (vide s'il est inconnu). */
export const accLab = (c: string): string => PCG[c] || '';

/** Noms des journaux. */
export const JLIB: Readonly<Record<string, string>> = {
  VT: 'Ventes',
  HA: 'Achats',
  BQ: 'Banque',
  CA: 'Caisse',
  OD: 'Opérations diverses',
};
