import type { ReactNode } from 'react';
import { CadreEspace } from '@/components/cadre-espace';
import { CompteurSupport } from '@/components/support/compteur';
import { ROLES } from '@/lib/administration';
import { type Moi, peutAider } from '@/lib/types';

const TABLEAU = ['/admin', 'Tableau de bord'] as const;
const SUPPORT = ['/admin/support', 'Support', <CompteurSupport key="support" />] as const;
const EQUIPE = ['/admin/equipe', 'Mon équipe'] as const;
const SECURITE = ['/admin/securite', 'Sécurité de mon compte'] as const;

/** Le cadre des pages du super administrateur et de son équipe : au-dessus des sociétés, dans aucune. */
export function CadreAdmin({ moi, children }: { moi: Moi; children: ReactNode }) {
  return (
    <CadreEspace
      moi={moi}
      nom="Pages du super admin"
      sous={`${ROLES[moi.role]} · ${moi.login}`}
      pages={[
        TABLEAU,
        ...(peutAider(moi, 'support') ? [SUPPORT] : []),
        ...(moi.role === 'superadmin' ? [EQUIPE] : []),
        SECURITE,
      ]}
    >
      {children}
    </CadreEspace>
  );
}
