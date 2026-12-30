import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CadreAdmin } from '@/components/administration/cadre-admin';
import { AnnonceSupport } from '@/components/support/annonce';
import { Messages } from '@/components/ui/toast';
import { administration } from '@/lib/serveur/super-admin';

export const metadata: Metadata = { title: 'Super admin · Ma compta' };

/**
 * L'espace du super administrateur et de son équipe. Pour tous les autres comptes, ces pages
 * n'existent pas. (L'API refait ce contrôle sur chaque requête de données.)
 */
export default async function PagesAdmin({ children }: { children: ReactNode }) {
  const moi = await administration();
  return (
    <Messages>
      <CadreAdmin moi={moi}>{children}</CadreAdmin>
      <AnnonceSupport moi={moi} />
    </Messages>
  );
}
