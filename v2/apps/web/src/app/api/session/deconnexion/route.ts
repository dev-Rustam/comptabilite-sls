import { auth } from '@/auth';
import { envoiApi } from '@/lib/serveur/api';
import { json, refusEcriture } from '@/lib/serveur/reponses';
import { fermerSession } from '@/lib/serveur/session';

/** Déconnexion : l'API ferme la session, puis le site efface son cookie. */
export async function POST(requete: Request): Promise<Response> {
  const refus = refusEcriture(requete);
  if (refus) return refus;
  const session = await auth();
  if (session?.jeton) {
    // même si l'API ne répond pas, le cookie est effacé
    await envoiApi(
      '/auth/deconnexion',
      {},
      { jeton: session.jeton, entetes: requete.headers },
    ).catch(() => undefined);
  }
  await fermerSession();
  return json(requete, 200, { ok: true });
}
