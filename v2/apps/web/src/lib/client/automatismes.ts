'use client';

import { liensPerdus, modifier, piecesARelire, rapprocherVentes } from '@compta/engine';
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
 *   reliés à leurs factures de vente (`scheduleAutoSales`) ; en v2, une
 *   opération restée reliée à une facture supprimée redevient à classer ;
 * - 4 secondes après l'ouverture, les anciens justificatifs sans paiement sont
 *   relus une fois avec la lecture actuelle (`autoReread`) — ici par le serveur.
 *
 * Rien ne se passe pour un compte en lecture seule, ni pendant « Voir comme », ni pour un client dont le comptable a choisi les
 * onglets : c'est le comptable qui range. Un comptable en « Situation seule » n'a pas ces listes.
 */
export function useAutomatismes(): void {
  const { societeId, moi, droits, d, pret, enregistrer } = useDossier();
  const range = pret && !moi.lecture && !moi.regarde && !droits && moi.situation !== 'seule';
  const dire = useMessage();
  const occupe = useRef(false);

  useEffect(() => {
    if (!range) return;
    const minuteur = setTimeout(() => {
      if (occupe.current) return;
      // d'abord les liens vers une facture supprimée : l'opération peut alors en payer une autre
      const perdus = liensPerdus(d);
      const R = perdus ? null : rapprocherVentes(d);
      const M =
        perdus?.modifications ??
        R?.ecritures.map((e) => modifier(e.collection, e.id, e.donnees)) ??
        [];
      if (!M.length) return;
      const message = perdus?.message ?? R?.message;
      occupe.current = true;
      void enregistrer(M)
        .then((ok) => {
          if (ok && message) dire(message);
        })
        .finally(() => {
          occupe.current = false;
        });
    }, 1500);
    return () => clearTimeout(minuteur);
  }, [d, range, enregistrer, dire]);

  const aRelire = range && piecesARelire(d).length > 0;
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
