/**
 * Ce qu'une action demande d'enregistrer. Le moteur n'écrit jamais lui-même :
 * il rend la liste des modifications, dans l'ordre où la v1 les envoyait à sa
 * base, et l'API les applique.
 */

/** Les listes d'une société (mêmes noms qu'en v1). */
export type Collection =
  | 'factures'
  | 'achats'
  | 'banque'
  | 'clients'
  | 'devis'
  | 'paie'
  | 'produits'
  | 'pieces'
  | 'salaries'
  | 'documents'
  | 'immos'
  | 'odinv'
  /** Banque bis, dans l'onglet Situation (v2). */
  | 'banqueBis';

/**
 * Les réglages d'une société : fiche, taux de paie, bilan d'ouverture, organismes sociaux,
 * dossier fiscal (v2), modèles de facture (v2) et Situation (v2).
 */
export type Reglage =
  'societe' | 'taux' | 'ouverture' | 'social' | 'fiscal' | 'modeles' | 'situation';

export type Modification =
  /** Nouvelle fiche : son identifiant est créé à l'enregistrement. */
  | { op: 'ajouter'; collection: Collection; donnees: object }
  /** Remplace toute la fiche (ou la crée avec cet identifiant). */
  | { op: 'remplacer'; collection: Collection; id: string; donnees: object }
  /** Change seulement les champs donnés. */
  | { op: 'modifier'; collection: Collection; id: string; donnees: object }
  | { op: 'supprimer'; collection: Collection; id: string }
  /** Remplace un réglage de la société. */
  | { op: 'regler'; reglage: Reglage; donnees: object };

export const ajouter = (collection: Collection, donnees: object): Modification => ({
  op: 'ajouter',
  collection,
  donnees,
});
export const remplacer = (collection: Collection, id: string, donnees: object): Modification => ({
  op: 'remplacer',
  collection,
  id,
  donnees,
});
export const modifier = (collection: Collection, id: string, donnees: object): Modification => ({
  op: 'modifier',
  collection,
  id,
  donnees,
});
export const supprimer = (collection: Collection, id: string): Modification => ({
  op: 'supprimer',
  collection,
  id,
});
export const regler = (reglage: Reglage, donnees: object): Modification => ({
  op: 'regler',
  reglage,
  donnees,
});

/** Le résultat d'un formulaire : refusé avec un message, ou accepté avec ce qu'il faut enregistrer. */
export type ResultatSaisie =
  | { ok: false; message: string }
  | {
      ok: true;
      modifications: Modification[];
      message: string;
      /** Mise en garde à montrer en plus du message (l'enregistrement est fait). */
      alerte?: string;
    };

/** Un formulaire accepté. */
export type SaisieAcceptee = Extract<ResultatSaisie, { ok: true }>;

/** Message de suppression après confirmation (bouton « Supprimer » des formulaires). */
export const CONFIRMER_SUPPRESSION = 'Confirmer la suppression';
