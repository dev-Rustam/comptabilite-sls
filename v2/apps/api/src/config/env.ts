import { z } from 'zod';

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
