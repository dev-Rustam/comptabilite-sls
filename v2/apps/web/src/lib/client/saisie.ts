/** Une valeur de fiche (nombre, texte ou rien) telle qu'on la montre dans un champ de saisie. */
export const enTexte = (v: string | number | null | undefined): string =>
  typeof v === 'number' ? String(v) : (v ?? '');
