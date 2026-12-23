import { notFound, redirect } from 'next/navigation';
import type { Moi } from '@/lib/types';
import { compteConnecte } from './session';

/** Le super administrateur connecté ; pour tous les autres, la page n'existe pas. */
export async function superAdmin(): Promise<Moi> {
  const compte = await compteConnecte();
  if (!compte) redirect('/connexion');
  if (compte.moi.role !== 'superadmin') notFound();
  return compte.moi;
}
