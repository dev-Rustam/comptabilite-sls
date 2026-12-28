import { notFound, redirect } from 'next/navigation';
import { type Moi, estDuCabinet } from '@/lib/types';
import { compteConnecte } from './session';

/** Le comptable connecté, ou un de ses collaborateurs ; pour les autres, la page n'existe pas. */
export async function cabinet(): Promise<Moi> {
  const compte = await compteConnecte();
  if (!compte) redirect('/connexion');
  if (!estDuCabinet(compte.moi)) notFound();
  return compte.moi;
}

/** Le comptable lui-même : ses collaborateurs ne gèrent pas l'équipe. */
export async function comptable(): Promise<Moi> {
  const moi = await cabinet();
  if (moi.role !== 'comptable') notFound();
  return moi;
}
