/**
 * Trajets faits avec sa propre voiture (nouveau, absent de la v1) : une note de
 * frais sans facture, égale à la distance multipliée par l'indemnité par
 * kilomètre.
 *
 * L'indemnité est toujours tapée par la personne : le logiciel n'en propose
 * aucune. Le barème de l'administration dépend de la puissance du véhicule et
 * de la distance parcourue dans l'année (BOI-BAREME-000001,
 * https://bofip.impots.gouv.fr/bofip/2185-PGP.html).
 */
import { modifier, remplacer, type ResultatSaisie } from './modifications';
import { num, r2, type Nombre } from './nombres';
import { eur } from './texte';
import type { Achat, Personne } from './types';

/** La page officielle du barème kilométrique. */
export const BAREME_KM = 'https://bofip.impots.gouv.fr/bofip/2185-PGP.html';
/** « Voyages et déplacements » au plan comptable. */
const COMPTE_TRAJET = '6251';
export const NOM_TRAJET = 'Trajet en voiture';
/** Au-delà, c'est sûrement une faute de frappe. */
const KM_MAX = 20_000;
const TAUX_MAX = 5;

export const messagesTrajet = {
  personne: 'Choisis la personne qui a fait le trajet',
  date: 'Indique la date du trajet',
  trajet: 'Indique le trajet, par exemple Reims – Paris',
  km: 'Tape la distance en kilomètres',
  taux: 'Tape l’indemnité par kilomètre, par exemple celle du barème officiel',
} as const;

/** Vrai si cette note est un trajet : aucune facture n'est attendue. */
export const estTrajet = (a: Pick<Achat, 'detailFrais'>): boolean => num(a.detailFrais?.km) > 0;

/** Vrai s'il manque la facture de cet achat. */
export const sansJustificatif = (a: Pick<Achat, 'detailFrais' | 'justif'>): boolean =>
  !a.justif && !estTrajet(a);

/** Ce qui est tapé pour un trajet. */
export interface SaisieTrajet {
  personne: Personne | null;
  date: string;
  trajet: string;
  km: Nombre;
  taux: Nombre;
  vehicule: string;
}

/** Ce que la société doit pour ce trajet. */
export const montantTrajet = (s: Pick<SaisieTrajet, 'km' | 'taux'>): number =>
  r2(num(s.km) * num(s.taux));

/** Enregistre un trajet, ou le corrige (`a`). */
export function enregistrerTrajet(
  a: Achat | null,
  s: SaisieTrajet,
  nouvelId: () => string,
): ResultatSaisie {
  const nom = s.personne?.nom.trim() ?? '';
  const km = num(s.km);
  const taux = num(s.taux);
  const ht = montantTrajet(s);
  const refus = !nom
    ? messagesTrajet.personne
    : !/^\d{4}-\d{2}-\d{2}$/.test(s.date)
      ? messagesTrajet.date
      : !s.trajet.trim()
        ? messagesTrajet.trajet
        : !(km > 0) || km > KM_MAX
          ? messagesTrajet.km
          : !(taux > 0) || taux > TAUX_MAX || !(ht > 0)
            ? messagesTrajet.taux
            : '';
  if (refus || !s.personne) return { ok: false, message: refus };
  const { id = nouvelId(), ventilation: _v, ...reste }: Partial<Achat> = a ?? {};
  const vehicule = s.vehicule.trim();
  return {
    ok: true,
    modifications: [
      remplacer('achats', id, {
        droits: 0,
        base: 0,
        tvaImport: 0,
        produits: [],
        justif: null,
        ...reste,
        type: 'france',
        date: s.date,
        fournisseur: NOM_TRAJET,
        libelle: s.trajet.trim(),
        ht,
        // une indemnité n'est pas une facture : il n'y a aucune TVA à récupérer
        tva: 0,
        avance: { ...s.personne, nom },
        detailFrais: { km, taux, ...(vehicule ? { vehicule } : {}) },
        ventilation: [{ compte: COMPTE_TRAJET, ht }],
      }),
    ],
    message: `Trajet enregistré · ${eur(ht)} à rembourser à ${nom}`,
  };
}

/** Le dernier trajet de quelqu'un : il remplit d'avance l'indemnité et le véhicule du suivant. */
export const dernierTrajet = (notes: readonly Achat[]): Achat | undefined =>
  notes
    .filter(estTrajet)
    .reduce<Achat | undefined>(
      (d, a) => (!d || String(a.date) >= String(d.date) ? a : d),
      undefined,
    );

/** Range une note dans un tableau de la feuille, ou change sa quantité. */
export const preciserNote = (
  a: Achat,
  champs: Pick<NonNullable<Achat['detailFrais']>, 'rubrique' | 'quantite'>,
): ResultatSaisie => ({
  ok: true,
  modifications: [modifier('achats', a.id, { detailFrais: { ...a.detailFrais, ...champs } })],
  message: 'Feuille mise à jour',
});
