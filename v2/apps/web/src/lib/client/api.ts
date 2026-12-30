import type { JointVu } from '@/lib/support';

/**
 * Appels du navigateur vers le site, qui relaie à l'API (`/api/compta/…`).
 * Le navigateur ne connaît ni l'adresse de l'API ni le jeton de la session.
 */

/** En-tête exigé sur toute écriture : une page d'un autre site ne peut pas l'envoyer (anti-CSRF). */
const ENTETES_ECRITURE = { 'X-Compta': '1' } as const;

export class ErreurApi extends Error {
  constructor(
    /** Code HTTP ; 0 si le serveur n'a pas répondu du tout. */
    readonly statut: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const MESSAGES_APPEL = {
  injoignable: 'Serveur injoignable',
  session: 'Ta session a expiré : reconnecte-toi.',
} as const;

/** Repère du bandeau « Tu vois l'écran de… » : le compte que montre cette page. */
export const REPERE_VUE = 'data-vue';

/**
 * Chaque demande dit pour quel écran elle est faite. Une page restée ouverte sur « Voir comme » ne
 * peut donc pas agir avec le compte de la personne qui regardait, ni l'inverse.
 */
const enteteVue = (): Record<string, string> => ({
  'X-Compta-Vue': document.querySelector(`[${REPERE_VUE}]`)?.getAttribute(REPERE_VUE) ?? '-',
});

const base = (chemin: string): string => '/api/compta' + chemin;

const LISIBLE = '/lisible';

/**
 * Adresse pour regarder un fichier déposé (justificatif, document) : il s'ouvre
 * dans un nouvel onglet. Une facture électronique (XML) s'ouvre en version lisible.
 */
export const adresseFichier = (id: string): string =>
  base('/fichiers/' + encodeURIComponent(id)) + (/\.xml$/i.test(id) ? LISIBLE : '');

/** L'adresse du fichier XML d'origine quand on montre sa version lisible ; vide sinon. */
export const adresseOrigine = (adresse: string): string =>
  adresse.endsWith(LISIBLE) ? adresse.slice(0, -LISIBLE.length) : '';

/** Adresse d'une route de l'API pour une société. */
export const cheminSociete = (societeId: string, suite: string): string =>
  `/societes/${encodeURIComponent(societeId)}${suite}`;

/** L'adresse complète d'une route d'une société, pour ouvrir ou lire un document préparé par l'API. */
export const adresseSociete = (societeId: string, suite: string): string =>
  base(cheminSociete(societeId, suite));

async function echec(reponse: Response): Promise<ErreurApi> {
  const corps = (await reponse.json().catch(() => ({}))) as { error?: unknown; message?: unknown };
  const code = typeof corps.error === 'string' ? corps.error : 'server';
  const message =
    typeof corps.message === 'string' && corps.message
      ? corps.message
      : `le serveur a répondu ${reponse.status}`;
  if (reponse.status === 401 && code === 'login') {
    // session fermée ou expirée : retour à la page de connexion
    window.location.assign('/connexion');
    return new ErreurApi(401, code, MESSAGES_APPEL.session);
  }
  // « Voir comme » s'est refermé : retour à son propre compte
  if (reponse.status === 401 && code === 'vue') window.location.assign('/admin');
  return new ErreurApi(reponse.status, code, message);
}

async function requete(adresse: string, init: RequestInit): Promise<Response> {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: { ...enteteVue(), ...(init.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new ErreurApi(0, 'unavailable', MESSAGES_APPEL.injoignable);
  }
  if (!reponse.ok) throw await echec(reponse);
  return reponse;
}

export interface OptionsAppel {
  methode?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  corps?: unknown;
}

/** Appelle une route de l'API et rend sa réponse JSON. */
export async function appel<T>(chemin: string, options: OptionsAppel = {}): Promise<T> {
  const methode = options.methode ?? (options.corps === undefined ? 'GET' : 'POST');
  const ecriture = methode !== 'GET';
  const reponse = await requete(base(chemin), {
    method: methode,
    headers: {
      Accept: 'application/json',
      ...(ecriture ? { ...ENTETES_ECRITURE, 'Content-Type': 'application/json' } : {}),
    },
    body: ecriture ? JSON.stringify(options.corps ?? {}) : undefined,
  });
  return (await reponse.json()) as T;
}

/** Ouvre un flux : la réponse reste ouverte, et l'API y écrit au fil de l'eau. */
export async function ouvrirFlux(
  chemin: string,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const reponse = await requete(base(chemin), { headers: { Accept: 'text/event-stream' }, signal });
  if (!reponse.body) throw new ErreurApi(0, 'unavailable', MESSAGES_APPEL.injoignable);
  return reponse.body;
}

/** Envoie du JSON à une route du site lui-même (hors du relais vers l'API). */
async function envoyer<T>(
  adresse: string,
  corps: unknown,
  entetes: Record<string, string> = {},
): Promise<T> {
  const reponse = await requete(adresse, {
    method: 'POST',
    headers: {
      ...ENTETES_ECRITURE,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...entetes,
    },
    body: JSON.stringify(corps),
  });
  return (await reponse.json()) as T;
}

/** Appelle une des routes de session du site (connexion, code, inscription, déconnexion). */
export const appelSession = <T>(nom: string, corps: unknown = {}): Promise<T> =>
  envoyer<T>('/api/session/' + nom, corps);

// ── lien d'invitation : le jeton voyage dans un en-tête, jamais dans l'adresse ──

const enteteInvitation = (jeton: string): Record<string, string> => ({ 'X-Invitation': jeton });

/** Ce que propose une invitation. */
export async function lireInvitation<T>(jeton: string): Promise<T> {
  const reponse = await requete('/api/invitation', { headers: enteteInvitation(jeton) });
  return (await reponse.json()) as T;
}

/** Crée le compte de la personne invitée, et la connecte. */
export const compteInvite = (jeton: string, saisie: unknown): Promise<{ societe: string }> =>
  envoyer('/api/session/invitation', saisie, enteteInvitation(jeton));

/** Se sert de l'invitation avec le compte connecté. */
export const accepterInvitation = (
  jeton: string,
  societeId: string,
): Promise<{ societe: string }> =>
  envoyer('/api/invitation', { societeId }, enteteInvitation(jeton));

export interface FichierEnvoye {
  id: string;
  url: string;
  sizeBytes: number;
}

async function deposer<T>(chemin: string, fichier: File): Promise<T> {
  const reponse = await requete(base(chemin), {
    method: 'POST',
    headers: {
      ...ENTETES_ECRITURE,
      'Content-Type': fichier.type || 'application/octet-stream',
      'X-Filename': encodeURIComponent(fichier.name || 'fichier'),
    },
    body: fichier,
  });
  return (await reponse.json()) as T;
}

/** Envoie un fichier dans une société (20 Mo au plus) ; l'API en vérifie le contenu. */
export const envoyerFichier = (societeId: string, fichier: File): Promise<FichierEnvoye> =>
  deposer(cheminSociete(societeId, '/fichiers'), fichier);

/** Envoie une capture pour le support, avant le message qui la portera. */
export const envoyerJoint = (fichier: File): Promise<JointVu> =>
  deposer('/support/fichiers', fichier);

/** Adresse d'une capture du support. */
export const adresseJoint = (id: string): string =>
  base('/support/fichiers/' + encodeURIComponent(id));

/** Envoie des octets bruts à une route (relevé bancaire en PDF) et rend la réponse JSON. */
export async function envoyerOctets<T>(chemin: string, fichier: Blob, type: string): Promise<T> {
  const reponse = await requete(base(chemin), {
    method: 'POST',
    headers: { ...ENTETES_ECRITURE, 'Content-Type': type, Accept: 'application/json' },
    body: fichier,
  });
  return (await reponse.json()) as T;
}

/** Nom du fichier annoncé par le serveur (`Content-Disposition`). */
export function nomAnnonce(entete: string | null): string {
  if (!entete) return '';
  const etoile = /filename\*=UTF-8''([^;]+)/i.exec(entete)?.[1];
  if (etoile) {
    try {
      return decodeURIComponent(etoile);
    } catch {
      return etoile;
    }
  }
  return /filename="?([^";]+)"?/i.exec(entete)?.[1] ?? '';
}

/** Propose à l'enregistrement des octets déjà en mémoire. */
export function enregistrerSous(nom: string, contenu: Blob): void {
  const adresse = URL.createObjectURL(contenu);
  const lien = document.createElement('a');
  lien.href = adresse;
  lien.download = nom;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 5000);
}

/** Télécharge un document préparé par l'API (PDF, CSV, zip…). */
export async function telecharger(chemin: string, nomParDefaut: string): Promise<void> {
  const reponse = await requete(base(chemin), { method: 'GET' });
  const nom = nomAnnonce(reponse.headers.get('content-disposition')) || nomParDefaut;
  enregistrerSous(nom, await reponse.blob());
}
