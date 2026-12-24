/** La forme de la société et ses associés : ce qu'ils changent pour la liasse. */
import { num } from './nombres';
import { normTxt } from './texte';
import type { Associe } from './types';

/** « SAS au capital de 5 000 € » → la forme seule, et le capital s'il est écrit. */
export function formeEtCapital(mention: string): { forme: string; capital: number | null } {
  const m = mention.match(
    /^(.*?)[\s,]*\bau\s+capital(?:\s+social)?\s+de\s+([\d\s.,\u00a0\u202f]*\d)\s*(?:€|euros?)?/i,
  );
  return m
    ? { forme: (m[1] as string).trim(), capital: num(m[2]) || null }
    : { forme: mention.trim(), capital: null };
}

/** Les entreprises individuelles n'ont ni parts ni associés (notice n° 2033-NOT-SD : pas de tableaux 2033-F et 2033-G). */
export const sansAssocies = (forme: string | undefined): boolean =>
  /^(ei|eirl)\b|entreprise individuelle|entrepreneur individuel|micro/.test(normTxt(forme));

/**
 * L'impôt de cette forme, quand rien d'autre n'est dit :
 * - `is` : impôt sur les sociétés d'office (article 206, 1 du CGI : SA, SAS, SARL…) ;
 * - `ir` : impôt sur le revenu, sauf option (entreprises individuelles, et
 *   article 8 du CGI : SNC, sociétés civiles) ;
 * - `choix` : EURL, à l'impôt sur le revenu si l'associé est une personne et
 *   que l'option n'a pas été prise (article 8, 4° du CGI).
 */
export function impotDeLaForme(forme: string | undefined): 'is' | 'ir' | 'choix' {
  const f = normTxt(formeEtCapital(forme ?? '').forme);
  if (/\beurl\b|unipersonnelle a responsabilite/.test(f)) return 'choix';
  if (sansAssocies(f) || /\b(snc|sci|sc|scp|scm)\b|nom collectif|societe civile/.test(f)) {
    return 'ir';
  }
  return 'is';
}

/** « Marie Martin », « Holding Exemple (SARL) ». */
export const nomAssocie = (a: Associe): string =>
  a.genre === 'societe'
    ? (a.nom ?? '') + (a.forme ? ` (${a.forme})` : '')
    : [a.prenom, a.nomUsage || a.nom].filter(Boolean).join(' ');
