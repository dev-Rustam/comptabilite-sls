'use client';

import { encaissementsAuto, modifier, piecesARelire } from '@compta/engine';
import { useEffect, useRef } from 'react';
import { useMessage } from '@/components/ui/toast';
import { appel, cheminSociete } from './api';
import { useDossier } from './dossier';

/** Sociétés dont les anciens justificatifs ont déjà été confiés à la relecture depuis l'ouverture de la page. */
const RELUES = new Set<string>();

/**
 * Ce que la v1 faisait toute seule dans le navigateur, quel que soit l'onglet :
 *
 * - 1,5 seconde après chaque changement, les encaissements de la banque sont
 *   reliés à leurs factures de vente (`scheduleAutoSales`) ;
 * - 4 secondes après l'ouverture, les anciens justificatifs sans paiement sont
 *   relus une fois avec la lecture actuelle (`autoReread`) — ici par le serveur.
 *
 * Rien ne se passe pour un compte en lecture seule.
 */
export function useAutomatismes(): void {
  const { societeId, moi, d, pret, enregistrer } = useDossier();
  const dire = useMessage();
  const occupe = useRef(false);

  useEffect(() => {
    if (!pret || moi.lecture) return;
    const minuteur = setTimeout(() => {
      if (occupe.current) return;
      const R = encaissementsAuto(d);
      if (!R) return;
      occupe.current = true;
      void enregistrer(R.ecritures.map((e) => modifier(e.collection, e.id, e.donnees)))
        .then((ok) => {
          if (ok) dire(R.message);
        })
        .finally(() => {
          occupe.current = false;
        });
    }, 1500);
    return () => clearTimeout(minuteur);
  }, [d, pret, moi.lecture, enregistrer, dire]);

  const aRelire = pret && !moi.lecture && piecesARelire(d).length > 0;
  useEffect(() => {
    if (!aRelire || RELUES.has(societeId)) return;
    const minuteur = setTimeout(() => {
      if (RELUES.has(societeId)) return;
      RELUES.add(societeId);
      appel<{ nombre: number; message: string }>(
        cheminSociete(societeId, '/justificatifs/relire-anciens'),
        { methode: 'POST' },
      )
        .then((r) => {
          if (r.nombre) dire(r.message);
        })
        .catch(() => undefined);
    }, 4000);
    return () => clearTimeout(minuteur);
  }, [aRelire, societeId, dire]);
}
