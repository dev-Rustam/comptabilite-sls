/**
 * Lecture des articles d'une facture (nouveau, absent de la v1) : ses lignes,
 * avec leur quantité et leur montant.
 *
 * Une facture électronique les donne telles quelles. Dans le texte d'un PDF ou
 * d'une photo, une ligne n'est retenue que si le calcul tombe juste :
 * quantité × prix = montant. Le total est ensuite comparé à celui de la facture.
 */
import { lireFactureXml } from './facture-lisible';
import { autreMonnaie, type MorceauPdf } from './lecture';
import { num, r2 } from './nombres';
import { normTxt } from './texte';

/** Un article lu sur une facture. */
export interface ArticleLu {
  designation: string;
  reference: string;
  qte: number;
  /** Montant de la ligne, dans la monnaie de la facture. */
  montant: number;
}

/** Les totaux déjà connus de la facture, en euros : ils disent si la lecture est complète. */
export interface RepereMontants {
  ht?: number | null;
  ttc?: number | null;
}

export type MoyenArticles = 'xml' | 'texte' | 'ocr' | 'ia';

/** Ce qui a été lu, à faire vérifier. */
export interface LectureArticles {
  lignes: ArticleLu[];
  moyen: MoyenArticles;
  /** La monnaie de la facture si ce n'est pas l'euro (vide sinon). */
  devise: string;
  /** Vrai si le total des lignes est celui de la facture (hors taxe ou TTC). */
  juste: boolean;
}

/** Lignes gardées au plus. */
export const ARTICLES_MAX = 200;

const somme = (L: readonly ArticleLu[]): number => r2(L.reduce((s, l) => s + l.montant, 0));

/** Écart admis entre le total des lignes et celui de la facture : les arrondis de chaque ligne. */
const tolerance = (n: number): number => 0.02 + 0.005 * n;

const proche = (a: number, b: number | null | undefined, n: number): boolean =>
  b != null && Math.abs(a - Math.abs(b)) <= tolerance(n);

/** Vrai si ces lignes font bien le total de la facture, hors taxe ou TTC. */
export const articlesJustes = (L: readonly ArticleLu[], repere: RepereMontants): boolean => {
  const s = Math.abs(somme(L));
  return (
    L.length > 0 && s > 0 && (proche(s, repere.ht, L.length) || proche(s, repere.ttc, L.length))
  );
};

// ───────────── Les rangées d'une page de PDF ─────────────

/** Un morceau de texte et sa largeur sur la page. */
export interface MorceauLarge extends MorceauPdf {
  width?: number;
}

/** Une rangée de texte, coupée en cases. */
export interface Rangee {
  cases: string[];
  /** Hauteur sur la page, si elle est connue. */
  y?: number;
}

/** Les rangées d'une page de PDF, du haut vers le bas : un grand blanc sépare deux cases. */
export function rangeesDePage(items: readonly MorceauLarge[]): Rangee[] {
  const rangs: { y: number; items: { s: string; x: number; l: number }[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const y = Math.round(it.transform[5] ?? 0);
    let r = rangs.find((x) => Math.abs(x.y - y) <= 3);
    if (!r) {
      r = { y, items: [] };
      rangs.push(r);
    }
    r.items.push({ s: it.str, x: it.transform[4] ?? 0, l: it.width ?? 0 });
  }
  return rangs
    .sort((a, b) => b.y - a.y)
    .map((r) => {
      const cases: string[] = [];
      let fin = -Infinity;
      for (const i of r.items.sort((a, b) => a.x - b.x)) {
        // la largeur moyenne d'une lettre sert de mesure
        const lettre = i.l > 0 ? i.l / i.s.length : 0;
        const blanc = i.x - fin;
        if (!cases.length || !lettre || blanc > lettre * 1.6) cases.push(i.s);
        else cases[cases.length - 1] += (blanc > lettre * 0.25 ? ' ' : '') + i.s;
        fin = i.x + i.l;
      }
      return { cases: cases.map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean), y: r.y };
    });
}

/** Les rangées d'un texte lu sur une photo : une tabulation ou deux espaces séparent deux cases. */
export const rangeesDuTexte = (texte: string): Rangee[] =>
  texte
    .split('\n')
    .map((l) => ({
      cases: l
        .split(/\t|\s{2,}|\s*\|\s*/)
        .map((c) => c.trim())
        .filter(Boolean),
    }))
    .filter((r) => r.cases.length);

// ───────────── Les nombres d'une rangée ─────────────

interface Jeton {
  s: string;
  /** Numéro de la case. */
  c: number;
}

/** Un nombre possible : les jetons qu'il occupe, et ce qu'il peut valoir. */
interface NombreLu {
  de: number;
  a: number;
  valeurs: number[];
  pourcent: boolean;
  decimales: boolean;
}

const MONNAIE = /^(€|eur|euros?|\$|usd|us\$|£|gbp|cny|rmb|chf|ht|ttc)$/i;
const UNITE =
  /^(u|un|unit[ée]s?|pcs?|pces?|pi[èe]ces?|p|ea|each|set|sets|lot|ens|ml|m|m2|m²|m3|kg|g|l|h|hr|hrs|heures?|j|jours?|ff|cts?|carton|cartons|bo[iî]tes?|paires?|x)$/i;

const NOMBRE =
  /^[-−–]?\d{1,3}(?:[ .,'’\u00a0\u202f]\d{3})+(?:[.,]\d{1,6})?$|^[-−–]?\d+(?:[.,]\d{1,6})?$/;

/** Vrai si le document écrit ses centimes avec un point (« 1,250.00 »). */
const aLAnglaise = (R: readonly Rangee[]): boolean => {
  const t = R.map((r) => r.cases.join(' ')).join(' ');
  const n = (re: RegExp): number => (t.match(re) ?? []).length;
  return n(/\d\.\d{2}(?![\d./])/g) > n(/\d,\d{2}(?!\d)/g);
};

/** Ce qu'un texte peut valoir, du plus au moins probable : « 1,250 » est 1,25 ou 1 250. */
function valeursDe(
  texte: string,
  anglais: boolean,
): { valeurs: number[]; decimales: boolean } | null {
  const s = texte
    .replace(/^(?:€|\$|£|US\$|USD|EUR)\s*/i, '')
    .replace(/\s*(?:€|\$|£|USD|EUR|HT)$/i, '')
    .replace(/^x(?=\d)/i, '')
    .replace(/(?<=\d)\s?(?:u|un|pcs?|pces?|ea|x)$/i, '')
    .replace(/[−–]/g, '-')
    .trim();
  if (!NOMBRE.test(s)) return null;
  let valeurs = [num(s.replace(/['’]/g, ''))];
  const milliers = /^-?\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.exec(s);
  if (milliers) {
    const entier = num(s.replace(/[.,]/g, ''));
    valeurs = (milliers[1] === ',') === anglais ? [entier, ...valeurs] : [...valeurs, entier];
  }
  return { valeurs: [...new Set(valeurs)], decimales: /[.,]\d{1,2}$/.test(s) };
}

const jetonsDe = (r: Rangee): Jeton[] =>
  r.cases.flatMap((t, c) => t.split(/\s+/).map((s) => ({ s, c })));

function nombresDe(J: readonly Jeton[], anglais: boolean): NombreLu[] {
  const N: NombreLu[] = [];
  for (let i = 0; i < J.length; i++) {
    let texte = '';
    for (let k = i; k < Math.min(J.length, i + 4) && J[k]!.c === J[i]!.c; k++) {
      const s = J[k]!.s;
      // « 1 250,00 » : après le premier groupe, des groupes de trois chiffres
      if (k > i && !/^\d{3}(?:[.,]\d{1,6})?(?:€|EUR)?$/i.test(s)) break;
      texte += (k > i ? ' ' : '') + s;
      const pourcent = /%$/.test(s) || J[k + 1]?.s === '%';
      const v = valeursDe(texte.replace(/%$/, ''), anglais);
      if (v) N.push({ de: i, a: k + 1, pourcent, ...v });
    }
  }
  return N;
}

interface LigneCalculee {
  q: NombreLu;
  p: NombreLu;
  m: NombreLu;
  r?: NombreLu;
  qte: number;
  montant: number;
}

/** Le prix d'une unité est arrondi au centime : l'écart grandit avec la quantité. */
const tombeJuste = (q: number, p: number, m: number): boolean =>
  Math.abs(q * p - m) <= Math.min(0.011 + 0.005 * Math.abs(q), Math.max(0.011, Math.abs(m) * 0.02));

/**
 * Cherche « quantité × prix = montant » (avec ou sans remise en %) dans une
 * rangée. À égalité, la lecture qui explique le plus de chiffres l'emporte :
 * « 5  1 250,00  6 250,00 » n'est pas « 1 × 250,00 = 250,00 ».
 */
function calculer(
  J: readonly Jeton[],
  N: readonly NombreLu[],
  ordre: 'qte' | 'prix' | null,
): LigneCalculee | null {
  let mieux: { note: number; l: LigneCalculee } | null = null;
  const libres = N.filter((n) => !n.pourcent);
  const remises = N.filter((n) => n.valeurs.some((v) => v > 0 && v < 100));
  /** « Vanne DN 50 » : un nombre entier dans la case d'un nom en fait partie. */
  const dansUnNom = (n: NombreLu): boolean =>
    !n.decimales &&
    J.some((j) => j.c !== J[n.de]!.c) &&
    J.some((j) => j.c === J[n.de]!.c && texteUtile(j.s) && !UNITE.test(j.s) && !MONNAIE.test(j.s));
  const essayer = (x: NombreLu, y: NombreLu, m: NombreLu, r?: NombreLu): void => {
    for (const vx of x.valeurs)
      for (const vy of y.valeurs)
        for (const vm of m.valeurs) {
          if (!vx || !vy || !vm) continue;
          const vr = r?.valeurs.find((v) => tombeJuste(vx, vy * (1 - v / 100), vm));
          if (r ? vr === undefined : !tombeJuste(vx, vy, vm)) continue;
          // la quantité : celle que l'en-tête place là, sinon le nombre entier, sinon le premier
          const xq = ordre
            ? ordre === 'qte'
            : x.decimales !== y.decimales
              ? !x.decimales
              : Number.isInteger(vx) || !Number.isInteger(vy);
          const pris = [x, y, m, ...(r ? [r] : [])];
          const couverts = pris.reduce((s, n) => s + n.a - n.de, 0);
          const dans = (i: number): boolean => pris.some((n) => i >= n.de && i < n.a);
          // un chiffre isolé collé à un nombre retenu en est sans doute le début
          const perdus = J.filter(
            (j, i) =>
              /^\d{1,3}$/.test(j.s) &&
              !dans(i) &&
              pris.some((n) => n.de === i + 1 && J[n.de]!.c === j.c && /^\d{3}\b/.test(J[n.de]!.s)),
          ).length;
          const forces = [vx !== x.valeurs[0], vy !== y.valeurs[0], vm !== m.valeurs[0]];
          const note =
            couverts * 2 -
            perdus * 5 -
            (r ? 3 : 0) -
            pris.filter(dansUnNom).length -
            // un montant laissé de côté : la bonne lecture est sans doute celle qui l'explique
            libres.filter((n) => n.decimales && !pris.includes(n)).length -
            forces.filter(Boolean).length * 0.5 -
            m.a * 0.01;
          if (!mieux || note > mieux.note)
            mieux = {
              note,
              l: {
                q: xq ? x : y,
                p: xq ? y : x,
                m,
                ...(r ? { r } : {}),
                qte: xq ? vx : vy,
                montant: vm,
              },
            };
        }
  };
  for (const m of libres)
    for (const y of libres)
      if (y.a <= m.de)
        for (const x of libres)
          if (x.a <= y.de) {
            essayer(x, y, m);
            for (const r of remises) if (r.de >= y.a && r.a <= m.de) essayer(x, y, m, r);
          }
  return (mieux as { l: LigneCalculee } | null)?.l ?? null;
}

// ───────────── Le tableau des articles ─────────────

const DESIGNATION =
  /\b(designations?|descriptions?|articles?|libelles?|produits?|prestations?|items?|intitule|goods|commodity|references?|details?)\b/;
const QUANTITE = /\b(qtes?|quantites?|qty|quantity|nombre|nb)\b/;
const PRIX = /\b(p\.? ?u|prix|tarif|price|unitaire|unit (price|cost))\b/;
const MONTANT = /\b(montants?|totaux|total|amounts?|ht)\b/;

/** Une rangée qui ferme le tableau : un total, la TVA, un report. */
const FIN =
  /^(sous[- ]?total|total|totaux|montant (total|ht|ttc|net)|net a payer|net ht|base (ht|tva)|bases? |tva\b|t\.v\.a|taux\b|subtotal|grand total|a reporter|report\b|a payer|solde\b|amount due)/;

/** Ce qui n'est jamais un article, même avec un montant. */
const JAMAIS =
  /\b(acompte|deja (verse|regle|paye)|reste a|echeance|iban|bic|siret|siren|capital|telephone|tel|penalite|escompte|reglement|virement|cheque|conditions?|page|tva|ttc)\b/;

const estEntete = (t: string): boolean =>
  (DESIGNATION.test(t) && (QUANTITE.test(t) || PRIX.test(t) || MONTANT.test(t))) ||
  (QUANTITE.test(t) && PRIX.test(t));

const REFERENCE =
  /^(?:r[ée]f(?:[ée]rence)?|code(?: article)?|art(?:icle)?)\.?\s*[:n°#]*\s*([\w./-]*\d[\w./-]*)$/i;
const codeSeul = (s: string): boolean => /^(?=.*\d)[\w./-]{3,24}$/.test(s) && !NOMBRE.test(s);

const texteUtile = (s: string): boolean => (s.match(/[a-zà-ÿ]/gi) ?? []).length >= 2;

/** La désignation et la référence : ce qui reste de la rangée sans ses nombres. */
function nommer(
  r: Rangee,
  J: readonly Jeton[],
  pris: readonly NombreLu[],
  codeDAbord: boolean,
  rang: number,
): { designation: string; reference: string } {
  const debut = Math.min(...pris.map((n) => n.de));
  const reste = J.map((j, i) => ({ ...j, i, pris: pris.some((n) => i >= n.de && i < n.a) }));
  const textes = r.cases
    .map((_, c) => reste.filter((j) => j.c === c && !j.pris))
    .map((L) => {
      // dans une seule case (photo), la désignation est avant les nombres, ou entre la quantité et le prix
      const avant = L.filter((j) => j.i < debut);
      const garde = avant.some((j) => texteUtile(j.s)) ? avant : L;
      while (garde.length > 1 && /^(\d+(?:[.,]\d+)?%?|%)$/.test(garde.at(-1)?.s ?? '')) {
        // « 20 % » de TVA et totaux en trop, à la fin
        if (garde.some((j) => j.i > debut)) garde.pop();
        else break;
      }
      while (garde.length > 1 && (UNITE.test(garde.at(-1)!.s) || MONNAIE.test(garde.at(-1)!.s)))
        garde.pop();
      return garde.map((j) => j.s).join(' ');
    })
    .filter((t) => t && !UNITE.test(t) && !MONNAIE.test(t));
  const utiles = textes.filter((t) => texteUtile(t) || codeSeul(t));
  // un numéro de ligne n'est pas une référence
  if (utiles.length === 1 && r.cases.length === 1) {
    utiles[0] = utiles[0]!.replace(new RegExp(`^${rang}[.)]?\\s+(?=[a-zà-ÿ])`, 'i'), '');
  }
  let reference = '';
  if (utiles.length > 1 && codeSeul(utiles[0]!)) reference = utiles.shift()!;
  else if (codeDAbord && utiles.length) {
    const m = /^(\S+)\s+(.+)$/.exec(utiles[0]!);
    if (m && codeSeul(m[1]!)) {
      reference = m[1]!;
      utiles[0] = m[2]!;
    }
  }
  return {
    designation: utiles.filter(texteUtile).join(' ').slice(0, 160).trim() || reference,
    reference,
  };
}

interface Troncon {
  /** Lignes où le calcul tombe juste. */
  sures: ArticleLu[];
  /** Toutes les lignes, avec celles qui n'ont qu'un montant (« Livraison 15,00 »). */
  toutes: ArticleLu[];
}

/** Les morceaux de tableau d'un document : du titre des colonnes au total. */
function troncons(R: readonly Rangee[]): Troncon[] {
  const T: Troncon[] = [];
  let t: Troncon | null = null;
  let ordre: 'qte' | 'prix' | null = null;
  const anglais = aLAnglaise(R);
  let codeDAbord = false;
  let dansTableau = false;
  let attente = '';
  let dernier: { a: ArticleLu; y?: number; suite: boolean } | null = null;
  const fermer = (): void => {
    if (t?.toutes.length) T.push(t);
    t = null;
    dernier = null;
    attente = '';
  };
  for (const r of R) {
    const texte = normTxt(r.cases.join(' '));
    const J = jetonsDe(r);
    const N = nombresDe(J, anglais);
    if (estEntete(texte) && !N.some((n) => n.decimales)) {
      fermer();
      const q = texte.search(QUANTITE);
      const p = texte.search(PRIX);
      ordre = q < 0 || p < 0 ? null : p < q ? 'prix' : 'qte';
      codeDAbord = /^(ref|code|article)/.test(texte);
      dansTableau = true;
      continue;
    }
    if (FIN.test(texte)) {
      fermer();
      dansTableau = false;
      continue;
    }
    const l = calculer(J, N, ordre);
    t ??= { sures: [], toutes: [] };
    const ajouter = (a: ArticleLu, sure: boolean): void => {
      if (sure) t!.sures.push(a);
      t!.toutes.push(a);
      dernier = { a, y: r.y, suite: false };
      attente = '';
    };
    if (l) {
      const pris = [l.q, l.p, l.m, ...(l.r ? [l.r] : [])];
      const n = nommer(r, J, pris, codeDAbord, t.toutes.length + 1);
      const designation = n.designation || attente;
      // sans aucun nom, c'est un calcul de TVA ou d'échéance, pas un article
      if (designation && !JAMAIS.test(normTxt(designation)))
        ajouter({ designation, reference: n.reference, qte: l.qte, montant: r2(l.montant) }, true);
      continue;
    }
    if (!dansTableau || JAMAIS.test(texte)) continue;
    const m = N.filter((n) => n.decimales && !n.pourcent && n.a >= J.length - 1).sort(
      (a, b) => a.de - b.de,
    )[0];
    if (m) {
      const { designation, reference } = nommer(r, J, [m], codeDAbord, t.toutes.length + 1);
      if (designation)
        ajouter({ designation, reference, qte: 1, montant: r2(m.valeurs[0]) }, false);
      continue;
    }
    const mots = r.cases.join(' ');
    if (!texteUtile(mots)) continue;
    // une seconde ligne de description, juste en dessous de l'article
    const d = dernier as { a: ArticleLu; y?: number; suite: boolean } | null;
    const colle = d && (d.y === undefined || r.y === undefined || d.y - r.y <= 18);
    const ref = REFERENCE.exec(mots);
    if (d && colle && ref) d.a.reference ||= ref[1]!;
    else if (d && colle && !d.suite && mots.length <= 60 && d.a.designation.length < 80) {
      d.a.designation = `${d.a.designation} ${mots}`;
      d.suite = true;
      if (r.y !== undefined) d.y = r.y;
    } else if (mots.length <= 120) attente = mots;
  }
  fermer();
  return T;
}

const ecart = (L: readonly ArticleLu[], repere: RepereMontants): number => {
  const s = Math.abs(somme(L));
  const R = [repere.ht, repere.ttc].filter((v): v is number => v != null);
  return R.length ? Math.min(...R.map((v) => Math.abs(s - Math.abs(v)))) : Infinity;
};

/**
 * Les articles d'un document, d'après ses rangées de texte. Une photo est lue
 * plusieurs fois de suite et un tableau peut courir sur plusieurs pages : parmi
 * les morceaux de tableau, on garde ceux dont le total est celui de la facture.
 *
 * @param uneFois vrai si chaque ligne n'est là qu'une fois (PDF)
 */
export function lireTableau(
  R: readonly Rangee[],
  repere: RepereMontants,
  uneFois: boolean,
): ArticleLu[] {
  const T = troncons(R).slice(0, 12);
  const essais: ArticleLu[][] = [];
  for (let n = T.length; n >= 1; n--)
    for (let i = 0; i + n <= T.length; i++) {
      const L = T.slice(i, i + n);
      essais.push(
        L.flatMap((t) => t.sures),
        L.flatMap((t) => t.toutes),
      );
    }
  const justes = essais.filter((L) => articlesJustes(L, repere));
  if (justes.length) return justes.sort((a, b) => a.length - b.length)[0]!.slice(0, ARTICLES_MAX);
  const sures = T.map((t) => t.sures).filter((L) => L.length);
  const L = uneFois
    ? sures.flat()
    : (sures.sort((a, b) => ecart(a, repere) - ecart(b, repere) || b.length - a.length)[0] ?? []);
  return L.slice(0, ARTICLES_MAX);
}

/** La monnaie écrite sur le document, si ce n'est pas l'euro. */
export function deviseDuTexte(texte: string): string {
  if (/€|\beur(os?)?\b/i.test(texte)) return '';
  const m = /\b(USD|CNY|RMB|GBP|CHF)\b|US\$|\$|£/i.exec(texte);
  if (!m) return '';
  const s = m[0].toUpperCase();
  return s === '$' || s === 'US$' ? 'USD' : s === '£' ? 'GBP' : s === 'RMB' ? 'CNY' : s;
}

// ───────────── Facture électronique et IA ─────────────

/** Les articles d'une facture électronique (`null` si le fichier n'en est pas une). */
export function articlesDuXml(xml: string): { lignes: ArticleLu[]; devise: string } | null {
  const F = lireFactureXml(xml);
  if (!F) return null;
  return {
    devise: autreMonnaie(F.devise),
    lignes: F.lignes
      .map((l): ArticleLu => {
        const qte = l.quantite || 1;
        const reference = l.details.find((x) => x.startsWith('Réf. '))?.slice(5) ?? '';
        return {
          designation: (l.designation || reference).slice(0, 160),
          reference: reference.slice(0, 40),
          qte,
          montant: r2(l.montant ?? qte * (l.prix ?? 0)),
        };
      })
      .filter((l) => l.designation && l.montant)
      .slice(0, ARTICLES_MAX),
  };
}

/** Ce qu'on demande à l'IA quand la lecture par règles ne tombe pas juste. */
export const CONSIGNE_ARTICLES = `Tu lis les lignes d'articles d'une facture.
Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"devise":"code de la monnaie, EUR par défaut","lignes":[{"designation":"nom de l'article tel qu'il est écrit","reference":"référence de l'article ou ''","quantite":nombre,"montant_ht":montant hors taxe de la ligne, remise déduite}]}
Une ligne par article, dans l'ordre de la facture, sans les sous-totaux, les totaux, la TVA ni les acomptes. Nombres avec un point décimal. Si un montant hors taxe n'est pas écrit, donne le montant écrit. N'invente aucune ligne : si tu n'en vois pas, rends une liste vide.`;

/** Les articles de la réponse de l'IA ; ce qui n'a pas la bonne forme est laissé de côté. */
export function articlesDeIa(o: Record<string, unknown>): { lignes: ArticleLu[]; devise: string } {
  const texte = (v: unknown, max: number): string =>
    typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const L = Array.isArray(o.lignes) ? (o.lignes as unknown[]) : [];
  return {
    devise: autreMonnaie(texte(o.devise, 10)),
    lignes: L.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => ({
        designation: texte(x.designation, 160),
        reference: texte(x.reference, 40),
        qte: num(x.quantite) || 1,
        montant: r2(num(x.montant_ht)),
      }))
      .filter((l) => l.designation && l.montant)
      .slice(0, ARTICLES_MAX),
  };
}

// ───────────── De bout en bout ─────────────

/** Ce que l'application fournit pour lire un fichier. */
export interface OutilsArticles {
  /** Le fichier lu comme du texte (facture XML). */
  texteFichier(): Promise<string>;
  /** La facture XML cachée dans le PDF, ou `null`. */
  xmlDuPdf(): Promise<string | null>;
  /** Les rangées de texte des pages du PDF (vide pour un scan). */
  rangeesPdf(): Promise<Rangee[]>;
  /** Le texte lu sur la photo ou le scan. */
  ocr(): Promise<string>;
  /** La réponse de l'IA à `CONSIGNE_ARTICLES`, seulement si elle est réglée. */
  ia?: () => Promise<Record<string, unknown>>;
}

/**
 * Lit les articles d'un fichier : facture électronique, sinon texte du PDF,
 * sinon photo. L'IA n'est appelée, si elle est réglée, que quand le total des
 * lignes lues n'est pas celui de la facture.
 */
export async function lireArticles(
  nom: string,
  repere: RepereMontants,
  outils: OutilsArticles,
): Promise<LectureArticles> {
  const rendre = (
    { lignes, devise }: { lignes: ArticleLu[]; devise: string },
    moyen: MoyenArticles,
  ): LectureArticles => ({ lignes, moyen, devise, juste: articlesJustes(lignes, repere) });

  if (/\.xml$/i.test(nom)) {
    return rendre(articlesDuXml(await outils.texteFichier()) ?? { lignes: [], devise: '' }, 'xml');
  }
  const pdf = /\.pdf$/i.test(nom);
  let R: Rangee[] = [];
  if (pdf) {
    const xml = await outils.xmlDuPdf().catch(() => null);
    const lu = xml ? articlesDuXml(xml) : null;
    if (lu?.lignes.length) return rendre(lu, 'xml');
    R = await outils.rangeesPdf().catch(() => []);
  }
  let moyen: MoyenArticles = 'texte';
  if (!R.length) {
    moyen = 'ocr';
    R = rangeesDuTexte(await outils.ocr().catch(() => ''));
  }
  const regles = rendre(
    {
      lignes: lireTableau(R, repere, moyen === 'texte'),
      devise: deviseDuTexte(R.map((r) => r.cases.join(' ')).join('\n')),
    },
    moyen,
  );
  if (regles.juste || !outils.ia) return regles;
  const ia = await outils
    .ia()
    .then((o) => rendre(articlesDeIa(o), 'ia'))
    .catch(() => null);
  if (!ia?.lignes.length) return regles;
  return ia.juste ||
    !regles.lignes.length ||
    ecart(ia.lignes, repere) <= ecart(regles.lignes, repere)
    ? ia
    : regles;
}

/**
 * Les lignes en euros hors taxe. Des prix TTC sont ramenés hors taxe, et des
 * montants dans une autre monnaie sont répartis sur le montant en euros déjà
 * enregistré : aucun taux de change n'est deviné.
 */
export function articlesEnEurosHt(
  L: LectureArticles,
  repere: RepereMontants,
): { lignes: ArticleLu[]; note: string } {
  const total = somme(L.lignes);
  const ht = r2(repere.ht);
  if (!L.lignes.length || !total) return { lignes: L.lignes, note: '' };
  let facteur = 1;
  let note = '';
  if (L.devise && ht) {
    facteur = ht / total;
    note = `Facture en ${L.devise} : les montants sont répartis sur ton total en euros.`;
  } else if (
    !proche(Math.abs(total), ht, L.lignes.length) &&
    proche(Math.abs(total), repere.ttc, L.lignes.length)
  ) {
    facteur = ht / total;
    note = 'Les prix de la facture sont TTC : ils sont ramenés hors taxe.';
  } else if (ht < 0 && total > 0) {
    // un avoir rend la marchandise : quantités et montants en moins
    return { lignes: L.lignes.map((l) => ({ ...l, qte: -l.qte, montant: -l.montant })), note };
  }
  if (facteur === 1) return { lignes: L.lignes, note };
  const lignes = L.lignes.map((l) => ({ ...l, montant: r2(l.montant * facteur) }));
  // les arrondis vont sur la plus grosse ligne, pour retomber sur le total
  const grosse = lignes.reduce((a, b) => (Math.abs(b.montant) > Math.abs(a.montant) ? b : a));
  grosse.montant = r2(grosse.montant + ht - somme(lignes));
  return { lignes, note };
}
