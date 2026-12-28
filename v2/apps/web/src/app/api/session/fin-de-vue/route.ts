import { envoiApi } from '@/lib/serveur/api';
import { json, refusEcriture } from '@/lib/serveur/reponses';
import { lireVue, oublierVue } from '@/lib/serveur/session';

/** « Quitter » : l'API ferme la vue, le site oublie son cookie. La session de la personne reste ouverte. */
export async function POST(requete: Request): Promise<Response> {
  const refus = refusEcriture(requete);
  if (refus) return refus;
  const vue = await lireVue();
  if (vue) {
    // même si l'API ne répond pas, le cookie est effacé
    await envoiApi('/auth/deconnexion', {}, { jeton: vue.jeton, entetes: requete.headers }).catch(
      () => undefined,
    );
  }
  await oublierVue();
  return json(requete, 200, { ok: true });
}
