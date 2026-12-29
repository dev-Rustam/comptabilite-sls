import 'server-only';
import { ENTETES_SECURITE, HSTS, POLITIQUE_DONNEES, enHttps } from '../securite/csp';
import { ENTETE_ECRITURE } from './api';

/** En-têtes des réponses JSON du site : jamais gardées en cache, rien d'exécutable. */
export function entetesDonnees(requete: Request): Record<string, string> {
  return {
    ...ENTETES_SECURITE,
    'Content-Security-Policy': POLITIQUE_DONNEES,
    'Cache-Control': 'no-store',
    ...(enHttps(requete.headers) ? { 'Strict-Transport-Security': HSTS } : {}),
  };
}

/** Réponse JSON. */
export function json(
  requete: Request,
  statut: number,
  corps: unknown,
  autres: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: {
      ...entetesDonnees(requete),
      'Content-Type': 'application/json; charset=utf-8',
      ...autres,
    },
  });
}

export const MESSAGES_SITE = {
  interdit: 'Requête refusée',
  connexion: 'Ta session a expiré : reconnecte-toi.',
  api: 'Le serveur ne répond pas. Réessaie dans un instant.',
  tropGros: 'Fichier trop lourd (20 Mo maximum).',
  introuvable: 'Introuvable',
  vue: 'Cet écran s’est refermé : tu es de retour sur ton propre compte.',
} as const;

/**
 * Protection contre les écritures lancées depuis un autre site (CSRF), en
 * trois contrôles indépendants :
 *
 * - l'en-tête `X-Compta: 1`, qu'une page d'un autre site ne peut pas envoyer
 *   (règle de la v1, vérifiée une seconde fois par l'API) ;
 * - `Sec-Fetch-Site`, quand le navigateur l'envoie : la requête doit venir du site ;
 * - `Origin`, quand il est là : il doit être l'adresse du site.
 *
 * Le cookie de session est en plus `SameSite=Strict` : le navigateur ne
 * l'envoie pas avec une requête venue d'ailleurs.
 */
export function refusEcriture(requete: Request): Response | null {
  const e = requete.headers;
  const refus = (): Response =>
    json(requete, 403, { error: 'forbidden', message: MESSAGES_SITE.interdit });
  if (e.get(ENTETE_ECRITURE) !== '1') return refus();
  const provenance = e.get('sec-fetch-site');
  if (provenance && provenance !== 'same-origin') return refus();
  const origine = e.get('origin');
  if (origine) {
    const hote = (e.get('x-forwarded-host') ?? e.get('host') ?? '').split(',')[0]?.trim();
    if (!hote || !URL.canParse(origine) || new URL(origine).host !== hote) return refus();
  }
  return null;
}

/** Lit un petit corps JSON (formulaires de connexion) ; `null` s'il est trop gros ou illisible. */
export async function lireJson(requete: Request, limite = 8192): Promise<unknown> {
  const octets = await lireCorps(requete, limite);
  if (!octets) return null;
  try {
    return JSON.parse(new TextDecoder().decode(octets)) as unknown;
  } catch {
    return null;
  }
}

/** Lit le corps d'une requête sans jamais dépasser `limite` octets ; `null` au-delà. */
export async function lireCorps(requete: Request, limite: number): Promise<Uint8Array | null> {
  const annonce = Number(requete.headers.get('content-length') ?? 0);
  if (annonce > limite) return null;
  if (!requete.body) return new Uint8Array(0);
  const lecteur = requete.body.getReader();
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > limite) {
      await lecteur.cancel();
      return null;
    }
    morceaux.push(value);
  }
  const tout = new Uint8Array(taille);
  let position = 0;
  for (const m of morceaux) {
    tout.set(m, position);
    position += m.byteLength;
  }
  return tout;
}
