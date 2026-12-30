import { type Dossier, dossierVide, inYear, num, r2, resultat, tvaQ } from '@compta/engine';
import type { Fiche } from '../dossier/champs';
import { COLLECTIONS_V1 } from '../dossier/tables';
import type { SocieteV1 } from './lecture-v1';

/**
 * Contrôle des totaux d'une société : chiffre d'affaires, TVA et banque.
 *
 * Les mêmes fonctions du moteur comptable calculent les totaux « avant »
 * (sur les fichiers de la v1) et « après » (sur ce qui est relu de la base) :
 * s'ils sont égaux, les écrans de la v2 afficheront les chiffres de la v1.
 */

/** Les totaux d'une année. */
export interface TotauxAnnee {
  annee: number;
  /** Chiffre d'affaires hors taxes (comptes 70), comme dans l'onglet Résultat. */
  ca: number;
  /** TVA de l'année, comme dans l'onglet TVA : collectée, déductible, à payer. */
  tvaCollectee: number;
  tvaDeductible: number;
  tvaAPayer: number;
  /** Banque : nombre de lignes de l'année et somme de leurs montants. */
  banqueLignes: number;
  banqueMouvements: number;
  /** Renseigné si le calcul a échoué sur ces données (il échouerait aussi dans la v1). */
  erreur?: string;
}

export interface Totaux {
  annees: TotauxAnnee[];
  /** Banque, toutes années confondues (y compris les lignes sans date). */
  banqueLignes: number;
  banqueMouvements: number;
  /** Solde bancaire connu de la fiche société, et sa date. */
  soldeBanque: number | null;
  soldeDate: string | null;
}

/**
 * Le dossier que le moteur lit, construit à partir des fichiers de la v1
 * comme le faisait son écran : chaque liste dans l'ordre des identifiants,
 * l'identifiant en tête de fiche.
 */
export function dossierDeV1(s: SocieteV1): Dossier {
  const d = dossierVide();
  for (const collection of COLLECTIONS_V1) {
    const liste = s.listes[collection];
    (d[collection] as unknown[]) = Object.keys(liste)
      .sort()
      .map((id) => ({ id, ...liste[id] }));
  }
  d.cfg = s.reglages.societe ?? {};
  d.taux = s.reglages.taux ?? {};
  d.ouv = s.reglages.ouverture ?? {};
  d.soc = s.reglages.social ?? {};
  return d;
}

/** Les années où il s'est passé quelque chose : factures, achats ou banque. */
function annees(d: Dossier): number[] {
  const vues = new Set<number>();
  for (const liste of [d.factures, d.achats, d.banque]) {
    for (const fiche of liste) {
      const date: unknown = fiche.date;
      if (typeof date === 'string' && /^\d{4}-/.test(date)) vues.add(+date.slice(0, 4));
    }
  }
  return [...vues].sort((a, b) => a - b);
}

/** Les totaux d'un dossier, année par année. */
export function totaux(d: Dossier): Totaux {
  const parAnnee = annees(d).map((annee): TotauxAnnee => {
    const lignes = d.banque.filter((b) => inYear(b.date, annee));
    const banque = {
      banqueLignes: lignes.length,
      banqueMouvements: r2(lignes.reduce((s, b) => s + num(b.montant), 0)),
    };
    try {
      const tva = tvaQ(d, annee, 0);
      return {
        annee,
        ca: resultat(d, annee).ca,
        tvaCollectee: tva.coll,
        tvaDeductible: tva.ded,
        tvaAPayer: tva.net,
        ...banque,
      };
    } catch (erreur) {
      return {
        annee,
        ca: 0,
        tvaCollectee: 0,
        tvaDeductible: 0,
        tvaAPayer: 0,
        ...banque,
        erreur: erreur instanceof Error ? erreur.message : String(erreur),
      };
    }
  });
  const solde: unknown = d.cfg.soldeBanque;
  const date: unknown = d.cfg.soldeDate;
  return {
    annees: parAnnee,
    banqueLignes: d.banque.length,
    banqueMouvements: r2(d.banque.reduce((s, b) => s + num(b.montant), 0)),
    // la v1 garde ce que la personne a tapé (« 1 234,56 ») : même lecture que ses écrans
    soldeBanque: solde !== '' && solde != null ? num(solde) : null,
    soldeDate: typeof date === 'string' && date ? date : null,
  };
}

/** Nombre de fiches de chaque liste, et nombre de réglages renseignés. */
export type Comptage = Record<(typeof COLLECTIONS_V1)[number] | 'reglages', number>;

export function compter(d: Dossier): Comptage {
  const nombre = Object.fromEntries(COLLECTIONS_V1.map((c) => [c, d[c].length])) as Comptage;
  const plein = (f: object): number => (Object.keys(f).length ? 1 : 0);
  nombre.reglages = plein(d.cfg) + plein(d.taux) + plein(d.ouv) + plein(d.soc);
  return nombre;
}

/** Les fiches d'une liste, par identifiant. */
export const parId = (liste: readonly { id: string }[]): Map<string, Fiche> =>
  new Map(liste.map((f) => [f.id, f as unknown as Fiche]));
