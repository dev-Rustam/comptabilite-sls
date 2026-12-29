/**
 * Ce que le super administrateur confie à une personne de son équipe (ajouté par la v2) : un geste
 * est permis ou non. Tous voient le tableau de bord et les profils ; aucun n'ouvre un dossier, ne
 * crée de super administrateur, ni ne change le comptable d'une société.
 */
export const GESTES_AIDE = ['support', 'voirComme', 'inviter', 'bloquer', 'journal'] as const;
export type GesteAide = (typeof GESTES_AIDE)[number];
export type DroitsAide = Readonly<Record<GesteAide, boolean>>;

export const TEXTES_AIDE: Readonly<Record<GesteAide, { nom: string; aide: string }>> = {
  support: {
    nom: 'Répondre au support',
    aide: 'Lire les messages des clients et des comptables, et leur répondre.',
  },
  voirComme: {
    nom: 'Voir comme',
    aide: 'Regarder l’écran d’un comptable, d’un collaborateur ou d’un client, sans rien modifier.',
  },
  inviter: { nom: 'Inviter un comptable', aide: 'Créer et arrêter les invitations.' },
  bloquer: {
    nom: 'Bloquer un compte',
    aide: 'Bloquer ou débloquer, sauf un super admin et une personne de ton équipe.',
  },
  journal: { nom: 'Journal des connexions', aide: 'Qui s’est connecté, quand et d’où.' },
};

/** Les gestes permis, lus dans la base ou reçus d'un navigateur. Ce qui est illisible est refusé. */
export function lireDroitsAide(brut: unknown): DroitsAide {
  const b = (typeof brut === 'object' && brut !== null ? brut : {}) as Record<string, unknown>;
  return Object.fromEntries(
    GESTES_AIDE.map((g) => [g, Object.hasOwn(b, g) && b[g] === true]),
  ) as Record<GesteAide, boolean>;
}
