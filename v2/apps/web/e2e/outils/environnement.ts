import os from 'node:os';
import path from 'node:path';

/**
 * Réglages des parcours de bout en bout. Les serveurs lancés pour ces parcours
 * ont leurs propres ports, leur propre schéma PostgreSQL, leur propre base
 * Redis et leur propre dossier de fichiers, tous remis à zéro au début de
 * chaque passage (apps/api/scripts/table-rase-parcours.mjs) : ni la base de
 * développement ni une installation ne sont touchées.
 *
 * Toutes les valeurs écrites ici sont inventées pour les tests : ce ne sont pas des secrets.
 */
export const PORT_SITE = 3200;
export const PORT_API = 3201;
export const ADRESSE_SITE = `http://localhost:${PORT_SITE}`;
export const ADRESSE_API = `http://localhost:${PORT_API}`;

/**
 * Le même logiciel, sur les mêmes données, mais avec le code à la connexion allumé (`COMPTA_2FA=1`) :
 * les comptes qui voient plusieurs dossiers doivent alors l'installer avant tout le reste.
 */
export const PORT_SITE_CODE = 3202;
export const PORT_API_CODE = 3203;
export const ADRESSE_SITE_CODE = `http://localhost:${PORT_SITE_CODE}`;
export const ADRESSE_API_CODE = `http://localhost:${PORT_API_CODE}`;

/** Mot de passe de l'administrateur principal pendant les parcours (identifiant vide). */
export const MOT_DE_PASSE_ADMIN = 'administrateur-des-parcours';

/** La base indiquée par DATABASE_URL, dans un schéma à part nommé `parcours`. */
function adresseBase(): string {
  const url = new URL(
    process.env.DATABASE_URL ?? 'postgresql://compta:compta@localhost:5432/compta',
  );
  url.searchParams.set('schema', 'parcours');
  return url.toString();
}

/** Le Redis indiqué par REDIS_URL, dans sa base n° 13 (les tests de l'API prennent la n° 15). */
export function adresseRedis(): string {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  url.pathname = '/13';
  return url.toString();
}

/** Ce que reçoit l'API lancée pour les parcours. */
export const ENVIRONNEMENT_API: Record<string, string> = {
  NODE_ENV: 'production',
  PORT: String(PORT_API),
  DATABASE_URL: adresseBase(),
  REDIS_URL: adresseRedis(),
  AUTH_SECRET: 'secret-invente-pour-les-parcours-0123456789',
  COMPTA_PASSWORD: MOT_DE_PASSE_ADMIN,
  COMPTA_INSCRIPTION: '1',
  COMPTA_2FA: '0',
  COMPTA_DATA: path.join(os.tmpdir(), 'ma-compta-parcours'),
  // ni banque, ni IA, ni mail pendant les parcours, quoi que règle la machine
  QONTO_LOGIN: '',
  QONTO_SECRET_KEY: '',
  ANTHROPIC_API_KEY: '',
  ANTHROPIC_MODEL: '',
  COMPTA_MAIL_SERVEUR: '',
  COMPTA_MAIL_PORT: '',
  COMPTA_MAIL_ADRESSE: '',
  COMPTA_MAIL_MOT_DE_PASSE: '',
};

/** Ce que reçoit le site lancé pour les parcours. */
export const ENVIRONNEMENT_SITE: Record<string, string> = {
  NODE_ENV: 'production',
  NEXT_TELEMETRY_DISABLED: '1',
  PORT: String(PORT_SITE),
  HOSTNAME: 'localhost',
  AUTH_SECRET: ENVIRONNEMENT_API.AUTH_SECRET ?? '',
  API_URL: ADRESSE_API,
};

export const ENVIRONNEMENT_API_CODE: Record<string, string> = {
  ...ENVIRONNEMENT_API,
  PORT: String(PORT_API_CODE),
  COMPTA_2FA: '1',
};
export const ENVIRONNEMENT_SITE_CODE: Record<string, string> = {
  ...ENVIRONNEMENT_SITE,
  PORT: String(PORT_SITE_CODE),
  API_URL: ADRESSE_API_CODE,
};
