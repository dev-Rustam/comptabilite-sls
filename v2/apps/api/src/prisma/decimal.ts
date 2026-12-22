import { Prisma } from '@prisma/client';

/**
 * Passage entre les nombres du moteur de calcul et les décimaux exacts de la base.
 *
 * Attention : donné tel quel à Prisma, un nombre JavaScript est arrondi à
 * 15 chiffres significatifs (0,30000000000000004 devient 0,3). Pour stocker
 * exactement ce que la v1 avait en mémoire, tout nombre passe par `versDecimal`.
 */

/** Nombre → décimal exact. Vide, ou valeur impossible à écrire (NaN, infini) → NULL, comme le JSON de la v1. */
export function versDecimal(n: number | null | undefined): Prisma.Decimal | null {
  if (n == null || !Number.isFinite(n)) return null;
  return new Prisma.Decimal(String(n));
}

/** Décimal de la base → nombre pour le calcul. NULL reste vide. */
export function versNombre(d: Prisma.Decimal | null | undefined): number | null {
  return d == null ? null : d.toNumber();
}

/** Liste de nombres → liste de décimaux exacts (les valeurs impossibles sont retirées). */
export function versDecimaux(liste: readonly number[] | null | undefined): Prisma.Decimal[] {
  return (liste ?? []).flatMap((n) => versDecimal(n) ?? []);
}
