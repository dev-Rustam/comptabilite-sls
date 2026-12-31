'use client';

import { useMessage } from '@/components/ui/toast';
import { ErreurApi, cheminSociete, telecharger } from './api';
import { useDossier } from './dossier';

/**
 * Télécharge un document préparé par le serveur (PDF, CSV, archive) pour la
 * société ouverte, et dit pourquoi si ça échoue. Dans Comptabilité bis, les mêmes documents sont
 * faits avec Banque bis.
 *
 * Rend une promesse : vrai si le fichier est arrivé.
 */
export function useTelechargement(): (chemin: string, nom: string) => Promise<boolean> {
  const { societeId, bis } = useDossier();
  const dire = useMessage();
  return async (chemin, nom) => {
    try {
      const vrai = bis ? chemin.replace(/^\/exports\//, '/situation/exports/') : chemin;
      await telecharger(cheminSociete(societeId, vrai), nom);
      return true;
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Téléchargement impossible');
      return false;
    }
  };
}
