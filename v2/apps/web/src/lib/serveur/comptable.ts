import { notFound } from 'next/navigation';
import { type Moi, estDuCabinet } from '@/lib/types';
import { compteConnecte, exigerCompte } from './session';

/** Le comptable connecté, ou un de ses collaborateurs ; pour les autres, la page n'existe pas. */
export async function cabinet(): Promise<Moi> {
  const moi = await exigerCompte(compteConnecte);
  if (!estDuCabinet(moi)) notFound();
  return moi;
}

/** Le comptable lui-même : ses collaborateurs ne gèrent pas l'équipe. */
export async function comptable(): Promise<Moi> {
  const moi = await cabinet();
  if (moi.role !== 'comptable') notFound();
  return moi;
}
