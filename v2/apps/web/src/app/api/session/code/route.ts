import { formulaire } from '@/lib/serveur/connexion';
import { json } from '@/lib/serveur/reponses';
import { lireEtapeCode, oublierEtapeCode, ouvrirSession } from '@/lib/serveur/session';

/** Deuxième étape de la connexion : le code de l'application d'authentification, ou un code de secours. */
export function POST(requete: Request): Promise<Response> {
  return formulaire(
    requete,
    '/auth/code',
    async (s) => ({ jeton: (await lireEtapeCode()) ?? '', code: s.code }),
    async (r) => {
      if (typeof r.jeton !== 'string') return json(requete, 502, { error: 'api' });
      await oublierEtapeCode();
      await ouvrirSession(r.jeton);
      return json(requete, 200, { etape: 'ok' });
    },
  );
}
