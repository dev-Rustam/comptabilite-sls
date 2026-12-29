import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { BandeauVue } from '@/components/cadre/bandeau-vue';
import { CadreEspace } from '@/components/cadre-espace';
import { Aide } from '@/components/support/aide';
import { Messages } from '@/components/ui/toast';
import { ROLES } from '@/lib/administration';
import { cabinet } from '@/lib/serveur/comptable';

export const metadata: Metadata = { title: 'Mes clients · Ma compta' };

const CLIENTS = ['/cabinet', 'Mes clients'] as const;
const EQUIPE = ['/cabinet/equipe', 'Mon équipe'] as const;
const SECURITE = ['/cabinet/securite', 'Sécurité de mon compte'] as const;

/**
 * L'espace du comptable et de ses collaborateurs. Pour tous les autres comptes, ces pages n'existent
 * pas. (L'API refait ce contrôle sur chaque requête de données.)
 */
export default async function PagesCabinet({ children }: { children: ReactNode }) {
  const moi = await cabinet();
  return (
    <Messages>
      <BandeauVue moi={moi} />
      <CadreEspace
        moi={moi}
        nom="Pages du comptable"
        sous={`${ROLES[moi.role]} · ${moi.nom || moi.login}`}
        pages={moi.role === 'comptable' ? [CLIENTS, EQUIPE, SECURITE] : [CLIENTS, SECURITE]}
      >
        {children}
      </CadreEspace>
      <Aide moi={moi} />
    </Messages>
  );
}
