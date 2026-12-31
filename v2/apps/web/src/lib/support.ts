import type { StatutSupport } from '@compta/engine';
import { type NomRole, ONGLETS, ONGLET_SITUATION } from './types';

/** Les liaisons en direct : celle d'« Aide », et celle de l'onglet « Support ». */
export const DIRECT_AIDE = '/support/direct';
export const DIRECT_SUPPORT = '/administration/support/direct';

/** Un message qui vient d'arriver, à annoncer. */
export interface MessageArrive {
  conversation: string;
  /** Qui l'a écrit ; vide quand il n'y a pas de nom à montrer. */
  nom: string;
  extrait: string;
  creeLe: string;
}

/** Le petit chiffre (`GET /support/nouveau`, `GET /administration/support/nouveau`). */
export interface NouveauSupport {
  nombre: number;
  /** Le dernier message pas encore lu ; `null` : tout a été lu. */
  dernier: MessageArrive | null;
}

/** Une capture ou un PDF joint à un message du support. */
export interface JointVu {
  id: string;
  nom: string;
  taille: number;
}

export interface MessageVu {
  id: string;
  duSupport: boolean;
  automatique: boolean;
  /** Qui l'a écrit ; vide quand il n'y a pas de nom à montrer. */
  nom: string;
  texte: string;
  creeLe: string;
  joint: JointVu | null;
}

/** Une conversation, vue par celui qui a posé la question (`GET /support/conversations/:id`). */
export interface ConversationVue {
  id: string;
  statut: StatutSupport;
  messages: MessageVu[];
}

/** Ce que montre « Aide » à l'ouverture (`GET /support`). */
export interface AccueilSupport {
  /** Quelqu'un répond en ce moment. */
  ouvert: boolean;
  /** « du lundi au vendredi, de 9 h à 18 h ». */
  horaires: string;
  conversations: {
    id: string;
    statut: StatutSupport;
    extrait: string;
    dernierLe: string;
    nonLus: number;
  }[];
}

/** Une ligne de l'onglet « Support » (`GET /administration/support`). */
export interface LigneSupport {
  id: string;
  statut: StatutSupport;
  extrait: string;
  dernierLe: string;
  /** Depuis quand la personne attend ; vide : elle n'attend rien. */
  attendLe: string;
  auteur: { id: string; nom: string; role: NomRole };
  societe: { id: string; nom: string } | null;
  prisPar: { id: string; nom: string; moi: boolean } | null;
}

export interface ListeSupport {
  nombres: Record<StatutSupport, number>;
  conversations: LigneSupport[];
}

/** Une conversation vue par le support (`GET /administration/support/:id`). */
export interface ConversationDuSupport extends LigneSupport {
  page: string;
  auteur: LigneSupport['auteur'] & { login: string };
  messages: MessageVu[];
}

/** Les réglages du support (`GET /administration/support/reglages`). */
export interface ReglagesSupport {
  horaires: { jours: number[]; de: string; a: string };
  absent: boolean;
  message: string;
  adresses: string[];
  site: string;
  /** L'adresse qui envoie ; vide : aucun mail ne part. */
  expediteur: string;
  /** Les variables à remplir sur le serveur pour que les mails partent. */
  manquantes: string[];
  destinataires: string[];
  panne: { le: string; message: string } | null;
}

/** Le nom de la page d'où la personne écrit : « Ventes », « Mes clients » ; vide si on ne sait pas. */
export function nomPage(page: string): string {
  const [, espace = '', , onglet = ''] = page.split('/');
  if (espace === 'cabinet') return 'Mes clients';
  if (espace !== 's') return '';
  const autres: Record<string, string> = {
    bulletins: 'Bulletins',
    compte: 'Mon compte',
    connexions: 'Accueil',
  };
  return [...ONGLETS, ONGLET_SITUATION].find(([o]) => o === onglet)?.[1] ?? autres[onglet] ?? '';
}

const PARIS = 'Europe/Paris';
const jour = (d: Date): string => d.toLocaleDateString('fr-CA', { timeZone: PARIS });

/** « 5 min », « 2 h », « 3 jours » : le temps passé depuis une date. */
export function duree(iso: string, maintenant: Date): string {
  const minutes = Math.max(0, Math.floor((maintenant.getTime() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'moins d’une minute';
  if (minutes < 60) return `${minutes} min`;
  const heures = Math.floor(minutes / 60);
  if (heures < 24) return `${heures} h`;
  const jours = Math.floor(heures / 24);
  return `${jours} jour${jours > 1 ? 's' : ''}`;
}

/** L'heure d'un message, à Paris : « 14:32 ». */
export const heure = (iso: string): string =>
  new Date(iso).toLocaleTimeString('fr-FR', {
    timeZone: PARIS,
    hour: '2-digit',
    minute: '2-digit',
  });

/** Le jour d'un message : « Aujourd’hui », « Hier », « lundi 28 décembre ». */
export function jourDuMessage(iso: string, maintenant: Date): string {
  const d = new Date(iso);
  if (jour(d) === jour(maintenant)) return 'Aujourd’hui';
  if (jour(d) === jour(new Date(maintenant.getTime() - 86_400_000))) return 'Hier';
  return d.toLocaleDateString('fr-FR', {
    timeZone: PARIS,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(jour(d).slice(0, 4) === jour(maintenant).slice(0, 4) ? {} : { year: 'numeric' }),
  });
}

/** Dans une liste : l'heure pour aujourd'hui, sinon le jour (« 28 déc. »). */
export function quand(iso: string, maintenant: Date): string {
  const d = new Date(iso);
  return jour(d) === jour(maintenant)
    ? heure(iso)
    : d.toLocaleDateString('fr-FR', { timeZone: PARIS, day: 'numeric', month: 'short' });
}

/** Ce que le navigateur sait afficher dans la page ; le reste (PDF, photo HEIC) s'ouvre à part. */
export const estImage = (id: string): boolean => /\.(png|jpe?g|webp|gif)$/.test(id);
