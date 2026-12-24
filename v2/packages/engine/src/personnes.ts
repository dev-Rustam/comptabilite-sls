/**
 * Les personnes qui avancent de l'argent pour l'entreprise : le compte où leur
 * dette est suivie, et les virements qui les remboursent (ajouté par la v2).
 *
 * Les comptes sont ceux du plan comptable 2026 (`pcg26.ts`) : 4286 pour un
 * salarié (Personnel, autres charges à payer), 455 pour un associé (compte
 * courant), 468 pour un dirigeant qui n'est pas associé ou une autre personne
 * (divers comptes créditeurs).
 */
import { compteDe } from './plan-comptable';
import type { LigneBanque, Personne } from './types';

const COMPTES: Readonly<Record<Personne['genre'], string>> = {
  salarie: '4286',
  associe: '455',
  dirigeant: '468',
  autre: '468',
};

/** Le compte où l'entreprise note ce qu'elle doit à cette personne. */
export const compteAvance = (p: Personne): string => COMPTES[p.genre] ?? '468';

/** Vrai si cette dépense rembourse des notes de frais (et n'a pas été reclassée depuis). */
export const remboursementFrais = (b: LigneBanque): boolean =>
  !!b.frais && b.lien?.type === 'other' && compteDe(b.lien.id) === compteAvance(b.frais);
