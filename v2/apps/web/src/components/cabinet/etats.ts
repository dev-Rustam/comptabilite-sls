'use client';

import { useEffect, useMemo, useState } from 'react';
import type { EtatClient } from '@/lib/cabinet';
import { appel } from '@/lib/client/api';

/** Dossiers lus en même temps : la liste se remplit vite sans charger le serveur. */
const ENSEMBLE = 3;

/** Ce qui manque chez chaque client, lu l'un après l'autre. `null` : la lecture a échoué. */
export function useEtats(ids: readonly string[]): ReadonlyMap<string, EtatClient | null> {
  const [lus, setLus] = useState<ReadonlyMap<string, EtatClient | null>>(new Map());
  const cle = useMemo(() => ids.join(), [ids]);
  useEffect(() => {
    let actif = true;
    const file = cle ? cle.split(',') : [];
    const lire = async (): Promise<void> => {
      for (let id = file.shift(); actif && id; id = file.shift()) {
        const societe = id;
        const etat = await appel<EtatClient>(`/cabinet/clients/${societe}/etat`).catch(() => null);
        if (actif) setLus((avant) => new Map(avant).set(societe, etat));
      }
    };
    for (let i = 0; i < ENSEMBLE; i++) void lire();
    return () => {
      actif = false;
    };
  }, [cle]);
  return lus;
}
