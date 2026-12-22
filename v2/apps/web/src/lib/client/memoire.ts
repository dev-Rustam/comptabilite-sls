'use client';

import { useCallback, useSyncExternalStore } from 'react';

const EVENEMENT = 'compta:memoire';

/** Prévient cet onglet (un autre onglet du navigateur reçoit `storage` tout seul). */
function abonner(prevenir: () => void): () => void {
  window.addEventListener(EVENEMENT, prevenir);
  window.addEventListener('storage', prevenir);
  return () => {
    window.removeEventListener(EVENEMENT, prevenir);
    window.removeEventListener('storage', prevenir);
  };
}

function lire(cle: string): string | null {
  try {
    return window.localStorage.getItem(cle);
  } catch {
    return null; // stockage refusé par le navigateur : on fait sans
  }
}

/**
 * Un choix gardé par le navigateur d'une visite à l'autre, comme en v1 (le
 * sous-onglet de Social). Le serveur, lui, affiche toujours le choix par défaut.
 */
export function useMemoire<T extends string>(
  cle: string,
  permis: readonly T[],
  defaut: T,
): [T, (v: T) => void] {
  const garde = useSyncExternalStore(
    abonner,
    () => lire(cle),
    () => null,
  );
  const valeur = permis.includes(garde as T) ? (garde as T) : defaut;
  const choisir = useCallback(
    (v: T): void => {
      try {
        window.localStorage.setItem(cle, v);
      } catch {
        // stockage refusé : le choix ne sera pas gardé
      }
      window.dispatchEvent(new Event(EVENEMENT));
    },
    [cle],
  );
  return [valeur, choisir];
}
