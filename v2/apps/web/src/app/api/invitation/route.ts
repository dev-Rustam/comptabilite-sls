import { auth } from '@/auth';
import { appelApi, envoiApi } from '@/lib/serveur/api';
import { relayerErreur } from '@/lib/serveur/connexion';
import { MESSAGES_SITE, json, lireJson, refusEcriture } from '@/lib/serveur/reponses';

/**
 * Un lien d'invitation. Le jeton arrive dans un en-tête, jamais dans l'adresse.
 * En GET, sans session : ce que propose l'invitation. En POST, avec la session
 * en cours : la personne s'en sert avec son compte.
 */
export const dynamic = 'force-dynamic';

const ENTETE = 'x-invitation';
const jeton = (requete: Request): Record<string, string> => ({
  [ENTETE]: (requete.headers.get(ENTETE) ?? '').slice(0, 200),
});

export async function GET(requete: Request): Promise<Response> {
  try {
    const r = await appelApi('/invitation', { entetes: requete.headers, autres: jeton(requete) });
    return r.ok ? json(requete, 200, await r.json()) : await relayerErreur(requete, r);
  } catch {
    return json(requete, 502, { error: 'api', message: MESSAGES_SITE.api });
  }
}

export async function POST(requete: Request): Promise<Response> {
  const refus = refusEcriture(requete);
  if (refus) return refus;
  const session = await auth();
  if (!session?.jeton)
    return json(requete, 401, { error: 'login', message: MESSAGES_SITE.connexion });
  const saisie = await lireJson(requete);
  try {
    const r = await envoiApi('/invitation/accepter', saisie, {
      jeton: session.jeton,
      entetes: requete.headers,
      autres: jeton(requete),
    });
    return r.ok ? json(requete, 200, await r.json()) : await relayerErreur(requete, r);
  } catch {
    return json(requete, 502, { error: 'api', message: MESSAGES_SITE.api });
  }
}
