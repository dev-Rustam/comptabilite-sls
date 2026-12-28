import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CadreEspace } from '@/components/cadre-espace';
import { Messages } from '@/components/ui/toast';
import { comptable } from '@/lib/serveur/comptable';

export const metadata: Metadata = { title: 'Mes clients · Ma compta' };

const PAGES = [
  ['/cabinet', 'Mes clients'],
  ['/cabinet/securite', 'Sécurité de mon compte'],
] as const;

/**
 * L'espace du comptable. Pour tous les autres comptes, ces pages n'existent
 * pas. (L'API refait ce contrôle sur chaque requête de données.)
 */
export default async function PagesCabinet({ children }: { children: ReactNode }) {
  const moi = await comptable();
  return (
    <Messages>
      <CadreEspace
        nom="Pages du comptable"
        sous={`Comptable · ${moi.nom || moi.login}`}
        pages={PAGES}
      >
        {children}
      </CadreEspace>
    </Messages>
  );
}
