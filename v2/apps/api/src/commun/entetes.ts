import type { NextFunction, Request, Response } from 'express';

/** En-têtes de sécurité envoyés avec chaque réponse (ceux de la v1). */
export const ENTETES_SECURITE: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Permitted-Cross-Domain-Policies': 'none',
};

/** Une réponse de l'API n'est jamais une page : rien ne s'y charge, rien ne l'encadre. */
export const CSP_API =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const HSTS = 'max-age=31536000; includeSubDomains';

/** Pose les en-têtes de sécurité ; par défaut, rien n'est gardé en cache. */
export function entetesSecurite(requete: Request, reponse: Response, suite: NextFunction): void {
  for (const [nom, valeur] of Object.entries(ENTETES_SECURITE)) reponse.setHeader(nom, valeur);
  reponse.setHeader('Content-Security-Policy', CSP_API);
  reponse.setHeader('Cache-Control', 'no-store');
  if (requete.headers['x-forwarded-proto'] === 'https') {
    reponse.setHeader('Strict-Transport-Security', HSTS);
  }
  suite();
}
