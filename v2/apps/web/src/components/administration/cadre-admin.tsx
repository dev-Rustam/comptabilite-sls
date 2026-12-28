import type { ReactNode } from 'react';
import { CadreEspace } from '@/components/cadre-espace';
import type { Moi } from '@/lib/types';

const PAGES = [
  ['/admin', 'Tableau de bord'],
  ['/admin/securite', 'Sécurité de mon compte'],
] as const;

/** Le cadre des pages du super administrateur : au-dessus des sociétés, dans aucune. */
export function CadreAdmin({ moi, children }: { moi: Moi; children: ReactNode }) {
  return (
    <CadreEspace nom="Pages du super admin" sous={`Super admin · ${moi.login}`} pages={PAGES}>
      {children}
    </CadreEspace>
  );
}
