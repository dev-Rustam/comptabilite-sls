/**
 * Tri par colonne, recherche et filtre par montant, communs à toutes les
 * listes (`08-listes-ventes` de la v1). Le moteur travaille sur le texte des
 * cases, tel qu'il est affiché.
 */
import { num } from './nombres';
import { normTxt } from './texte';

/** Valeur d'une case pour le tri : date, nombre ou texte. */
export type ValeurCase = { k: 'd'; v: string } | { k: 'n'; v: number } | { k: 't'; v: string };

/**
 * Lit une case : une date `JJ/MM/AAAA`, un nombre (montant en € ou
 * pourcentage, ou chiffres seuls), sinon un texte sans accents ni majuscules.
 */
export function cellVal(texte: string | null | undefined): ValeurCase {
  const t = (texte || '').trim();
  let m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return { k: 'd', v: (m[3] as string) + m[2] + m[1] };
  m = t.replace(/[\u00a0\u202f ]/g, '').match(/^[−-]?\d+(?:,\d+)?(?:€|%)?/);
  if (
    m &&
    /\d/.test(t) &&
    (t.includes('€') || t.includes('%') || /^[−-]?[\d\s\u00a0\u202f]+(,\d+)?$/.test(t))
  ) {
    return { k: 'n', v: num(m[0].replace('−', '-').replace(/€|%/g, '')) };
  }
  return { k: 't', v: normTxt(t) };
}

/** Une ligne de liste. */
export interface LigneListe {
  /** Texte affiché dans chaque case. */
  cases: readonly (string | null | undefined)[];
  /** Valeur de tri d'une case, si elle diffère du texte affiché. */
  tri?: readonly (string | null | undefined)[];
  /** Texte où chercher, s'il diffère des cases mises bout à bout. */
  recherche?: string;
}

/** Ce que l'utilisateur a choisi sur une liste. */
export interface EtatListe {
  /** Colonne triée (-1 : ordre d'origine). */
  col: number;
  /** 1 : croissant, -1 : décroissant. */
  dir: 1 | -1;
  /** Recherche. */
  q: string;
  /** Colonne du filtre par montant (-1 : aucune). */
  nc: number;
  min: string;
  max: string;
}

export const etatListeVide = (): EtatListe => ({
  col: -1,
  dir: 1,
  q: '',
  nc: -1,
  min: '',
  max: '',
});

const valeur = (l: LigneListe, i: number): ValeurCase | null =>
  i < l.cases.length ? cellVal(l.tri?.[i] || l.cases[i]) : null;

const vide = (l: LigneListe, i: number): boolean => {
  const t = (l.cases[i] ?? '').trim();
  return !t || t === '—';
};

/** Vrai si la colonne ne contient que des nombres (ou des cases vides), et au moins un. */
export function colonneNumerique(lignes: readonly LigneListe[], i: number): boolean {
  const avec = lignes.filter((l) => i < l.cases.length);
  return (
    avec.every((l) => valeur(l, i)?.k === 'n' || vide(l, i)) &&
    avec.some((l) => valeur(l, i)?.k === 'n')
  );
}

/** Colonnes proposées pour le filtre par montant : celles qui ont un titre et des nombres. */
export const colonnesMontant = (
  titres: readonly string[],
  lignes: readonly LigneListe[],
): number[] =>
  titres.flatMap((titre, i) => (titre.trim() && colonneNumerique(lignes, i) ? [i] : []));

/**
 * Colonne du filtre par montant : celle déjà choisie si elle existe encore,
 * sinon la première dont le titre parle d'un total, sinon la dernière.
 */
export function colonneMontant(
  titres: readonly string[],
  lignes: readonly LigneListe[],
  choisie: number,
): number {
  const numCols = colonnesMontant(titres, lignes);
  if (choisie >= 0 && numCols.includes(choisie)) return choisie;
  const pref = numCols.find((i) => /ttc|montant|net|total|brut|valeur/i.test(titres[i] as string));
  return pref ?? numCols[numCols.length - 1] ?? -1;
}

/** Clic sur un titre de colonne : inverse le tri, ou trie (nombres et dates : du plus grand au plus petit). */
export function trierColonne(
  etat: EtatListe,
  i: number,
  lignes: readonly LigneListe[],
  titre = '',
): EtatListe {
  if (etat.col === i) return { ...etat, dir: etat.dir > 0 ? -1 : 1 };
  const premiere = lignes[0];
  const v = premiere && i < premiere.cases.length ? valeur(premiere, i) : cellVal(titre);
  return { ...etat, col: i, dir: colonneNumerique(lignes, i) || v?.k === 'd' ? -1 : 1 };
}

/** Bouton « Effacer » : plus de recherche, de filtre ni de tri. */
export const effacerListe = (etat: EtatListe): EtatListe => ({
  ...etat,
  q: '',
  min: '',
  max: '',
  col: -1,
  dir: 1,
});

/**
 * Applique la recherche, le filtre par montant et le tri.
 * Rend les rangs des lignes dans l'ordre d'affichage, celles à cacher, et le
 * compteur (« 12 lignes », « 3 sur 12 lignes »).
 */
export function appliquerListe(
  lignes: readonly LigneListe[],
  etat: EtatListe,
): { ordre: number[]; cachees: Set<number>; compteur: string } {
  const q = normTxt(etat.q);
  const mn = etat.min.trim() === '' ? null : num(etat.min);
  const mx = etat.max.trim() === '' ? null : num(etat.max);
  const cachees = new Set<number>();
  let n = 0;
  lignes.forEach((l, rang) => {
    const texte = normTxt(l.recherche ?? l.cases.map((c) => c ?? '').join(' '));
    let ok = !q || q.split(' ').every((w) => texte.includes(w));
    if (ok && (mn != null || mx != null) && etat.nc >= 0) {
      const v = valeur(l, etat.nc);
      const x = v && v.k === 'n' ? Math.abs(v.v) : null;
      ok = x != null && (mn == null || x >= mn) && (mx == null || x <= mx);
    }
    if (ok) n++;
    else cachees.add(rang);
  });
  const total = lignes.length;
  const compteur =
    n === total ? total + ' ligne' + (total > 1 ? 's' : '') : n + ' sur ' + total + ' lignes';
  const ordre = lignes.map((_, rang) => rang);
  if (etat.col >= 0) {
    const texteVide: ValeurCase = { k: 't', v: '' };
    const valeurs = lignes.map((l) => valeur(l, etat.col) ?? texteVide);
    ordre.sort((a, b) => {
      const x = valeurs[a] as ValeurCase;
      const y = valeurs[b] as ValeurCase;
      return (
        (x.k === 'n' && y.k === 'n'
          ? x.v - y.v
          : String(x.v).localeCompare(String(y.v), 'fr', { numeric: true })) * etat.dir
      );
    });
  }
  return { ordre, cachees, compteur };
}
