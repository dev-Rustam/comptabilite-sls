/**
 * Arrondi et lecture des nombres : repris tels quels de la v1
 * (`public/assets/01-base.*.js`, fonctions `r2` et `num`).
 *
 * Le moteur calcule en nombres flottants, comme la v1, avec les mêmes
 * opérations dans le même ordre : c'est la seule façon d'obtenir les mêmes
 * centimes qu'elle, y compris sur les demi-centimes (en v1, `r2(1.005)`
 * donne 1 et non 1,01). Les montants sont stockés en décimal exact dans la
 * base ; ils ne deviennent des flottants que le temps du calcul.
 */

/** Tout ce que la v1 acceptait à la place d'un nombre. */
export type Nombre = number | string | null | undefined;

/** Arrondi au centime, identique à la v1 : `Math.round((+n||0)*100)/100`. */
export function r2(n: Nombre): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Lit un nombre saisi à la française (« 1 234,56 € ») ou à l'anglaise
 * (« 1,234.56 »). Un nombre est rendu tel quel ; ce qui est illisible vaut 0.
 */
export function num(v: unknown): number {
  if (typeof v === 'number') return v;
  // espaces, espace insécable (U+00A0), espace fine insécable (U+202F) et symbole euro
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1 : un objet devient illisible, donc 0
  let s = String(v ?? '').replace(/[\s\u00A0\u202F€]/g, '');
  const c = s.lastIndexOf(',');
  const d = s.lastIndexOf('.');
  if (c >= 0 && d >= 0) {
    s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (c >= 0) {
    s = (s.match(/,/g) ?? []).length > 1 ? s.replace(/,/g, '') : s.replace(',', '.');
  }
  return parseFloat(s) || 0;
}
