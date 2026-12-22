/**
 * En-têtes de sécurité du site.
 *
 * Même niveau que la v1 (`SEC_HEADERS` et `CSP_PAGE` de `server.js`), en plus
 * strict sur les scripts : aucun script n'est accepté sans le jeton à usage
 * unique (« nonce ») que Next pose sur les siens à chaque page.
 */

/** La politique de sécurité du contenu d'une page. */
export function politiqueContenu(nonce: string, developpement = false): string {
  return [
    "default-src 'self'",
    // pas de 'unsafe-inline' : seuls les scripts portant le nonce de la page s'exécutent
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${developpement ? " 'unsafe-eval'" : ''}`,
    // les graphiques et les fenêtres posent des styles en ligne (comme en v1)
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${developpement ? ' ws:' : ''}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Politique des réponses qui ne sont pas des pages (JSON) : rien n'y est exécutable. */
export const POLITIQUE_DONNEES = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/** En-têtes posés sur toutes les réponses du site (les mêmes qu'en v1). */
export const ENTETES_SECURITE: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Permitted-Cross-Domain-Policies': 'none',
};

/** Envoyé seulement en HTTPS : le navigateur n'acceptera plus le site en HTTP pendant un an. */
export const HSTS = 'max-age=31536000; includeSubDomains';

/** La requête est-elle arrivée en HTTPS (d'après le proxy de Coolify) ? */
export const enHttps = (entetes: Headers): boolean =>
  (entetes.get('x-forwarded-proto') ?? '').split(',')[0]?.trim() === 'https';
