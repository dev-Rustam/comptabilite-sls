import { getToken } from 'next-auth/jwt';
import { type NextRequest, NextResponse } from 'next/server';
import { COOKIE_SESSION } from './auth.config';
import { HSTS, enHttps, politiqueContenu } from './lib/securite/csp';

/**
 * Garde d'entrée du site, appliqué à chaque page :
 *
 * 1. une politique de sécurité du contenu avec un nonce neuf, que Next reprend
 *    sur ses propres scripts ;
 * 2. sans session, retour à la page de connexion.
 *
 * Ce garde ne fait que lire le cookie chiffré d'Auth.js. La vraie vérification
 * (session encore ouverte, droit d'ouvrir cette société) est faite par l'API à
 * chaque requête : voir `lib/serveur/session.ts` et le relais `/api/compta`.
 */

/** Pages ouvertes sans session. */
const PUBLIQUES = new Set(['/connexion', '/inscription', '/depot', '/invitation', '/ouvrir']);

async function sessionPresente(requete: NextRequest): Promise<boolean> {
  const contenu = await getToken({
    req: requete,
    secret: process.env.AUTH_SECRET,
    cookieName: COOKIE_SESSION,
    salt: COOKIE_SESSION,
  }).catch(() => null);
  return typeof contenu?.jeton === 'string';
}

export default async function garde(requete: NextRequest): Promise<NextResponse> {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const politique = politiqueContenu(nonce, process.env.NODE_ENV !== 'production');
  const https = enHttps(requete.headers);

  const proteger = (reponse: NextResponse): NextResponse => {
    reponse.headers.set('Content-Security-Policy', politique);
    if (https) reponse.headers.set('Strict-Transport-Security', HSTS);
    return reponse;
  };

  if (!PUBLIQUES.has(requete.nextUrl.pathname) && !(await sessionPresente(requete))) {
    const connexion = requete.nextUrl.clone();
    connexion.pathname = '/connexion';
    connexion.search = '';
    return proteger(NextResponse.redirect(connexion));
  }

  // Next lit le nonce dans l'en-tête de la requête et le pose sur ses scripts
  const entetes = new Headers(requete.headers);
  entetes.set('x-nonce', nonce);
  entetes.set('Content-Security-Policy', politique);
  return proteger(NextResponse.next({ request: { headers: entetes } }));
}

export const config = {
  matcher: [
    {
      // tout sauf les routes `/api` (elles se protègent elles-mêmes), les fichiers de Next et la surveillance
      source: '/((?!api/|_next/static|_next/image|health|favicon.ico|robots.txt).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
