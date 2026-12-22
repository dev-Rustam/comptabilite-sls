'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/** Durée d'affichage d'un message, comme en v1. */
const DUREE = 3200;

const ContexteMessage = createContext<(texte: string) => void>(() => undefined);

/** Affiche un court message en bas de l'écran (le « toast » de la v1). */
export const useMessage = (): ((texte: string) => void) => useContext(ContexteMessage);

export function Messages({ children }: { children: ReactNode }) {
  const [texte, setTexte] = useState('');
  const minuteur = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const dire = useCallback((t: string) => {
    if (!t) return;
    clearTimeout(minuteur.current);
    setTexte(t);
    minuteur.current = setTimeout(() => setTexte(''), DUREE);
  }, []);

  const valeur = useMemo(() => dire, [dire]);

  return (
    <ContexteMessage.Provider value={valeur}>
      {children}
      {/* toujours présent : les lecteurs d'écran annoncent chaque nouveau message */}
      <div
        role="status"
        aria-live="polite"
        data-testid="message"
        className={
          texte
            ? 'bg-foreground text-background fixed bottom-[calc(20px+env(safe-area-inset-bottom,0px))] left-1/2 z-50 max-w-[92vw] -translate-x-1/2 rounded-lg px-4 py-2.5 text-sm'
            : 'sr-only'
        }
      >
        {texte}
      </div>
    </ContexteMessage.Provider>
  );
}
