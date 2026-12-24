'use client';

import { useCallback, useEffect, useState } from 'react';
import { ErreurApi, appel } from './api';

/** Lit une adresse de l'API à l'ouverture de la page, et la relit sur demande. */
export function useDonnees<T>(chemin: string): {
  donnees: T | null;
  erreur: string;
  relire: () => void;
} {
  const [donnees, setDonnees] = useState<T | null>(null);
  const [erreur, setErreur] = useState('');
  const [tour, setTour] = useState(0);
  useEffect(() => {
    let actif = true;
    appel<T>(chemin)
      .then((lu) => {
        if (!actif) return;
        setDonnees(lu);
        setErreur('');
      })
      .catch((e: unknown) => {
        if (actif)
          setErreur(e instanceof ErreurApi && e.message ? e.message : 'Lecture impossible');
      });
    return () => {
      actif = false;
    };
  }, [chemin, tour]);
  const relire = useCallback(() => setTour((n) => n + 1), []);
  return { donnees, erreur, relire };
}
