import { Prisma } from '@prisma/client';

/**
 * Rangement d'une fiche de la v1 (un objet JSON libre) dans une ligne de table
 * typée, et retour.
 *
 * Principe : chaque champ connu va dans sa colonne quand sa valeur a le bon
 * type (un montant dans une colonne décimale exacte, un texte dans une colonne
 * de texte…). Tout ce qui ne rentre pas tel quel (champ inconnu, texte dans un
 * champ de montant, `null` écrit en toutes lettres, liste vide…) est gardé à
 * part dans la colonne `extra`, en texte JSON. À la relecture, la fiche est reconstruite à
 * partir des colonnes puis complétée par `extra` : elle est donc toujours
 * exactement celle qui a été écrite. Rien n'est perdu, rien n'est inventé.
 */

export type Json = null | boolean | number | string | Json[] | { [cle: string]: Json };
export type Fiche = { [cle: string]: Json };
/** Une ligne de table, avec ses lignes filles sous le nom de leur relation. */
export type Ligne = Record<string, unknown>;

type Genre = 'texte' | 'decimal' | 'entier' | 'booleen' | 'textes' | 'decimaux';

interface Simple {
  sorte: 'simple';
  genre: Genre;
  /** Nom de la colonne ; par défaut, le nom du champ. */
  col?: string;
}
/** Deux nombres dans une liste (`[salarié, employeur]`) rangés dans deux colonnes. */
interface Paire {
  sorte: 'paire';
  cols: readonly [string, string];
}
/** Un petit objet (`justif`, `lien`, `totaux`…) rangé à plat dans les colonnes de la ligne. */
interface Objet {
  sorte: 'objet';
  champs: Readonly<Record<string, Simple & { col: string }>>;
}
/** Une liste d'objets rangée dans une table fille, une ligne par élément. */
interface Liste {
  sorte: 'liste';
  relation: string;
  forme: Forme;
}
/** Un objet rangé dans une table fille d'une seule ligne. */
interface Unique {
  sorte: 'unique';
  relation: string;
  forme: Forme;
}
export type Champ = Simple | Paire | Objet | Liste | Unique;

/** La forme d'une fiche : ses champs connus. Sa table a toujours une colonne `extra`. */
export interface Forme {
  champs: Readonly<Record<string, Champ>>;
}

// ── écriture des formes ──

export const texte = (col?: string): Simple => ({
  sorte: 'simple',
  genre: 'texte',
  ...(col ? { col } : {}),
});
export const decimal = (col?: string): Simple => ({
  sorte: 'simple',
  genre: 'decimal',
  ...(col ? { col } : {}),
});
export const entier = (col?: string): Simple => ({
  sorte: 'simple',
  genre: 'entier',
  ...(col ? { col } : {}),
});
export const booleen = (col?: string): Simple => ({
  sorte: 'simple',
  genre: 'booleen',
  ...(col ? { col } : {}),
});
export const textes = (col?: string): Simple => ({
  sorte: 'simple',
  genre: 'textes',
  ...(col ? { col } : {}),
});
export const decimaux = (col?: string): Simple => ({
  sorte: 'simple',
  genre: 'decimaux',
  ...(col ? { col } : {}),
});
export const paire = (a: string, b: string): Paire => ({ sorte: 'paire', cols: [a, b] });
export const objet = (champs: Record<string, Simple & { col: string }>): Objet => ({
  sorte: 'objet',
  champs,
});
export const liste = (relation: string, champs: Record<string, Champ>): Liste => ({
  sorte: 'liste',
  relation,
  forme: { champs },
});
export const unique = (relation: string, champs: Record<string, Champ>): Unique => ({
  sorte: 'unique',
  relation,
  forme: { champs },
});
/** Un champ d'objet à plat : sa colonne doit être nommée. */
export const dans = <T extends Simple>(champ: T, col: string): T & { col: string } => ({
  ...champ,
  col,
});

// ── valeurs ──

const estObjet = (v: unknown): v is Fiche =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Les colonnes décimales sont des DECIMAL(65,30) : 35 chiffres avant la virgule, 30 après. */
const PLAFOND = new Prisma.Decimal('1e35');

/** Un nombre rangé tel quel dans une colonne décimale, ou `null` s'il n'y tient pas exactement. */
function versDecimalExact(v: unknown): Prisma.Decimal | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const d = new Prisma.Decimal(String(v));
  return d.decimalPlaces() <= 30 && d.abs().lt(PLAFOND) ? d : null;
}

function versColonne(genre: Genre, v: unknown): unknown {
  switch (genre) {
    case 'texte':
      return typeof v === 'string' ? v : null;
    case 'decimal':
      return versDecimalExact(v);
    case 'entier':
      return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 2147483647 ? v : null;
    case 'booleen':
      return typeof v === 'boolean' ? v : null;
    case 'textes':
      return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : [];
    case 'decimaux': {
      if (!Array.isArray(v)) return [];
      const liste = v.map(versDecimalExact);
      return liste.every((x) => x !== null) ? liste : [];
    }
  }
}

const nombre = (v: unknown): number => (Prisma.Decimal.isDecimal(v) ? v.toNumber() : Number(v));

/** La valeur d'une colonne remise dans la fiche, ou `undefined` si la colonne est vide. */
function depuisColonne(genre: Genre, v: unknown): Json | undefined {
  if (v === null || v === undefined) return undefined;
  switch (genre) {
    case 'texte':
      return v as string;
    case 'decimal':
      return nombre(v);
    case 'entier':
      return v as number;
    case 'booleen':
      return v as boolean;
    case 'textes':
      return (v as string[]).length ? [...(v as string[])] : undefined;
    case 'decimaux':
      return (v as unknown[]).length ? (v as unknown[]).map(nombre) : undefined;
  }
}

/** Égalité de deux valeurs JSON (l'ordre des clés d'un objet ne compte pas). */
export function egal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => egal(x, b[i]));
  }
  if (estObjet(a) && estObjet(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && egal(a[k], b[k]));
  }
  return false;
}

// ── fiche → ligne ──

/**
 * Range une fiche dans une ligne : une valeur par colonne connue (`null` quand
 * le champ est absent ou d'un autre type), les lignes filles sous le nom de
 * leur relation, et le reste dans `extra`.
 *
 * @param racine la ligne de la fiche principale, qui porte toutes les relations
 */
export function decomposer(forme: Forme, fiche: Fiche, racine?: Ligne): Ligne {
  const ligne: Ligne = {};
  const haut = racine ?? ligne;
  for (const [cle, champ] of Object.entries(forme.champs)) {
    const v = fiche[cle];
    switch (champ.sorte) {
      case 'simple':
        ligne[champ.col ?? cle] = versColonne(champ.genre, v);
        break;
      case 'paire': {
        const [a, b] =
          Array.isArray(v) && v.length === 2
            ? [versDecimalExact(v[0]), versDecimalExact(v[1])]
            : [null, null];
        const entiere = a !== null && b !== null;
        ligne[champ.cols[0]] = entiere ? a : null;
        ligne[champ.cols[1]] = entiere ? b : null;
        break;
      }
      case 'objet':
        for (const [sous, c] of Object.entries(champ.champs)) {
          ligne[c.col] = versColonne(c.genre, estObjet(v) ? v[sous] : undefined);
        }
        break;
      case 'liste':
        haut[champ.relation] =
          Array.isArray(v) && v.every(estObjet)
            ? v.map((element, rang) => ({ ...decomposer(champ.forme, element, haut), rang }))
            : [];
        break;
      case 'unique':
        haut[champ.relation] = estObjet(v) ? decomposer(champ.forme, v, haut) : null;
        break;
    }
  }
  const reconstruite = recomposer(forme, { ...ligne, extra: null }, haut);
  const reste: Fiche = {};
  let vide = true;
  for (const cle of Object.keys(fiche)) {
    if (!egal(fiche[cle], reconstruite[cle])) {
      reste[cle] = fiche[cle] as Json;
      vide = false;
    }
  }
  // en texte : chaque nombre ressort au chiffre près (voir le schéma de la base)
  ligne.extra = vide ? null : JSON.stringify(reste);
  return ligne;
}

// ── ligne → fiche ──

const parRang = (a: Ligne, b: Ligne): number => (a.rang as number) - (b.rang as number);

/** Reconstruit la fiche d'une ligne lue en base (avec ses lignes filles). */
export function recomposer(forme: Forme, ligne: Ligne, racine: Ligne = ligne): Fiche {
  const fiche: Fiche = {};
  for (const [cle, champ] of Object.entries(forme.champs)) {
    switch (champ.sorte) {
      case 'simple': {
        const v = depuisColonne(champ.genre, ligne[champ.col ?? cle]);
        if (v !== undefined) fiche[cle] = v;
        break;
      }
      case 'paire': {
        const a = depuisColonne('decimal', ligne[champ.cols[0]]);
        const b = depuisColonne('decimal', ligne[champ.cols[1]]);
        if (a !== undefined && b !== undefined) fiche[cle] = [a, b];
        break;
      }
      case 'objet': {
        const o: Fiche = {};
        let plein = false;
        for (const [sous, c] of Object.entries(champ.champs)) {
          const v = depuisColonne(c.genre, ligne[c.col]);
          if (v !== undefined) {
            o[sous] = v;
            plein = true;
          }
        }
        if (plein) fiche[cle] = o;
        break;
      }
      case 'liste': {
        const filles = racine[champ.relation];
        if (Array.isArray(filles) && filles.length) {
          fiche[cle] = [...(filles as Ligne[])]
            .sort(parRang)
            .map((f) => recomposer(champ.forme, f, racine));
        }
        break;
      }
      case 'unique': {
        const fille = racine[champ.relation];
        if (estObjet(fille)) fiche[cle] = recomposer(champ.forme, fille, racine);
        break;
      }
    }
  }
  if (typeof ligne.extra === 'string') Object.assign(fiche, JSON.parse(ligne.extra) as Fiche);
  return fiche;
}

// ── ligne → écriture Prisma ──

/** Les relations d'une forme, celles des tables filles comprises (toutes portées par la ligne principale). */
export function relations(forme: Forme): { relation: string; forme: Forme; multiple: boolean }[] {
  const liste: { relation: string; forme: Forme; multiple: boolean }[] = [];
  for (const champ of Object.values(forme.champs)) {
    if (champ.sorte === 'liste' || champ.sorte === 'unique') {
      liste.push({
        relation: champ.relation,
        forme: champ.forme,
        multiple: champ.sorte === 'liste',
      });
      liste.push(...relations(champ.forme));
    }
  }
  return liste;
}

/** Les données à passer à `create` pour écrire une ligne et ses lignes filles d'un coup. */
export function pourCreation(forme: Forme, ligne: Ligne): Record<string, unknown> {
  const filles = relations(forme);
  const noms = new Set(filles.map((f) => f.relation));
  const donnees: Record<string, unknown> = {};
  for (const [col, v] of Object.entries(ligne)) {
    if (!noms.has(col)) donnees[col] = v;
  }
  for (const { relation, multiple } of filles) {
    const v = ligne[relation];
    if (multiple) {
      if (Array.isArray(v) && v.length) donnees[relation] = { create: v as Ligne[] };
    } else if (estObjet(v)) {
      donnees[relation] = { create: v };
    }
  }
  return donnees;
}

/** Ce qu'il faut demander à Prisma pour relire une ligne avec ses lignes filles. */
export function inclusions(forme: Forme): Record<string, true> | undefined {
  const filles = relations(forme);
  return filles.length ? Object.fromEntries(filles.map((f) => [f.relation, true])) : undefined;
}

// ── nettoyage de ce qui arrive ──

/** Une valeur reçue qui ne peut pas être enregistrée. */
export class ValeurRefusee extends Error {}

const PROFONDEUR_MAX = 40;

/**
 * Prépare une valeur reçue pour la base, sans en changer le sens :
 * - PostgreSQL ne sait pas garder le caractère nul ni un demi-caractère
 *   Unicode isolé : le premier est retiré, le second remplacé par « � » ;
 * - `-0` devient `0` (le JSON de la v1 ne le gardait pas non plus) ;
 * - une clé `__proto__` est refusée.
 */
export function nettoyer(v: unknown, profondeur = 0): Json {
  if (profondeur > PROFONDEUR_MAX) throw new ValeurRefusee('trop de niveaux');
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'string') return texteSain(v);
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new ValeurRefusee('nombre invalide');
    return v === 0 ? 0 : v;
  }
  if (Array.isArray(v)) return v.map((x) => nettoyer(x, profondeur + 1));
  if (typeof v === 'object') {
    const o: Fiche = {};
    for (const [cle, valeur] of Object.entries(v)) {
      if (cle === '__proto__') throw new ValeurRefusee('clé interdite');
      if (valeur !== undefined) o[texteSain(cle)] = nettoyer(valeur, profondeur + 1);
    }
    return o;
  }
  throw new ValeurRefusee('valeur invalide');
}

const texteSain = (s: string): string => s.toWellFormed().replaceAll('\u0000', '');
