'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appelSession } from '@/lib/client/api';
import type { Moi } from '@/lib/types';
import { cn } from '@/lib/utils';

const PAGES = [
  ['/admin', 'Tableau de bord'],
  ['/admin/securite', 'Sécurité de mon compte'],
] as const;

/** Le cadre des pages du super administrateur : au-dessus des sociétés, dans aucune. */
export function CadreAdmin({ moi, children }: { moi: Moi; children: ReactNode }) {
  const chemin = usePathname();
  const dire = useMessage();
  const courant = chemin === '/admin/securite' ? chemin : '/admin';

  const deconnecter = (): void => {
    appelSession('deconnexion')
      .then(() => window.location.assign('/connexion'))
      .catch((e: unknown) => dire(e instanceof ErreurApi ? e.message : 'Déconnexion impossible'));
  };

  return (
    <>
      <header className="bande border-border border-b pt-5">
        <div className="page">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div>
              <h1>Ma compta</h1>
              <div className="text-muted-foreground mt-1 text-sm" data-testid="compte-admin">
                Super admin · {moi.login}
              </div>
            </div>
            <button
              type="button"
              className="text-muted-foreground text-sm underline underline-offset-2"
              onClick={deconnecter}
            >
              Se déconnecter
            </button>
          </div>
          <nav
            aria-label="Pages du super admin"
            className="sans-barre mt-4 flex gap-1 overflow-x-auto"
          >
            {PAGES.map(([adresse, nom]) => (
              <Link
                key={adresse}
                href={adresse}
                aria-current={adresse === courant ? 'page' : undefined}
                className={cn(
                  'focus-visible:outline-ring flex-none border-b-[3px] px-3 pt-2.5 pb-3 text-[15px] font-medium whitespace-nowrap no-underline outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]',
                  adresse === courant
                    ? 'border-foreground text-foreground'
                    : 'text-muted-foreground border-transparent',
                )}
              >
                {nom}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="bande py-7">
        <div className="page">{children}</div>
      </main>
    </>
  );
}
