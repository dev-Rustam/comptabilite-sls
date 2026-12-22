import { Injectable } from '@nestjs/common';

const JOUR_EN_FRANCE = new Intl.DateTimeFormat('fr-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** La date (AAAA-MM-JJ) qu'il est en France à un instant donné. */
export const jourEnFrance = (instant: Date): string => JOUR_EN_FRANCE.format(instant);

/**
 * L'heure qu'il est. La v1 prenait la date du navigateur ; le serveur, lui,
 * tourne à l'heure universelle : « aujourd'hui » est donc toujours calculé à
 * l'heure de Paris, pour qu'une échéance ne change pas de jour à 1 h du matin.
 */
@Injectable()
export class Horloge {
  /** Pour les tests : un instant figé. */
  fixe: Date | null = null;

  maintenant(): Date {
    return this.fixe ?? new Date();
  }

  /** La date du jour en France, AAAA-MM-JJ. */
  aujourdhui(): string {
    return jourEnFrance(this.maintenant());
  }
}
