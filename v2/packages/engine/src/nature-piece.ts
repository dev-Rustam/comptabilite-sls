/**
 * Facture ou avoir ? Un avoir est le contraire d'une facture : le fournisseur
 * rend l'argent, ou annule ce qu'il avait facturé (ajouté par la v2 ; la v1
 * prenait tous les documents reçus pour des factures).
 */
import { num, r2 } from './nombres';
import { normTxt } from './texte';
import type { Dossier, Piece } from './types';

/** « Facture d'avoir », « Note d'avoir »… : ces mots ne laissent pas de doute. */
const TITRE = /\b(factures?|notes?|bons?) d ?['’´` ] ?avoirs?\b|\bcredit ?(note|memo)\b/;
/** « Avoir » suivi de ce qui suit un titre : un numéro, une date, un client… */
const SEUL =
  /(\S+ )?\bavoirs? ?[:/-]? ?(?=n ?[°º]|(numero|num|no|ref|reference|date|du|client|commercial|fournisseur|total|sur)\b|[a-z]{0,4}[-_/ ]?\d)/g;
/** « Pour avoir », « d'avoir 14 ans »… : là, c'est un verbe. */
const VERBE =
  /(^|['’ ])(pour|sans|apres|peut|peuvent|doit|doivent|devez|pouvez|declare|reconnait|de|d|en|y|et|ou|un|tout|aucun|cet|l) $|['’] ?$/;
/** Ce qu'un avoir dit de la facture qu'il corrige (« annule et remplace » est une nouvelle facture). */
const ANNULE =
  /\b(annule|annulant|annulation)( totale| partielle)?( totalement| partiellement)?( de)? (la|votre|notre) facture\b/;

/** Le haut du document : plus bas, les conditions générales parlent souvent d'avoir. */
const HAUT = 700;

function titreAvoir(texte: string): boolean {
  const haut = texte.slice(0, HAUT);
  if (/^avoirs?\b/.test(haut) || TITRE.test(haut) || ANNULE.test(haut)) return true;
  return [...haut.matchAll(SEUL)].some((m) => !VERBE.test(m[1] ?? ''));
}

/**
 * Vrai si un document reçu est un avoir : la facture électronique le dit, tu
 * l'as dit, ou c'est écrit en haut du document.
 */
export function estAvoir(p: Piece): boolean {
  if (p.sens === 'avoir') return true;
  if (p.pasAvoir || p.sens === 'vente' || p.sens === 'autre') return false;
  return (
    num(p.ttc) < 0 || /^av(oir)?[\s_./-]*\d/i.test(p.numero ?? '') || titreAvoir(normTxt(p.texte))
  );
}

/**
 * La TVA d'un document. Quand seuls le HT et le TTC ont été lus (« TVA 10 % »
 * n'est pas toujours reconnue), c'est leur différence.
 */
export function tvaLue(p: Pick<Piece, 'ht' | 'tva' | 'ttc'>): number {
  if (num(p.tva)) return r2(num(p.tva));
  const reste = r2(num(p.ttc) - num(p.ht));
  return num(p.ht) > 0 && reste > 0 ? reste : 0;
}

/** Les factures reçues qu'un avoir annule, quand aucune des deux n'est dans les achats. */
export function facturesAnnulees(d: Dossier): ReadonlySet<string> {
  return new Set(d.pieces.flatMap((p) => factureAnnuleePar(d, p)?.id ?? []));
}

/** La facture reçue qu'un avoir annule sans passer par les achats, si elle est encore là. */
export const factureAnnuleePar = (d: Dossier, p: Piece): Piece | undefined =>
  p.annule && estAvoir(p) ? d.pieces.find((x) => x.id === p.annule) : undefined;

/** Vrai si la personne qui a déposé le document dit l'avoir payé avec son argent. */
export const payeParPersonne = (p: Piece): boolean => p.depot?.moyen === 'perso';

/** Vrai si ce document attend qu'on valide sa note de frais. */
export const fraisAValider = (d: Dossier, p: Piece): boolean =>
  payeParPersonne(p) &&
  p.status !== 'a_lire' &&
  !p.bankId &&
  !estAvoir(p) &&
  !d.achats.some((a) => a.id === p.achatId && !!a.avance);

/**
 * Vrai si aucun paiement de la banque n'est à chercher pour ce document : un
 * avoir, une facture annulée, ou une note de frais (quelqu'un d'autre a payé).
 */
export const sansPaiementAttendu = (d: Dossier, p: Piece): boolean =>
  estAvoir(p) ||
  payeParPersonne(p) ||
  (!!p.achatId && d.achats.some((a) => a.id === p.achatId && !!a.avance)) ||
  facturesAnnulees(d).has(p.id);
