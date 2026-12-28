/**
 * Reprendre le style d'une facture importée : à partir de ce que le navigateur
 * a vu sur sa première page (textes et leur place, images, couleurs), proposer
 * un modèle à ajuster. Rien n'est enregistré et le fichier n'est pas envoyé.
 * Ajouté par la v2.
 *
 * Toutes les places sont en millimètres, la page étant ramenée à la largeur
 * d'une A4, depuis le coin en haut à gauche.
 */
import {
  type CleMention,
  type ColonneModele,
  LOGO_LARGEUR,
  TEXTE_MENTION_MAX,
  TITRE_COLONNE_MAX,
  contraste,
  rvb,
} from './modele-facture';
import { normTxt } from './texte';
import type { ModeleEnregistre } from './types';

export interface Cadre {
  x: number;
  y: number;
  l: number;
  h: number;
}

/** Un morceau de texte ; `y` est sa ligne de base. */
export interface TexteLu extends Cadre {
  texte: string;
  /** sans-serif, serif ou monospace. */
  police: string;
}

export interface PageFacture {
  textes: readonly TexteLu[];
  images: readonly Cadre[];
  /** Couleurs vives de la page, la plus présente d'abord (`couleursDominantes`). */
  couleurs: readonly string[];
  /** Couleur de la page à cet endroit, #rrvvbb. */
  fond: (x: number, y: number) => string;
}

export interface PropositionModele {
  modele: ModeleEnregistre;
  /** Où semble être le logo, à recadrer si besoin. */
  logo: Cadre | null;
  /** Ce qui a été reconnu, à dire à la personne. */
  trouve: string[];
  /** Les phrases trouvées sur la facture. */
  mentions: CleMention[];
}

const LARGEUR = 210;

// ───────────── Couleurs ─────────────

const enHex = (c: readonly number[]): string =>
  '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** Écart entre la composante la plus forte et la plus faible : 0 pour un gris. */
const vivacite = (r: number, v: number, b: number): number => Math.max(r, v, b) - Math.min(r, v, b);

/**
 * Les couleurs vives d'une image, la plus présente d'abord. Les gris, le noir
 * et le blanc sont laissés de côté, et les nuances voisines sont réunies.
 *
 * @param rvba pixels, quatre valeurs par point
 * @param max nombre de couleurs rendues au plus
 */
export function couleursDominantes(rvba: ArrayLike<number>, max = 5): string[] {
  const cases = new Map<number, [number, number, number, number]>();
  for (let i = 0; i + 3 < rvba.length; i += 4) {
    const [r, v, b, a] = [rvba[i], rvba[i + 1], rvba[i + 2], rvba[i + 3]] as [
      number,
      number,
      number,
      number,
    ];
    if (a < 200 || vivacite(r, v, b) < 28) continue;
    const cle = ((r >> 4) << 8) | ((v >> 4) << 4) | (b >> 4);
    const c = cases.get(cle) ?? [0, 0, 0, 0];
    c[0] += r;
    c[1] += v;
    c[2] += b;
    c[3]++;
    cases.set(cle, c);
  }
  const groupes: { rvb: [number, number, number]; n: number }[] = [];
  for (const [r, v, b, n] of [...cases.values()].sort((a, b) => b[3] - a[3])) {
    const c: [number, number, number] = [r / n, v / n, b / n];
    const proche = groupes.find(
      (g) => g.rvb.reduce((s, x, k) => s + Math.abs(x - (c[k] ?? 0)), 0) < 75,
    );
    if (proche) proche.n += n;
    else groupes.push({ rvb: c, n });
  }
  // une poussière de couleur (bord d'une lettre, défaut d'une photo) ne compte pas
  const seuil = rvba.length / 4 / 5000;
  return groupes
    .filter((g) => g.n >= seuil)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((g) => enHex(g.rvb));
}

/** Un fond qu'on distingue nettement du papier. */
const colore = (hex: string): boolean => {
  const c = rvb(hex);
  return vivacite(...c) >= 20 || contraste(c, [255, 255, 255]) > 1.6;
};

// ───────────── Textes ─────────────

/** Une suite de mots sur une même ligne, sans grand blanc au milieu. */
interface Groupe extends Cadre {
  texte: string;
}

function lignesDe(textes: readonly TexteLu[]): Groupe[][] {
  const lignes: { y: number; mots: TexteLu[] }[] = [];
  for (const t of [...textes].filter((x) => x.texte.trim()).sort((a, b) => a.y - b.y)) {
    const l = lignes.at(-1);
    if (l && Math.abs(t.y - l.y) < 1.2) l.mots.push(t);
    else lignes.push({ y: t.y, mots: [t] });
  }
  return lignes.map(({ y, mots }) => {
    const groupes: Groupe[] = [];
    for (const m of mots.sort((a, b) => a.x - b.x)) {
      const g = groupes.at(-1);
      const blanc = g ? m.x - (g.x + g.l) : 0;
      if (g && blanc < Math.max(1.2, m.h * 0.7)) {
        g.texte += (blanc > 0.3 && !g.texte.endsWith(' ') ? ' ' : '') + m.texte;
        g.l = m.x + m.l - g.x;
        g.h = Math.max(g.h, m.h);
      } else groupes.push({ texte: m.texte, x: m.x, y, l: m.l, h: m.h });
    }
    return groupes.map((g) => ({ ...g, texte: g.texte.replace(/\s+/g, ' ').trim() }));
  });
}

const COLONNES: readonly (readonly [ColonneModele, RegExp])[] = [
  ['desc', /^(designation|description|libelle|article|produit|prestation|detail|intitule)/],
  ['qte', /^(qte|qt\b|quantite|nombre|nb\b)/],
  ['pu', /^(pu\b|p\.? ?u\.?|prix)/],
  ['tva', /^(tva|taux|% ?tva)/],
  ['total', /^(total|montant)/],
];

/** La ligne de titres du tableau : une désignation et au moins une colonne de nombres. */
function titresTableau(
  lignes: readonly Groupe[][],
): { y: number; x: number; titres: Partial<Record<ColonneModele, string>> } | null {
  for (const l of lignes) {
    const titres: Partial<Record<ColonneModele, string>> = {};
    for (const g of l) {
      const c = COLONNES.find(([cle, re]) => !titres[cle] && re.test(normTxt(g.texte)));
      if (c) titres[c[0]] = g.texte;
    }
    if (titres.desc && (titres.qte || titres.pu || titres.total) && Object.keys(titres).length >= 2)
      return { y: l[0]?.y ?? 0, x: Math.min(...l.map((g) => g.x)), titres };
  }
  return null;
}

/** Un mot abrégé : son point ne finit pas la phrase. */
const ABREGE = /^(art|al|cf|env|m|max|min|mme|n|no|p|ref|réf|tel|tél|[a-z])$/i;

/** Coupe un paragraphe en phrases, sans s'arrêter sur « art. » ou « n. ». */
function phrases(t: string): string[] {
  const L: string[] = [];
  let debut = 0;
  for (let i = 0; i < t.length - 1; i++) {
    if (t[i] !== '.' || t[i + 1] !== ' ') continue;
    const mot = /[^\s(]*$/.exec(t.slice(debut, i))?.[0] ?? '';
    if (ABREGE.test(mot)) continue;
    L.push(t.slice(debut, i + 1).trim());
    debut = i + 1;
  }
  L.push(t.slice(debut).trim());
  return L.filter(Boolean);
}

const classer = (phrase: string): CleMention | null => {
  const t = normTxt(phrase);
  if (/escompte/.test(t) && !/penalite|indemnite/.test(t)) return 'escompte';
  if (/penalite|indemnite|recouvrement|retard/.test(t)) return 'penalites';
  if (/\biban\b|\bbic\b|\brib\b/.test(t)) return null;
  if (/merci|remerci|votre confiance/.test(t)) return 'message';
  if (/reglement|paiement|payable|virement|cheque/.test(t) && t.split(' ').length >= 4)
    return 'conditions';
  return null;
};

/** Les phrases utiles sous le tableau, rangées par sujet. */
function phrasesMentions(
  lignes: readonly Groupe[][],
  sous: number,
): Partial<Record<CleMention, string>> {
  const paragraphes: { x: number; y: number; texte: string }[] = [];
  for (const g of lignes.flat()) {
    if (g.y <= sous) continue;
    const p = paragraphes.find((q) => Math.abs(q.x - g.x) < 2 && g.y - q.y > 0 && g.y - q.y < 6);
    if (p) {
      p.texte += ' ' + g.texte;
      p.y = g.y;
    } else paragraphes.push({ x: g.x, y: g.y, texte: g.texte });
  }
  const trouvees: Partial<Record<CleMention, string>> = {};
  for (const phrase of paragraphes.flatMap((p) => phrases(p.texte))) {
    const cle = classer(phrase);
    if (!cle) continue;
    const suite = trouvees[cle] ? trouvees[cle] + ' ' + phrase : phrase;
    if (suite.length <= TEXTE_MENTION_MAX) trouvees[cle] = suite;
  }
  return trouvees;
}

// ───────────── La proposition ─────────────

const milieu = (c: Cadre): number => c.x + c.l / 2;

/** L'image qui a la place et la taille d'un logo : en haut, ni minuscule, ni pleine page. */
function logoDe(images: readonly Cadre[]): Cadre | null {
  const possibles = images.filter(
    (c) => c.y < 110 && c.l >= 8 && c.l <= 130 && c.h >= 4 && c.h <= 75 && c.y > -1,
  );
  const aire = (c: Cadre): number => c.l * c.h;
  return [...possibles].sort((a, b) => aire(b) - aire(a))[0] ?? null;
}

const NOMS_MENTIONS: Readonly<Record<CleMention, string>> = {
  conditions: 'conditions de paiement',
  iban: 'IBAN',
  penalites: 'pénalités de retard',
  escompte: 'escompte',
  message: 'message de fin',
};

export function modeleDepuisPage(page: PageFacture): PropositionModele {
  const lignes = lignesDe(page.textes);
  const groupes = lignes.flat();
  const trouve: string[] = [];
  const modele: ModeleEnregistre = {};

  // ── la couleur et l'en-tête
  const coins = [4, LARGEUR / 2, LARGEUR - 4].map((x) => page.fond(x, 2));
  const bande = coins[0] as string;
  const bandeau = colore(bande) && coins.every((c) => c === bande);
  const tableau = titresTableau(lignes);
  const fondTitres = tableau ? page.fond(tableau.x - 0.8, tableau.y - 1) : '#ffffff';
  const aplat = colore(fondTitres);
  modele.entete = bandeau ? 'bandeau' : 'simple';
  modele.couleur = bandeau ? bande : aplat ? fondTitres : (page.couleurs[0] ?? '#0b0b0b');
  if (bandeau || aplat || page.couleurs.length) trouve.push('la couleur');

  // ── le tableau
  if (tableau) {
    modele.tableau = aplat ? 'plein' : 'lignes';
    modele.titres = Object.fromEntries(
      Object.entries(tableau.titres).map(([cle, t]) => [cle, t.slice(0, TITRE_COLONNE_MAX).trim()]),
    );
    modele.colonneTva = !!tableau.titres.tva;
    trouve.push('les colonnes du tableau');
  }

  // ── la police
  const poids: Record<string, number> = {};
  for (const t of page.textes) poids[t.police] = (poids[t.police] ?? 0) + t.texte.length;
  const police = Object.entries(poids).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (police) {
    modele.police =
      police === 'serif' ? 'classique' : police === 'monospace' ? 'machine' : 'moderne';
    trouve.push('le genre de police');
  }

  // ── la place des blocs
  const titre = groupes
    .filter(
      (g) =>
        g.y < 150 &&
        /^(facture|devis|invoice)( (n|no|numero|n°)\b.*| [a-z]*[-0-9].*)?$/.test(normTxt(g.texte)),
    )
    .sort((a, b) => b.h - a.h)[0];
  if (titre) modele.titrePlace = milieu(titre) > LARGEUR / 2 ? 'droite' : 'gauche';
  const client = groupes.find((g) =>
    /^(facture a\b|facturer a\b|facturation|client|adresse(e)? (de facturation|a\b|du client)|destinataire|a l.attention)/.test(
      normTxt(g.texte),
    ),
  );
  if (client) modele.clientPlace = client.x > 90 ? 'droite' : 'gauche';
  if (titre || client) trouve.push('la place des blocs');

  // ── le logo
  const logo = logoDe(page.images);
  if (logo) {
    const x = milieu(logo);
    modele.logoPlace = x < 80 ? 'gauche' : x > 130 ? 'droite' : 'centre';
    modele.logoLargeur = Math.round(Math.min(LOGO_LARGEUR.max, Math.max(LOGO_LARGEUR.min, logo.l)));
    trouve.push('le logo');
  }

  // ── les phrases
  const textes = phrasesMentions(lignes, tableau?.y ?? 90);
  const mentions = Object.keys(textes) as CleMention[];
  for (const cle of mentions) modele[cle] = { texte: textes[cle] };
  if (mentions.length)
    trouve.push('les phrases : ' + mentions.map((c) => NOMS_MENTIONS[c]).join(', '));
  return { modele, logo, trouve, mentions };
}
