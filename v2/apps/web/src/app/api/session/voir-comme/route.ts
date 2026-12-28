import { auth } from '@/auth';
import { envoiApi } from '@/lib/serveur/api';
import { relayerErreur } from '@/lib/serveur/connexion';
import { MESSAGES_SITE, json, lireJson, refusEcriture } from '@/lib/serveur/reponses';
import { garderVue } from '@/lib/serveur/session';

/**
 * « Voir comme » : l'API ouvre une vue en lecture seule sur l'écran d'un compte. Son jeton va dans
 * un cookie protégé : le navigateur ne le voit pas. La personne garde sa propre session.
 */
export async function POST(requete: Request): Promise<Response> {
  const refus = refusEcriture(requete);
  if (refus) return refus;
  const session = await auth();
  if (!session?.jeton)
    return json(requete, 401, { error: 'login', message: MESSAGES_SITE.connexion });
  const { compte } = ((await lireJson(requete)) ?? {}) as { compte?: unknown };
  try {
    const r = await envoiApi(
      '/auth/voir-comme',
      { compte },
      { jeton: session.jeton, entetes: requete.headers },
    );
    if (!r.ok) return await relayerErreur(requete, r);
    const { jeton } = (await r.json()) as { jeton: string };
    await garderVue({ compte: String(compte), jeton });
    return json(requete, 200, { ok: true });
  } catch {
    return json(requete, 502, { error: 'api', message: MESSAGES_SITE.api });
  }
}
