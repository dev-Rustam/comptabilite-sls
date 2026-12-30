import 'server-only';

/**
 * Les réponses qui restent ouvertes (le support en direct). Sans précaution, le site garderait la
 * sienne avec l'API après le départ de la page, et ne s'arrêterait pas tant qu'il en reste une.
 */
let arret: AbortController | undefined;

/** Dit quand couper un flux : la page est partie, ou le site s'arrête. */
export function finDuFlux(requete: Request): AbortSignal {
  if (!arret) {
    const celui = (arret = new AbortController());
    process.once('SIGTERM', () => celui.abort());
  }
  return AbortSignal.any([requete.signal, arret.signal]);
}

/** Cette demande ouvre-t-elle un flux ? */
export const estUnFlux = (requete: Request): boolean =>
  requete.method === 'GET' && requete.headers.get('accept') === 'text/event-stream';

/**
 * Demande aux proxys de laisser passer chaque message dès qu'il est écrit. Celui de Coolify (Traefik)
 * compresse les réponses, et garde les petits messages en réserve pour cela ; il laisse tranquille une
 * réponse qui annonce déjà son encodage, ici « aucun ». Le second en-tête s'adresse à nginx.
 */
export function auFilDeLeau(entetes: Headers): void {
  entetes.set('Content-Encoding', 'identity');
  entetes.set('X-Accel-Buffering', 'no');
}
