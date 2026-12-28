'use client';

import { estJustificatif, messagesDepot, mimeJustificatif } from '@compta/engine';
import { useState } from 'react';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel, cheminSociete, envoyerFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';

/** Types de fichiers acceptés pour un justificatif. */
export const ACCEPTE_JUSTIFICATIFS = 'application/pdf,image/*,.xml,application/xml,text/xml';

/**
 * Dépôt de justificatifs (`addPieces` de la v1) : chaque fichier est envoyé,
 * lu par le serveur puis rattaché à son paiement, deux à la fois, avec
 * l'avancement en bas de l'écran.
 */
export function useDepot(): {
  /** Nombre de fichiers en cours de lecture. */
  enCours: number;
  /** @param bankId le paiement depuis lequel on joint la facture, s'il y en a un */
  deposer: (fichiers: File[], bankId?: string) => Promise<void>;
} {
  const { societeId, simple, recharger } = useDossier();
  const dire = useMessage();
  const [enCours, setEnCours] = useState(0);

  const deposer = async (fichiers: File[], bankId?: string): Promise<void> => {
    const F = fichiers.filter((f) => estJustificatif(f.type, f.name));
    if (!F.length) {
      dire(messagesDepot.aucunFichier);
      return;
    }
    let faits = 0;
    let recus = 0;
    let lues = 0;
    let rattachees = 0;
    let erreur = '';
    setEnCours((n) => n + F.length);

    const un = async (f: File): Promise<void> => {
      try {
        const envoye = await envoyerFichier(societeId, f);
        const r = await appel<{ id: string; lue?: boolean; rattachee?: boolean }>(
          cheminSociete(societeId, '/justificatifs'),
          {
            corps: {
              fichier: { id: envoye.id, nom: f.name, type: mimeJustificatif(f.type, f.name) },
              bankId: bankId ?? null,
            },
          },
        );
        recus++;
        if (r.lue) lues++;
        if (r.rattachee) rattachees++;
        faits++;
        dire(
          simple
            ? messagesDepot.envoi(faits, F.length)
            : messagesDepot.enCours(faits, F.length, rattachees),
        );
      } catch (e) {
        faits++;
        erreur = (e instanceof ErreurApi && e.message) || 'Envoi impossible : ' + f.name;
        dire(erreur);
      } finally {
        setEnCours((n) => n - 1);
      }
      await recharger();
    };

    const file = [...F];
    await Promise.all(
      [0, 1].map(async () => {
        for (let f = file.shift(); f; f = file.shift()) await un(f);
      }),
    );
    // la raison du dernier échec reste lisible à côté du bilan
    const bilan = !simple
      ? messagesDepot.fini(lues, F.length, rattachees)
      : recus > 0 && messagesDepot.envoyes(recus);
    dire([bilan, erreur].filter(Boolean).join(' · '));
  };

  return { enCours, deposer };
}
