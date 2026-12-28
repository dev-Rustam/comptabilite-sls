'use client';

import type { EspaceClient } from '@compta/engine';
import { useEffect, useState } from 'react';
import { ErreurApi, appel, cheminSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';

/**
 * Les chiffres et les listes des écrans simples. Le serveur les prépare sur tout le dossier : ils
 * sont justes même si ce compte n'en voit qu'une partie. Ils sont relus à chaque changement.
 */
export function useEspace(): { espace: EspaceClient | null; erreur: string } {
  const { societeId, d, pret, y, q } = useDossier();
  const [espace, setEspace] = useState<EspaceClient | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    if (!pret) return;
    let actif = true;
    appel<EspaceClient>(cheminSociete(societeId, `/espace?annee=${y}&trimestre=${q}`)).then(
      (lu) => {
        if (!actif) return;
        setEspace(lu);
        setErreur('');
      },
      (e: unknown) => {
        if (actif) setErreur((e instanceof ErreurApi && e.message) || 'Lecture impossible');
      },
    );
    return () => {
      actif = false;
    };
  }, [societeId, d, pret, y, q]);
  return { espace, erreur };
}
