import { Injectable } from '@nestjs/common';

/** Une réponse HTTP, pour ce que l'API en lit. */
export type Recuperer = typeof fetch;

/**
 * Les appels vers l'extérieur (annuaire des entreprises, Qonto, Anthropic).
 * Tout passe par ici : dans les tests, `recuperer` est remplacé par un faux
 * réseau, et aucun appel ne sort.
 */
@Injectable()
export class Reseau {
  recuperer: Recuperer = (adresse, options) => fetch(adresse, options);
}
