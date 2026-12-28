/**
 * Justificatifs déposés par un lien temporaire (nouveau, absent de la v1) : un
 * salarié en déplacement envoie son ticket sans avoir de compte, et dit qui a
 * payé.
 *
 * - carte de la société : le justificatif cherche son paiement en banque, comme
 *   un autre ;
 * - son argent : aucun paiement de la banque n'est à chercher. Une note de frais
 *   est proposée, et toujours validée à la main : un lien ne crée jamais une
 *   somme à rembourser.
 */
import { modifier, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { memeNom, personnesEntreprise } from './notes-frais';
import { eur } from './texte';
import type { DepotParLien, Dossier, MoyenDepot, Personne, Piece } from './types';

/** Durée de vie d'un lien, en heures. */
export const LIEN_HEURES = 24;
/** Nombre de justificatifs qu'un lien peut recevoir. */
export const LIEN_DEPOTS_MAX = 50;

export const MOYENS_DEPOT: readonly (readonly [MoyenDepot, string])[] = [
  ['carte', 'La carte de la société'],
  ['perso', 'Mon argent'],
];

export const NOM_DEPOT_MAX = 80;
export const MOTIF_DEPOT_MAX = 200;
/** Au-delà, c'est sûrement une faute de frappe. */
const MONTANT_MAX = 100_000;

export const messagesLien = {
  nom: 'Indique ton nom',
  moyen: 'Dis qui a payé',
  montant: 'Tape le montant payé, par exemple 24,50',
  fichier: 'Ajoute la photo ou le PDF du ticket',
  fini: 'Ce lien ne marche plus : demande-en un nouveau.',
  plein: 'Ce lien a reçu tous les justificatifs prévus : demande-en un nouveau.',
  recu: 'Bien reçu, merci',
} as const;

/** Ce que la personne remplit sur la page de dépôt. */
export interface SaisieDepot {
  nom: string;
  moyen: string;
  ttc: unknown;
  motif: string;
}

export type DepotLu =
  | { ok: true; depot: { nom: string; moyen: MoyenDepot; ttc: number; motif: string } }
  | { ok: false; message: string };

const ligne = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Vérifie la saisie : la page le fait avant d'envoyer, l'API avant d'enregistrer. */
export function lireDepot(s: Partial<Record<keyof SaisieDepot, unknown>>): DepotLu {
  const nom = ligne(s.nom, NOM_DEPOT_MAX);
  const moyen = MOYENS_DEPOT.find(([m]) => m === s.moyen)?.[0];
  const ttc = r2(num(s.ttc));
  if (!nom) return { ok: false, message: messagesLien.nom };
  if (!moyen) return { ok: false, message: messagesLien.moyen };
  if (!(ttc > 0) || ttc > MONTANT_MAX) return { ok: false, message: messagesLien.montant };
  return { ok: true, depot: { nom, moyen, ttc, motif: ligne(s.motif, MOTIF_DEPOT_MAX) } };
}

/** La personne de l'entreprise qui porte ce nom, sinon une personne à préciser. */
export function personneDuNom(d: Dossier, nom: string): Personne {
  const trouvees = personnesEntreprise(d)
    .flatMap((g) => g.personnes)
    .filter((p) => memeNom(p.nom, nom));
  // deux homonymes : on ne choisit pas à leur place
  return trouvees.length === 1
    ? (trouvees[0] as Personne)
    : { genre: 'autre', id: '', nom: nom.trim() };
}

/** Ce que le justificatif retient de son dépôt. */
export const depotDePiece = (
  qui: Personne,
  depot: Extract<DepotLu, { ok: true }>['depot'],
): DepotParLien => ({
  qui,
  moyen: depot.moyen,
  ttc: depot.ttc,
  ...(depot.motif ? { motif: depot.motif } : {}),
});

/** « Déposé par Camille Essai · payé avec son argent · repas client ». */
export const phraseDepot = (p: Piece): string =>
  p.depot
    ? [
        'Déposé par ' + p.depot.qui.nom,
        p.depot.moyen === 'perso' ? 'payé avec son argent' : 'payé avec la carte de la société',
        p.depot.motif,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

/** Le montant tapé au dépôt, quand il n'est pas celui lu sur le document. */
export const ecartDepot = (p: Piece): string =>
  p.depot && p.ttc != null && Math.abs(num(p.ttc) - num(p.depot.ttc)) >= 0.01
    ? `Montant tapé au dépôt : ${eur(num(p.depot.ttc))}`
    : '';

/** Finalement, c'est la société qui a payé : le justificatif cherche son paiement en banque. */
export const payeParSociete = (p: Piece): ResultatSaisie =>
  p.depot
    ? {
        ok: true,
        modifications: [modifier('pieces', p.id, { depot: { ...p.depot, moyen: 'carte' } })],
        message: 'Payé par la société : le paiement va être cherché en banque',
      }
    : { ok: false, message: 'Ce document n’a pas été déposé par un lien' };
