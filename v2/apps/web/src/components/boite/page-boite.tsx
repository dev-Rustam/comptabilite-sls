'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface LienMenu {
  /** Partie de l'adresse après l'onglet (vide : la première page). */
  page: string;
  nom: string;
  adresse: string;
  /** Nombre de choses à faire, montré à droite du nom. */
  compteur?: number;
}

/**
 * Une page avec son menu à gauche : Ventes, Achats, Banque,
 * Justificatifs et Société.
 * Sur téléphone, le menu passe au-dessus et défile en largeur.
 */
export function PageBoite({
  nom,
  menu,
  page,
  children,
}: {
  /** Nom de l'onglet, pour le lecteur d'écran. */
  nom: string;
  menu: readonly LienMenu[];
  /** La page ouverte (celle d'un document garde sa liste allumée). */
  page: string;
  children: ReactNode;
}) {
  const liens = useRef<HTMLElement>(null);
  // sur téléphone, la page ouverte reste visible dans le menu qui défile
  useEffect(() => {
    const menu = liens.current;
    const actif = menu?.querySelector<HTMLElement>('[aria-current="page"]');
    if (menu && actif && menu.scrollWidth > menu.clientWidth)
      menu.scrollLeft = actif.offsetLeft - menu.offsetLeft - 12;
  }, [page]);
  return (
    <section
      aria-label={nom}
      className="grid grid-cols-[180px_minmax(0,1fr)] gap-6 max-[1000px]:grid-cols-1 max-[1000px]:gap-4"
    >
      <nav
        ref={liens}
        aria-label={`Pages de ${nom}`}
        className="sans-barre flex flex-col gap-1 max-[1000px]:flex-row max-[1000px]:overflow-x-auto"
      >
        {menu.map((l) => (
          <Link
            key={l.nom}
            href={l.adresse}
            aria-current={l.page === page ? 'page' : undefined}
            className={cn(
              'focus-visible:outline-ring flex flex-none items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium no-underline outline-none focus-visible:outline-[3px]',
              l.page === page ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
            )}
          >
            <span>{l.nom}</span>
            {!!l.compteur && (
              <span className="text-xs font-semibold tabular-nums" aria-hidden="true">
                {l.compteur}
              </span>
            )}
          </Link>
        ))}
      </nav>
      <div>{children}</div>
    </section>
  );
}
