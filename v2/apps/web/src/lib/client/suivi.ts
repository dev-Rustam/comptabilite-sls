'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ErreurApi, appel } from './api';
import { liaison } from './direct';

/** Quand la liaison en direct marche, la relecture régulière n'est plus qu'un filet. */
const FILET = 30_000;

interface Etat<T> {
  chemin: string;
  donnees: T | null;
  erreur: string;
}

/**
 * Lit une adresse de l'API et la relit régulièrement, seulement quand l'onglet du navigateur est
 * affiché. Une adresse vide ne lit rien.
 *
 * @param direct l'adresse de la liaison en direct : elle fait relire dès que quelque chose change
 */
export function useSuivi<T>(
  chemin: string,
  toutesLesMs: number,
  direct: string,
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
  const enCours = useRef(false);
  const derniere = useRef(0);
  const oublierLectures = useCallback((): void => {
    tour.current++;
  }, []);

  const relire = useCallback((): void => {
    if (!chemin) return;
    const n = ++tour.current;
    enCours.current = true;
    derniere.current = Date.now();
    appel<T>(chemin)
      .then((donnees) => {
        if (n !== tour.current) return;
        enCours.current = false;
        setEtat({ chemin, donnees, erreur: '' });
      })
      .catch((e: unknown) => {
        if (n !== tour.current) return;
        enCours.current = false;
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
    const enDirect = liaison(direct);
    const siBesoin = (): void => {
      if (!enDirect.ouverte || Date.now() - derniere.current >= FILET) siVisible();
    };
    relire();
    const minuteur = setInterval(siBesoin, toutesLesMs);
    const neplusEcouter = enDirect.ecouter(siVisible);
    document.addEventListener('visibilitychange', siVisible);
    return () => {
      oublierLectures();
      clearInterval(minuteur);
      neplusEcouter();
      document.removeEventListener('visibilitychange', siVisible);
    };
  }, [relire, toutesLesMs, direct, oublierLectures]);

  const poser = useCallback(
    (donnees: T): void => {
      oublierLectures();
      setEtat({ chemin, donnees, erreur: '' });
      // la lecture qu'on vient d'oublier apportait peut-être un message plus récent
      if (enCours.current) relire();
    },
    [chemin, oublierLectures, relire],
  );

  const actuel = etat.chemin === chemin ? etat : { donnees: null, erreur: '' };
  return { donnees: actuel.donnees, erreur: actuel.erreur, relire, poser };
}
