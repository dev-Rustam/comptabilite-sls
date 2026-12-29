'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ErreurApi, appel } from './api';

interface Etat<T> {
  chemin: string;
  donnees: T | null;
  erreur: string;
}

/**
 * Lit une adresse de l'API et la relit régulièrement, seulement quand l'onglet du navigateur est
 * affiché. Une adresse vide ne lit rien.
 */
export function useSuivi<T>(
  chemin: string,
  toutesLesMs: number,
): {
  donnees: T | null;
  /** Vide tant qu'il y a quelque chose à montrer : une relecture ratée sera refaite. */
  erreur: string;
  relire: () => void;
  /** Montre tout de suite ce que l'API vient de répondre à une écriture. */
  poser: (donnees: T) => void;
} {
  const [etat, setEtat] = useState<Etat<T>>({ chemin, donnees: null, erreur: '' });
  // une lecture partie avant une écriture ne doit pas effacer ce que l'écriture a rendu
  const tour = useRef(0);
  const oublierLectures = useCallback((): void => {
    tour.current++;
  }, []);

  const relire = useCallback((): void => {
    if (!chemin) return;
    const n = ++tour.current;
    appel<T>(chemin)
      .then((donnees) => {
        if (n === tour.current) setEtat({ chemin, donnees, erreur: '' });
      })
      .catch((e: unknown) => {
        if (n !== tour.current) return;
        const erreur = e instanceof ErreurApi && e.message ? e.message : 'Lecture impossible';
        setEtat((avant) =>
          avant.chemin === chemin && avant.donnees ? avant : { chemin, donnees: null, erreur },
        );
      });
  }, [chemin]);

  useEffect(() => {
    const siVisible = (): void => {
      if (!document.hidden) relire();
    };
    relire();
    const minuteur = setInterval(siVisible, toutesLesMs);
    document.addEventListener('visibilitychange', siVisible);
    return () => {
      oublierLectures();
      clearInterval(minuteur);
      document.removeEventListener('visibilitychange', siVisible);
    };
  }, [relire, toutesLesMs, oublierLectures]);

  const poser = useCallback(
    (donnees: T): void => {
      oublierLectures();
      setEtat({ chemin, donnees, erreur: '' });
    },
    [chemin, oublierLectures],
  );

  const actuel = etat.chemin === chemin ? etat : { donnees: null, erreur: '' };
  return { donnees: actuel.donnees, erreur: actuel.erreur, relire, poser };
}
