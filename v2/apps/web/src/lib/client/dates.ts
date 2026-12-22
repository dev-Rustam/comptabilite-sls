const JOUR_EN_FRANCE = new Intl.DateTimeFormat('fr-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * La date du jour en France (AAAA-MM-JJ), comme la calcule l'API : une
 * échéance tombe le même jour sur l'écran et dans les documents.
 */
export const aujourdhuiEnFrance = (instant: Date = new Date()): string =>
  JOUR_EN_FRANCE.format(instant);

/** Année et trimestre en cours : la période affichée à l'ouverture, comme en v1. */
export function periodeDuJour(aujourdhui: string): { y: number; q: number } {
  const [annee = '', mois = ''] = aujourdhui.split('-');
  return { y: Number(annee), q: Math.ceil(Number(mois) / 3) };
}

/** Identifiant d'une nouvelle fiche, dans le style de la v1 : 32 caractères hexadécimaux. */
export function nouvelId(): string {
  const octets = new Uint8Array(16);
  crypto.getRandomValues(octets);
  return Array.from(octets, (o) => o.toString(16).padStart(2, '0')).join('');
}
