import { notFound } from 'next/navigation';
import type { Moi } from '@/lib/types';
import { exigerCompte, sonCompte } from './session';

/**
 * Le super administrateur connecté, ou une personne de son équipe ; pour tous les autres, la page
 * n'existe pas. Ces pages sont toujours celles de son propre compte, même pendant « Voir comme ».
 */
export async function administration(): Promise<Moi> {
  const moi = await exigerCompte(sonCompte);
  if (moi.role !== 'superadmin' && moi.role !== 'aide') notFound();
  return moi;
}

/** Le super administrateur lui-même : son équipe n'y entre pas. */
export async function superAdmin(): Promise<Moi> {
  const moi = await administration();
  if (moi.role !== 'superadmin') notFound();
  return moi;
}
