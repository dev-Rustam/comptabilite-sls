import 'server-only';
import { envoiApi } from './api';
import { MESSAGES_SITE, json, lireJson, refusEcriture } from './reponses';

/** Réponse d'erreur de l'API, telle quelle (code, message, délai avant de réessayer). */
export async function relayerErreur(requete: Request, reponse: Response): Promise<Response> {
  const corps = (await reponse.json().catch(() => ({}))) as { error?: unknown; message?: unknown };
  const attente = reponse.headers.get('retry-after');
  return json(
    requete,
    reponse.status,
    {
      error: typeof corps.error === 'string' ? corps.error : 'server',
      message: typeof corps.message === 'string' ? corps.message : MESSAGES_SITE.api,
    },
    attente ? { 'Retry-After': attente } : {},
  );
}

/**
 * Trame commune des formulaires de connexion : contrôle anti-CSRF, lecture du
 * formulaire, appel de l'API, puis `suite` si l'API a accepté.
 */
export async function formulaire(
  requete: Request,
  chemin: string,
  corps: (saisie: Record<string, unknown>) => unknown,
  suite: (resultat: Record<string, unknown>) => Promise<Response>,
  /** En-têtes à transmettre à l'API en plus. */
  autres: Record<string, string> = {},
): Promise<Response> {
  const refus = refusEcriture(requete);
  if (refus) return refus;
  const saisie = await lireJson(requete);
  if (!saisie || typeof saisie !== 'object' || Array.isArray(saisie)) {
    return json(requete, 400, { error: 'bad_request', message: 'Formulaire illisible' });
  }
  let reponse: Response;
  try {
    reponse = await envoiApi(chemin, await corps(saisie as Record<string, unknown>), {
      entetes: requete.headers,
      autres,
    });
  } catch {
    return json(requete, 502, { error: 'api', message: MESSAGES_SITE.api });
  }
  if (!reponse.ok) return relayerErreur(requete, reponse);
  return suite((await reponse.json()) as Record<string, unknown>);
}
