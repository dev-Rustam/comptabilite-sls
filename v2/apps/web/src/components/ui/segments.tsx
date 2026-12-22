'use client';

import { cn } from '@/lib/utils';

/** Boutons côte à côte dont un seul est enfoncé (les « segments » de la v1). */
export function Segments<T extends string>({
  choix,
  valeur,
  choisir,
  className,
  libelle,
}: {
  choix: readonly (readonly [T, string])[];
  valeur: T;
  choisir: (v: T) => void;
  className?: string;
  /** Nom du groupe, pour les lecteurs d'écran. */
  libelle: string;
}) {
  return (
    <div
      role="group"
      aria-label={libelle}
      className={cn('mb-3.5 flex flex-wrap gap-1.5', className)}
    >
      {choix.map(([v, texte]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === valeur}
          onClick={() => choisir(v)}
          className={cn(
            'focus-visible:outline-ring rounded-md border-[1.5px] px-3 py-2 text-sm font-medium outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2',
            v === valeur
              ? 'border-foreground bg-foreground text-background'
              : 'border-border text-foreground bg-transparent',
          )}
        >
          {texte}
        </button>
      ))}
    </div>
  );
}
