import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { BoiteSupport } from '@/components/support/boite';
import { administration } from '@/lib/serveur/super-admin';
import { peutAider } from '@/lib/types';

/** L'onglet « Support » : le super administrateur, et ceux de son équipe à qui il l'a confié. */
export default async function PagesSupport({ children }: { children: ReactNode }) {
  const moi = await administration();
  if (!peutAider(moi, 'support')) notFound();
  return <BoiteSupport moi={moi}>{children}</BoiteSupport>;
}
