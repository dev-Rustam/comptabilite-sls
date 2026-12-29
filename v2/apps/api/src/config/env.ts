import { z } from 'zod';

/** Une variable laissée vide (`NOM=`) compte comme absente. */
const facultatif = z
  .string()
  .optional()
  .transform((v) => (v == null || v.trim() === '' ? undefined : v.trim()));

/**
 * Variables d'environnement lues par l'API. Aucun secret n'est écrit dans le
 * dépôt : tout passe par ici, et l'API refuse de démarrer si une valeur manque.
 */
const schemaEnv = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z
    .string({ required_error: 'DATABASE_URL est obligatoire' })
    .regex(/^postgres(ql)?:\/\/.+/, 'DATABASE_URL doit commencer par postgresql://'),
  REDIS_URL: z
    .string({ required_error: 'REDIS_URL est obligatoire' })
    .regex(/^rediss?:\/\/.+/, 'REDIS_URL doit commencer par redis://'),
  /** Secret des sessions, partagé avec le site. Pour en créer un : openssl rand -base64 32 */
  AUTH_SECRET: z
    .string({ required_error: 'AUTH_SECRET est obligatoire (openssl rand -base64 32)' })
    .min(32, 'AUTH_SECRET doit faire 32 caractères au moins (openssl rand -base64 32)'),
  /** Mot de passe de l'administrateur principal (identifiant `admin`), comme en v1. */
  COMPTA_PASSWORD: facultatif,
  /** `0` ferme la création de compte publique. */
  COMPTA_INSCRIPTION: facultatif,
  /** `1` active la double authentification. */
  COMPTA_2FA: facultatif,
  QONTO_LOGIN: facultatif,
  QONTO_SECRET_KEY: facultatif,
  ANTHROPIC_API_KEY: facultatif,
  ANTHROPIC_MODEL: facultatif,
  /**
   * La boîte mail qui envoie les avis du support. Sans elle, le chat marche et aucun mail ne part.
   * Le port 465 (chiffré dès l'ouverture) est celui par défaut.
   */
  COMPTA_MAIL_SERVEUR: facultatif,
  COMPTA_MAIL_PORT: facultatif.pipe(z.coerce.number().int().min(1).max(65535).default(465)),
  COMPTA_MAIL_ADRESSE: facultatif,
  COMPTA_MAIL_MOT_DE_PASSE: facultatif,
  /** Dossier des fichiers déposés, hors du dossier web (`/data` dans le conteneur, comme en v1). */
  COMPTA_DATA: facultatif,
});

export type Environnement = z.infer<typeof schemaEnv>;

/**
 * Lit et vérifie l'environnement. Le message d'erreur nomme les variables en
 * cause sans jamais afficher leur valeur.
 */
export function lireEnv(source: Record<string, string | undefined> = process.env): Environnement {
  const resultat = schemaEnv.safeParse(source);
  if (!resultat.success) {
    const details = resultat.error.issues
      .map((i) => `- ${i.path.join('.') || 'environnement'} : ${i.message}`)
      .join('\n');
    throw new Error(`Configuration invalide :\n${details}`);
  }
  return resultat.data;
}
