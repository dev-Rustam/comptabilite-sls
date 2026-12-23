'use client';

import { Dialog as DialogPrimitive } from 'radix-ui';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Les fenêtres ouvertes, de la première à celle du dessus. */
const ouvertes: { fermer: () => void }[] = [];

/**
 * Fenêtre de saisie de la v1 : fond assombri, panneau de 760 px au plus, qui
 * défile s'il est plus haut que l'écran. Elle se ferme avec Échap ou d'un clic
 * à côté. Quand une fenêtre en recouvre une autre, seule celle du dessus se
 * ferme, même si Échap est pressée à l'instant où elle s'ouvre.
 */
function Fenetre({
  titre,
  ouverte,
  fermer,
  children,
  large = false,
}: {
  titre: ReactNode;
  ouverte: boolean;
  fermer: () => void;
  children: ReactNode;
  /** Pour les grands tableaux (aperçu d'un bulletin, d'un relevé). */
  large?: boolean;
}) {
  const fenetre = useRef({ fermer });
  useLayoutEffect(() => {
    fenetre.current.fermer = fermer;
  }, [fermer]);
  useLayoutEffect(() => {
    if (!ouverte) return;
    const f = fenetre.current;
    ouvertes.push(f);
    return () => {
      ouvertes.splice(ouvertes.indexOf(f), 1);
    };
  }, [ouverte]);

  return (
    <DialogPrimitive.Root
      open={ouverte}
      onOpenChange={(o) => {
        if (!o) (ouvertes.at(-1) ?? fenetre.current).fermer();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-black/45 px-3 py-[max(4vh,16px)]">
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className={cn(
              'border-border bg-background w-full rounded-[10px] border p-6 outline-none',
              large ? 'max-w-[960px]' : 'max-w-[760px]',
            )}
          >
            <DialogPrimitive.Title asChild>
              <h2>{titre}</h2>
            </DialogPrimitive.Title>
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Rangée de boutons en bas d'une fenêtre : à gauche Enregistrer et Annuler, à droite Supprimer. */
function BoutonsFenetre({ children, droite }: { children: ReactNode; droite?: ReactNode }) {
  return (
    <div className="mt-2 flex flex-wrap justify-between gap-2.5">
      <div className="flex flex-wrap gap-2.5">{children}</div>
      {droite}
    </div>
  );
}

export { BoutonsFenetre, Fenetre };
