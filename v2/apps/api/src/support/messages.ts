/** Ce que le support dit à l'écran quand il refuse quelque chose. */
export const MESSAGES_SUPPORT = {
  introuvable: 'Conversation introuvable',
  repondsLaBas: 'Tu réponds aux questions depuis l’onglet « Support ».',
  vide: 'Écris ta question, ou joins une capture.',
  type: 'Seuls les images et les PDF sont acceptés.',
  joint: 'La capture n’est plus là : joins-la de nouveau.',
  trop: 'Tu as envoyé beaucoup de messages en peu de temps. Réessaie dans une heure.',
  prise: (nom: string): string => `${nom} s’en occupe. Prends la main pour répondre.`,
  prendre: (nom: string): string => `${nom} vient de prendre cette conversation.`,
  nouveau: 'Un nouveau message vient d’arriver : lis-le avant de la régler.',
  horaires: 'Choisis au moins un jour, et une heure de fin après l’heure de début.',
  adresse: (a: string): string => `« ${a} » n’est pas une adresse mail.`,
  site: 'L’adresse du site doit commencer par https://',
} as const;
