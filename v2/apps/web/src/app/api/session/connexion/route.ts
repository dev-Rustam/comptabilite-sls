import { formulaire } from '@/lib/serveur/connexion';
import { json } from '@/lib/serveur/reponses';
import { garderEtapeCode, oublierEtapeCode, ouvrirSession } from '@/lib/serveur/session';

/**
 * Connexion : le mot de passe est vérifié par l'API (limites d'essais comprises).
 * Si la double authentification est active, l'API demande ensuite le code.
 */
export function POST(requete: Request): Promise<Response> {
  return formulaire(
    requete,
    '/auth/connexion',
    (s) => ({ identifiant: s.identifiant, motDePasse: s.motDePasse }),
    async (r) => {
      if (r.etape === 'code' && typeof r.jeton === 'string') {
        await garderEtapeCode(r.jeton);
        return json(requete, 200, { etape: 'code' });
      }
      if (typeof r.jeton !== 'string') return json(requete, 502, { error: 'api' });
      await oublierEtapeCode();
      await ouvrirSession(r.jeton);
      return json(requete, 200, { etape: 'ok' });
    },
  );
}
