import { ENTETE_ECRITURE, appelApi } from '@/lib/serveur/api';
import { relayerErreur } from '@/lib/serveur/connexion';
import { MESSAGES_SITE, json, lireCorps, refusEcriture } from '@/lib/serveur/reponses';

/**
 * Le dépôt par un lien temporaire. Aucune session ici : le jeton du lien arrive
 * dans un en-tête, et c'est l'API qui dit s'il marche encore. Seules ces deux
 * demandes sont relayées : ouvrir le lien, et envoyer un fichier.
 */
export const dynamic = 'force-dynamic';

const TAILLE_MAX = 20 * 1024 * 1024 + 65_536;
const TRANSMIS = ['x-depot', 'x-depot-saisie', 'x-filename'];

async function relais(requete: Request): Promise<Response> {
  const envoi = requete.method === 'POST';
  let corps: Uint8Array | null = null;
  const autres: Record<string, string> = {};
  for (const cle of TRANSMIS) {
    const valeur = requete.headers.get(cle);
    if (valeur) autres[cle] = valeur.slice(0, 4000);
  }
  if (envoi) {
    const refus = refusEcriture(requete);
    if (refus) return refus;
    autres[ENTETE_ECRITURE] = '1';
    // un lien qui ne marche plus est refusé avant de lire le fichier
    const lien = await ouvrir(requete, autres);
    if (lien) return lien;
    corps = await lireCorps(requete, TAILLE_MAX);
    if (!corps) return json(requete, 413, { error: 'too_large', message: MESSAGES_SITE.tropGros });
  }
  try {
    const reponse = await appelApi('/depot', {
      methode: requete.method,
      entetes: requete.headers,
      corps: corps as BodyInit | null,
      type: envoi ? 'application/octet-stream' : undefined,
      autres,
    });
    if (!reponse.ok) return await relayerErreur(requete, reponse);
    return json(requete, 200, await reponse.json());
  } catch {
    return json(requete, 502, { error: 'api', message: MESSAGES_SITE.api });
  }
}

/** Demande à l'API si le lien marche encore ; rend son refus, ou rien. */
async function ouvrir(requete: Request, autres: Record<string, string>): Promise<Response | null> {
  try {
    const reponse = await appelApi('/depot', { entetes: requete.headers, autres });
    return reponse.ok ? null : await relayerErreur(requete, reponse);
  } catch {
    return json(requete, 502, { error: 'api', message: MESSAGES_SITE.api });
  }
}

export { relais as GET, relais as POST };
