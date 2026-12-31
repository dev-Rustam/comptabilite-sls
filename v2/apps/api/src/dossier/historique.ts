import { type Collection, COLLECTIONS_SUIVIES, type EtatSuivi, NOMS_SUIVI } from '@compta/engine';
import { type Fiche, egal } from './champs';

/** Vrai pour les listes dont on garde l'historique : ventes, achats, banque et justificatifs. */
export const estSuivie = (c: Collection): boolean =>
  (COLLECTIONS_SUIVIES as readonly string[]).includes(c);

/** Ce qu'on dit d'un champ modifié. Un champ absent de cette liste est technique : il est tu. */
const NOMS: Readonly<Record<string, string>> = {
  date: 'date',
  echeance: 'échéance',
  client: 'client',
  clientAdr: 'adresse du client',
  clientSiret: 'SIRET du client',
  clientTva: 'n° de TVA du client',
  fournisseur: 'fournisseur',
  numero: 'numéro',
  libelle: 'description',
  type: 'type',
  sens: 'type',
  taux: 'taux de TVA',
  lignes: 'lignes',
  totaux: 'totaux',
  ht: 'HT',
  tva: 'TVA',
  tvaFacture: 'TVA',
  ttc: 'TTC',
  droits: 'droits de douane',
  base: 'base de TVA',
  tvaImport: 'TVA à l’import',
  cat: 'catégorie',
  categorie: 'catégorie',
  produits: 'produits reçus',
  montant: 'montant',
  justif: 'justificatif',
  payee: 'paiement',
  datePaiement: 'date de paiement',
  relances: 'relances',
  lien: 'classement',
  bankId: 'paiement relié',
  achatId: 'achat créé',
  status: 'lecture',
  ventilation: 'ventilation',
  remarque: 'note',
};

/** Vide, absent et `null` disent la même chose à l'écran. */
const vide = (v: unknown): boolean =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/** Ce qui a changé entre deux états d'un document, en clair (rien s'il n'y a rien à dire). */
export function actionHistorique(avant: Fiche | null, apres: Fiche): string | undefined {
  if (!avant) return 'Créé';
  const change = (k: string): boolean =>
    !(vide(avant[k]) && vide(apres[k])) && !egal(avant[k], apres[k]);
  const phrases: string[] = [];
  if (change('suivi')) {
    const s = apres.suivi;
    phrases.push(
      typeof s === 'string' && s
        ? `Rangé dans « ${NOMS_SUIVI[s as EtatSuivi]} »`
        : 'Remis dans la boîte de réception',
    );
  }
  const noms = [
    ...new Set(
      Object.keys(NOMS)
        .filter(change)
        .map((k) => NOMS[k] as string),
    ),
  ];
  if (noms.length) phrases.push('Modifié : ' + noms.join(', '));
  return phrases.join(' · ') || undefined;
}
