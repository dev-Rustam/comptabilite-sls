import type { Controle, Droits } from '@compta/engine';
import type { NomRole } from './types';

/** Une invitation pas encore utilisée. */
export interface Invitation {
  id: string;
  nom: string;
  creeLe: string;
  expireLe: string;
}

/** Un client dans la liste de son comptable (`GET /cabinet`). */
export interface ClientCabinet {
  id: string;
  nom: string;
  siret: string;
  ville: string;
  /** Faux : il ouvre le dossier sans en être le comptable. */
  titulaire: boolean;
  comptes: {
    id: string;
    login: string;
    nom: string;
    derniere: string;
    /** `null` : il ouvre tous les onglets. */
    droits: Droits | null;
  }[];
  invitations: Invitation[];
}

export interface Cabinet {
  clients: ClientCabinet[];
  /** Les invitations sans dossier : le client reliera le sien. */
  invitations: Invitation[];
}

/** Ce qui demande un geste chez un client. */
export interface EtatClient {
  annee: number;
  tva: { titre: string; montant: number; echeance: string };
  points: Pick<Controle, 'lvl' | 'txt' | 'go' | 'n'>[];
}

/** Ce que voit la personne qui ouvre un lien d'invitation. */
export interface AccueilInvitation {
  role: NomRole;
  nom: string;
  comptable: string;
  /** La société à ouvrir ; vide : la personne indique la sienne. */
  societe: string;
  expireLe: string;
}
