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
    /** Son accès est suspendu. */
    bloque: boolean;
    /** Sous-compte : le client qui l'a ouvert, et qui choisit ce qu'il ouvre. */
    donnePar?: string;
  }[];
  invitations: Invitation[];
}

export interface Cabinet {
  clients: ClientCabinet[];
  /** Les invitations sans dossier : le client reliera le sien. */
  invitations: Invitation[];
}

/** Une invitation pour l'équipe : ce qu'elle ouvrira est déjà choisi. */
export type InvitationEquipe = Invitation & { droits: Droits };

/** Une personne d'une équipe : collaborateur d'un comptable, ou sous-compte d'un client. */
export interface Membre {
  id: string;
  login: string;
  nom: string;
  derniere: string;
  bloque: boolean;
  droits: Droits;
}

/** L'équipe d'un comptable (`GET /cabinet/equipe`). */
export interface Equipe {
  membres: (Membre & { clients: string[] })[];
  invitations: InvitationEquipe[];
}

/** L'équipe d'un client (`GET /societes/:societeId/sous-comptes`). */
export interface SousComptes {
  comptes: Membre[];
  invitations: InvitationEquipe[];
  /** Le plus que le client peut donner : ce qu'il ouvre lui-même. */
  plafond: Droits;
}

/** Ce qui demande un geste chez un client. */
export interface EtatClient {
  annee: number;
  /** `null` : pas ouverte à ce collaborateur. */
  tva: { titre: string; montant: number; echeance: string } | null;
  /** `situation` : pour un comptable qui ne travaille que dans Banque bis. */
  points: (Pick<Controle, 'lvl' | 'txt' | 'n'> & { go: Controle['go'] | 'situation' })[];
}

/** Ce que voit la personne qui ouvre un lien d'invitation. */
export interface AccueilInvitation {
  role: NomRole;
  nom: string;
  /** La personne qui invite. */
  comptable: string;
  /** Un client invite quelqu'un de son entreprise. */
  sousCompte: boolean;
  /** La société à ouvrir ; vide : la personne indique la sienne. */
  societe: string;
  expireLe: string;
}
