import { notFound, redirect } from 'next/navigation';
import type { Moi } from '@/lib/types';
import { compteConnecte } from './session';

/** Le comptable connecté ; pour tous les autres, la page n'existe pas. */
export async function comptable(): Promise<Moi> {
  const compte = await compteConnecte();
  if (!compte) redirect('/connexion');
  if (compte.moi.role !== 'comptable') notFound();
  return compte.moi;
}
