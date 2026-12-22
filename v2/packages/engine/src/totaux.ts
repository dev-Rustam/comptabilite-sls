/**
 * Totaux d'une facture de vente, d'un devis et d'un achat (`invT` et `buyT` de la v1).
 */
import { num, r2, type Nombre } from './nombres';
import type { Achat, LigneVente, Totaux } from './types';

export interface TotauxVente {
  ht: number;
  tva: number;
  ttc: number;
}

/** Ce qu'il faut d'une facture ou d'un devis pour calculer ses totaux. */
export interface DocumentVente {
  taux?: Nombre;
  lignes?: LigneVente[];
  totaux?: Totaux | null;
}

/**
 * Totaux d'une facture ou d'un devis. Les totaux lus sur une facture importée
 * priment ; sinon HT = somme des lignes, TVA = HT × taux (20 % par défaut).
 */
export function invT(f: DocumentVente): TotauxVente {
  if (f.totaux && f.totaux.ttc != null) {
    return { ht: r2(f.totaux.ht), tva: r2(f.totaux.tva), ttc: r2(f.totaux.ttc) };
  }
  const ht = r2((f.lignes || []).reduce((s, l) => s + num(l.qte) * num(l.pu), 0));
  const tva = r2((ht * num(f.taux ?? 20)) / 100);
  return { ht, tva, ttc: r2(ht + tva) };
}

export interface TotauxAchat {
  ht: number;
  tva: number;
  droits: number;
  /** TVA à l'import autoliquidée (due et déduite). */
  auto: number;
  /** Base de la TVA à l'import. */
  base: number;
  /** Ce qui a été payé : HT + TVA + droits. */
  paye: number;
  /** Prix de revient : HT + droits. */
  cout: number;
}

/** Totaux d'un achat. */
export function buyT(a: Achat): TotauxAchat {
  const ht = num(a.ht);
  const tva = num(a.tva);
  const droits = num(a.droits);
  const auto = a.type === 'import' ? r2(num(a.tvaImport)) : 0;
  return {
    ht,
    tva,
    droits,
    auto,
    base: a.type === 'import' ? num(a.base) : 0,
    paye: r2(ht + tva + droits),
    cout: r2(ht + droits),
  };
}
