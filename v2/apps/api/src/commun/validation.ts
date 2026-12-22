import type { ZodType, ZodTypeDef } from 'zod';
import { ErreurApi } from './erreurs';

/**
 * Vérifie une entrée avec son schéma zod.
 *
 * En cas de refus, l'erreur ne porte qu'un code : le détail technique de zod
 * (en anglais) n'est jamais montré à la personne. Les refus qui méritent une
 * phrase (mot de passe trop court, e-mail déjà pris…) sont écrits à la main,
 * en français, là où ils sont décidés.
 */
export function valider<T>(
  schema: ZodType<T, ZodTypeDef, unknown>,
  valeur: unknown,
  code = 'invalid',
): T {
  const resultat = schema.safeParse(valeur);
  if (!resultat.success) throw new ErreurApi(400, code);
  return resultat.data;
}
