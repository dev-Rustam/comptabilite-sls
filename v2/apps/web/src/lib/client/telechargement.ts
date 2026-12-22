'use client';

import { useMessage } from '@/components/ui/toast';
import { ErreurApi, cheminSociete, telecharger } from './api';
import { useDossier } from './dossier';

/**
 * Télécharge un document préparé par le serveur (PDF, CSV, archive) pour la
 * société ouverte, et dit pourquoi si ça échoue.
 *
 * Rend une promesse : vrai si le fichier est arrivé.
 */
export function useTelechargement(): (chemin: string, nom: string) => Promise<boolean> {
  const { societeId } = useDossier();
  const dire = useMessage();
  return async (chemin, nom) => {
    try {
      await telecharger(cheminSociete(societeId, chemin), nom);
      return true;
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Téléchargement impossible');
      return false;
    }
  };
}
