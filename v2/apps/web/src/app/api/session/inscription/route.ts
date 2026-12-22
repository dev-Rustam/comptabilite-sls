import { formulaire } from '@/lib/serveur/connexion';
import { json } from '@/lib/serveur/reponses';
import { ouvrirSession } from '@/lib/serveur/session';

/** Création de compte : le compte et sa société sont créés par l'API, qui ouvre aussitôt la session. */
export function POST(requete: Request): Promise<Response> {
  return formulaire(
    requete,
    '/auth/inscription',
    (s) => ({
      nom: s.nom,
      email: s.email,
      societe: s.societe,
      siret: s.siret,
      motDePasse: s.motDePasse,
      motDePasse2: s.motDePasse2,
    }),
    async (r) => {
      if (typeof r.jeton !== 'string') return json(requete, 502, { error: 'api' });
      await ouvrirSession(r.jeton);
      return json(requete, 200, { etape: 'ok', societe: r.societe });
    },
  );
}
