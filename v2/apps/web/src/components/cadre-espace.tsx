'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appelSession } from '@/lib/client/api';
import type { Moi } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Le cadre des pages au-dessus des sociétés : celles du super administrateur, celles du comptable. */
export function CadreEspace({
  moi,
  sous,
  nom,
  pages,
  children,
}: {
  moi: Moi;
  /** Qui est connecté, sous le titre. */
  sous: ReactNode;
  /** Nom du menu, pour les lecteurs d'écran. */
  nom: string;
  /** Adresse et titre de chaque page ; la première est allumée par défaut. */
  pages: readonly (readonly [string, string])[];
  children: ReactNode;
}) {
  const chemin = usePathname();
  const dire = useMessage();
  const courant = pages.some(([adresse]) => adresse === chemin) ? chemin : pages[0]?.[0];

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
              <div className="text-muted-foreground mt-1 text-sm" data-testid="compte-espace">
                {sous}
              </div>
            </div>
            {!moi.regarde && (
              <button
                type="button"
                className="text-muted-foreground text-sm underline underline-offset-2"
                onClick={deconnecter}
              >
                Se déconnecter
              </button>
            )}
          </div>
          <nav aria-label={nom} className="sans-barre mt-4 flex gap-1 overflow-x-auto">
            {pages.map(([adresse, titre]) => (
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
                {titre}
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
