import { normTxt } from '@compta/engine';

/** Longueur utile d'une recherche : au-delà, le reste est ignoré. */
const LONGUEUR_MAX = 120;

/**
 * Prépare une recherche : tous les mots tapés doivent se trouver dans les
 * champs, sans tenir compte des accents ni des majuscules. Un numéro se trouve
 * aussi avec ou sans espaces (SIREN « 123 456 789 »).
 *
 * @returns une fonction qui dit si une fiche correspond ; une recherche vide garde tout
 */
export function chercheur(
  recherche: string,
): (champs: readonly (string | null | undefined)[]) => boolean {
  const q = recherche.slice(0, LONGUEUR_MAX);
  const mots = normTxt(q).split(' ').filter(Boolean);
  if (!mots.length) return () => true;
  const colle = (t: string): string => t.replace(/[\s.-]/g, '').toLowerCase();
  // un numéro (SIREN, SIRET, TVA) : des chiffres, avec deux lettres devant au plus
  const numero = /^[a-z]{0,2}\d{3,}$/.test(colle(q)) ? colle(q) : '';
  return (champs) => {
    const texte = normTxt(champs.filter(Boolean).join(' '));
    if (mots.every((m) => texte.includes(m))) return true;
    return !!numero && champs.some((c) => !!c && colle(c).includes(numero));
  };
}
