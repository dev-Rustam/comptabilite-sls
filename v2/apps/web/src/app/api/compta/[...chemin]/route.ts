import { auth } from '@/auth';
import { ENTETES_SECURITE, HSTS, enHttps } from '@/lib/securite/csp';
import { ENTETE_ECRITURE, appelApi } from '@/lib/serveur/api';
import { auFilDeLeau, estUnFlux, finDuFlux } from '@/lib/serveur/flux';
import { MESSAGES_SITE, json, lireCorps, refusEcriture } from '@/lib/serveur/reponses';
import { fermerSession, lireVue, oublierVue } from '@/lib/serveur/session';

/**
 * Relais entre le navigateur et l'API.
 *
 * Le navigateur appelle `/api/compta/<route de l'API>`. Le site vérifie que la
 * requête vient bien de ses pages, y ajoute le jeton de la session (que le
 * navigateur ne voit jamais) et l'adresse réelle de la personne, puis laisse
 * l'API décider : c'est elle qui contrôle la session, la société et le fichier
 * demandés à chaque requête.
 *
 * Pendant « Voir comme », c'est le jeton de cette vue qui part. La page dit quel écran elle montre
 * (`X-Compta-Vue`) ; un fichier ouvert dans un onglet ne le dit pas, et suit la vue en cours.
 */
export const dynamic = 'force-dynamic';

/** Ce que le site relaie. Les routes de connexion (`/auth`) ont leurs propres pages. */
const RELAYEES = new Set([
  'moi',
  'securite',
  'comptes',
  'administration',
  'cabinet',
  'societes',
  'fichiers',
  'entreprise',
  'support',
]);

/** Un fichier fait 20 Mo au plus (limite de l'API) ; le reste est bien plus petit. */
const TAILLE_MAX = 20 * 1024 * 1024 + 65_536;

/** En-têtes de la réponse de l'API transmis au navigateur. */
const ENTETES_REPONSE = [
  'content-type',
  'content-disposition',
  'content-security-policy',
  'cache-control',
  'retry-after',
];

async function relais(
  requete: Request,
  contexte: { params: Promise<{ chemin: string[] }> },
): Promise<Response> {
  const { chemin } = await contexte.params;
  const premier = chemin[0] ?? '';
  if (!RELAYEES.has(premier) || chemin.some((s) => !s || s === '.' || s === '..')) {
    return json(requete, 404, { error: 'not_found', message: MESSAGES_SITE.introuvable });
  }

  const ecriture = !['GET', 'HEAD'].includes(requete.method);
  if (ecriture) {
    const refus = refusEcriture(requete);
    if (refus) return refus;
  }

  const session = await auth();
  if (!session?.jeton) {
    return json(requete, 401, { error: 'login', message: MESSAGES_SITE.connexion });
  }

  const ecran = requete.headers.get('x-compta-vue');
  const ouverte = ecran === '-' ? null : await lireVue();
  if (ecran && ecran !== '-' && ecran !== ouverte?.compte)
    return json(requete, 401, { error: 'vue', message: MESSAGES_SITE.vue });

  let corps: Uint8Array | null = null;
  if (ecriture) {
    corps = await lireCorps(requete, TAILLE_MAX);
    if (!corps) {
      return json(requete, 413, { error: 'too_large', message: MESSAGES_SITE.tropGros });
    }
  }

  const autres: Record<string, string> = {};
  if (ecriture) autres[ENTETE_ECRITURE] = requete.headers.get(ENTETE_ECRITURE) ?? '';
  const nom = requete.headers.get('x-filename');
  if (nom) autres['x-filename'] = nom;
  const accepte = requete.headers.get('accept');
  if (accepte) autres.accept = accepte;

  const adresse =
    '/' + chemin.map((s) => encodeURIComponent(s)).join('/') + new URL(requete.url).search;
  let reponse: Response;
  try {
    reponse = await appelApi(adresse, {
      methode: requete.method,
      jeton: ouverte?.jeton ?? session.jeton,
      entetes: requete.headers,
      corps: corps && corps.byteLength ? (corps as BodyInit) : null,
      type: requete.headers.get('content-type') ?? undefined,
      autres,
      signal: estUnFlux(requete) ? finDuFlux(requete) : undefined,
    });
  } catch {
    return json(requete, 502, { error: 'api', message: MESSAGES_SITE.api });
  }

  // session fermée, expirée ou révoquée : le cookie ne sert plus à rien
  if (reponse.status === 401 && ouverte) {
    await oublierVue();
    return json(requete, 401, { error: 'vue', message: MESSAGES_SITE.vue });
  }
  if (reponse.status === 401) {
    await fermerSession();
    return json(requete, 401, { error: 'login', message: MESSAGES_SITE.connexion });
  }

  const entetes = new Headers(ENTETES_SECURITE);
  if (enHttps(requete.headers)) entetes.set('Strict-Transport-Security', HSTS);
  for (const cle of ENTETES_REPONSE) {
    const valeur = reponse.headers.get(cle);
    if (valeur) entetes.set(cle, valeur);
  }
  if (!entetes.has('cache-control')) entetes.set('Cache-Control', 'no-store');
  if (estUnFlux(requete)) auFilDeLeau(entetes);
  return new Response(reponse.body, { status: reponse.status, headers: entetes });
}

export {
  relais as GET,
  relais as POST,
  relais as PUT,
  relais as PATCH,
  relais as DELETE,
  relais as HEAD,
};
