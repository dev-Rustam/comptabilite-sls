/**
 * Relier un ou plusieurs paiements de la banque à ce qu'ils paient (un
 * salaire, une facture) : la recherche, les raisons d'une proposition et
 * l'écart entre ce qui est dû et ce qui est payé. Ajouté par la v2.
 */
import { frDate } from './dates';
import { num, r2, type Nombre } from './nombres';
import type { Etiquette } from './social';
import { eur, normTxt } from './texte';
import type { LigneBanque } from './types';

/** Un paiement proposé, et pourquoi. */
export interface PaiementPropose {
  b: LigneBanque;
  /** Plus la note est haute, plus le paiement a des chances d'être le bon. */
  note: number;
  raisons: string[];
}

/** Le montant payé par une ligne de dépense (positif). */
export const paye = (b: LigneBanque): number => r2(-num(b.montant));

/** Le montant reçu sur une ligne de recette (positif). */
export const recu = (b: LigneBanque): number => r2(num(b.montant));

export interface EcartPaiements {
  total: number;
  /** Ce qui manque (positif) ou ce qui est payé en trop (négatif), au centime. */
  ecart: number;
  etiquette: Etiquette;
}

/**
 * Compare des paiements au montant dû : « Payé en entier », « Il manque 0,03 € », « 2,00 € de trop ».
 * Pour des encaissements, `montant` donne ce qui est reçu.
 */
export function ecartPaiements(
  du: Nombre,
  lignes: readonly LigneBanque[],
  montant: (b: LigneBanque) => number = paye,
): EcartPaiements {
  const total = r2(lignes.reduce((s, b) => s + montant(b), 0));
  const ecart = r2(num(du) - total);
  return {
    total,
    ecart,
    etiquette:
      ecart === 0
        ? { niveau: 'ok', texte: 'Payé en entier' }
        : {
            niveau: 'alerte',
            texte: ecart > 0 ? 'Il manque ' + eur(ecart) : eur(-ecart) + ' de trop',
          },
  };
}

/** Écart de montant assez petit pour proposer quand même le paiement : 1 %, 5 € au plus. */
export const presque = (du: number, montant: number): boolean =>
  Math.abs(du - montant) <= Math.min(5, Math.max(0.05, du * 0.01));

/**
 * Cherche dans des lignes de banque par mot du libellé (sans accents), par
 * date (« 05/03/2026 ») ou par montant (« 1 250,50 »). Chaque mot doit s'y trouver.
 */
export function chercherLignes(lignes: readonly LigneBanque[], recherche: string): LigneBanque[] {
  const texte = recherche.trim();
  if (!texte) return [...lignes];
  const montant = texte.replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  if (/^-?\d+(\.\d{1,2})?$/.test(montant)) {
    const [entier, centimes] = montant.replace('-', '').split('.');
    return lignes.filter((b) => {
      const m = Math.abs(num(b.montant)).toFixed(2);
      return centimes === undefined
        ? m.split('.')[0] === entier || normTxt(b.libelle).includes(montant)
        : m.startsWith(`${entier}.${centimes}`);
    });
  }
  const mots = normTxt(texte).split(' ').filter(Boolean);
  return lignes.filter((b) => {
    const t = normTxt(b.libelle) + ' ' + normTxt(frDate(b.date));
    return mots.every((m) => t.includes(m));
  });
}
