'use client';

import Link from 'next/link';
import { useDossier } from '@/lib/client/dossier';
import { cn } from '@/lib/utils';

const PAGES = [
  ['', 'Résumé'],
  ['connexions', 'Schéma des connexions'],
] as const;

/** Les deux pages d'Accueil : les chiffres, et le schéma de ce qui est relié. */
export function PagesAccueil({ page }: { page: (typeof PAGES)[number][0] }) {
  const { societeId } = useDossier();
  return (
    <nav aria-label="Pages de Accueil" className="mb-4 flex flex-wrap gap-1.5">
      {PAGES.map(([p, nom]) => (
        <Link
          key={p}
          href={`/s/${societeId}${p && '/' + p}`}
          aria-current={p === page ? 'page' : undefined}
          className={cn(
            'focus-visible:outline-ring rounded-md border-[1.5px] px-3 py-2 text-sm font-medium no-underline outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2',
            p === page
              ? 'border-foreground bg-foreground text-background'
              : 'border-border text-foreground bg-transparent',
          )}
        >
          {nom}
        </Link>
      ))}
    </nav>
  );
}
