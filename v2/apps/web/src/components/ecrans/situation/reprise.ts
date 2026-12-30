'use client';

import {
  type EtatQonto,
  type OperationLue,
  importerBis,
  messageSynchro,
  messagesImport,
} from '@compta/engine';
import { useCallback, useEffect, useState } from 'react';
import { useLots } from '@/components/ecrans/banque/import-banque';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel, cheminSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';

/** Sociétés dont Banque bis a déjà été remplie depuis l'ouverture de la page. */
const REPRISES = new Set<string>();

const pluriel = (n: number): string => (n > 1 ? 's' : '');

/**
 * Banque bis et Banque. À la première ouverture, les opérations déjà dans Banque arrivent toutes seules
 * avec leur classement ; ensuite, seulement quand on le demande. Banque n'est jamais changée.
 */
export function useReprise(): {
  /** Va chercher les nouvelles opérations : d'abord chez Qonto s'il est connecté, puis dans Banque. */
  recuperer: () => Promise<void>;
  occupe: boolean;
  /** Une clé Qonto est en place pour cette société. */
  qonto: boolean;
} {
  const { societeId, moi, d, pret, recharger } = useDossier();
  const dire = useMessage();
  const [occupe, setOccupe] = useState(false);
  const [qonto, setQonto] = useState(false);
  const ecrit = pret && !moi.lecture && !moi.regarde;

  useEffect(() => {
    if (!ecrit) return;
    let actif = true;
    appel<EtatQonto>(cheminSociete(societeId, '/qonto'))
      .then((e) => {
        if (actif) setQonto(!!e.configure);
      })
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [ecrit, societeId]);

  const reprendre = useCallback(async (): Promise<number> => {
    const { ajoutees } = await appel<{ ajoutees: number }>(
      cheminSociete(societeId, '/situation/reprise'),
      { methode: 'POST' },
    );
    await recharger();
    return ajoutees;
  }, [societeId, recharger]);

  const vide = ecrit && !d.banqueBis.length;
  useEffect(() => {
    if (!vide || REPRISES.has(societeId)) return;
    REPRISES.add(societeId);
    reprendre()
      .then((n) => {
        if (n) dire(`${n} opération${pluriel(n)} reprise${pluriel(n)} de Banque`);
      })
      .catch(() => REPRISES.delete(societeId));
  }, [vide, societeId, reprendre, dire]);

  const recuperer = async (): Promise<void> => {
    setOccupe(true);
    try {
      let souci = '';
      if (qonto) {
        try {
          const r = await appel<Parameters<typeof messageSynchro>[0]>(
            cheminSociete(societeId, '/qonto/synchroniser'),
            { methode: 'POST' },
          );
          if (!r.ok) souci = messageSynchro(r);
        } catch (e) {
          souci = e instanceof ErreurApi && e.message ? e.message : 'Qonto ne répond pas';
        }
      }
      const n = await reprendre();
      dire(
        [
          n
            ? `${n} opération${pluriel(n)} ajoutée${pluriel(n)} à Banque bis`
            : 'Rien de nouveau à ajouter',
          souci,
        ]
          .filter(Boolean)
          .join(' · '),
      );
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Récupération impossible : réessaie.');
    } finally {
      setOccupe(false);
    }
  };

  return { recuperer, occupe, qonto };
}

/** Un relevé de banque, ligne par ligne dans Banque bis. Les lignes déjà là sont ignorées. */
export function useImportBis(): (lignes: readonly OperationLue[]) => Promise<void> {
  const { d } = useDossier();
  const dire = useMessage();
  const envoyer = useLots();
  return async (lignes) => {
    const { modifications, doublons } = importerBis(d, lignes);
    const r = await envoyer(modifications);
    if (r) dire(messagesImport.fin(r.faites, doublons, r.interrompu));
  };
}
