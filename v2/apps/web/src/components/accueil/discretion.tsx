'use client';

import { cacherMontants } from '@compta/engine';
import { Eye, EyeOff } from 'lucide-react';
import { type ReactNode, createContext, useContext, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Ce qui remplace un montant caché. */
export const MASQUE = '••••\u00a0€';

interface EtatDiscretion {
  visibles: ReadonlySet<string>;
  basculer: (bloc: string) => void;
}
const Contexte = createContext<EtatDiscretion | null>(null);

/**
 * L'accueil arrive toujours avec ses montants cachés : quelqu'un peut être à côté. Rien n'est retenu
 * d'une visite à l'autre, et un montant caché n'est pas dans la page.
 */
export function Discretion({ blocs, children }: { blocs: readonly string[]; children: ReactNode }) {
  const [visibles, setVisibles] = useState<ReadonlySet<string>>(() => new Set());
  const etat = useMemo<EtatDiscretion>(
    () => ({
      visibles,
      basculer: (bloc) =>
        setVisibles((V) => new Set(V.has(bloc) ? [...V].filter((b) => b !== bloc) : [...V, bloc])),
    }),
    [visibles],
  );
  // dès qu'un seul montant se voit, le bouton sert à tout cacher d'un geste
  const montre = visibles.size > 0;
  return (
    <Contexte.Provider value={etat}>
      <div className="mb-3 flex justify-end">
        <Button
          variant="outline"
          size="sm"
          className="min-h-11"
          onClick={() => setVisibles(new Set(montre ? [] : blocs))}
        >
          {montre ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          {montre ? 'Masquer les montants' : 'Afficher les montants'}
        </Button>
      </div>
      {children}
    </Contexte.Provider>
  );
}

/** Un bloc de l'accueil : est-il visible, et comment écrire ses montants. */
export function useBloc(bloc: string): {
  visible: boolean;
  basculer: () => void;
  /** Le texte tel quel, ou sans ses montants quand le bloc est caché. */
  montre: (texte: string) => string;
} {
  const etat = useContext(Contexte);
  if (!etat) throw new Error('useBloc : hors de la page d’accueil');
  const visible = etat.visibles.has(bloc);
  return {
    visible,
    basculer: () => etat.basculer(bloc),
    montre: (texte) => (visible ? texte : cacherMontants(texte)),
  };
}

/** Le petit œil d'un bloc. */
export function Oeil({ bloc, nom }: { bloc: string; nom: string }) {
  const { visible, basculer } = useBloc(bloc);
  const Icone = visible ? EyeOff : Eye;
  return (
    <button
      type="button"
      aria-label={`${visible ? 'Masquer' : 'Afficher'} : ${nom}`}
      onClick={basculer}
      className="focus-visible:outline-ring -mx-2 -my-3 grid size-11 flex-none place-items-center rounded-md bg-transparent outline-none hover:opacity-70 focus-visible:outline-[3px]"
    >
      <Icone aria-hidden="true" className="size-5" />
    </button>
  );
}

/** À la place d'un graphique caché. */
export function GraphiqueCache({ bloc, className }: { bloc: string; className?: string }) {
  const { basculer } = useBloc(bloc);
  return (
    <div
      className={cn(
        'bg-muted text-muted-foreground grid min-h-40 place-items-center rounded-md text-sm',
        className,
      )}
    >
      <button
        type="button"
        onClick={basculer}
        className="focus-visible:outline-ring min-h-11 rounded-md bg-transparent px-3 underline underline-offset-2 outline-none focus-visible:outline-[3px]"
      >
        Graphique caché
      </button>
    </div>
  );
}
