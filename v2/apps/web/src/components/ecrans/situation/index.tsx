'use client';

import { ecranBis } from '@compta/engine';
import { useMemo } from 'react';
import { PageBoite } from '@/components/boite/page-boite';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { BanqueBis } from './banque-bis';
import { ComptabiliteBis } from './comptabilite-bis';

/**
 * Onglet Situation : la comptabilité faite seulement avec les mouvements d'argent, pour un comptable
 * qui garde les factures sur papier. « Banque bis » se remplit et se ventile ; « Comptabilité bis »
 * sort les mêmes documents que Comptabilité.
 */
export function EcranSituation({ chemin }: { chemin: readonly string[] }) {
  const { societeId, d, y, q } = useDossier();
  const [partie = '', suite = '', vue = ''] = chemin;
  const page = partie === 'comptabilite' ? partie : '';
  const aValider = useMemo(() => {
    const { lignes, etats } = ecranBis(d, y, q);
    return lignes.length - etats.validee;
  }, [d, y, q]);
  return (
    <PageBoite
      nom="Situation"
      page={page}
      menu={[
        {
          page: '',
          nom: 'Banque bis',
          adresse: adressePage(societeId, 'situation'),
          compteur: aValider,
        },
        {
          page: 'comptabilite',
          nom: 'Comptabilité bis',
          adresse: adressePage(societeId, 'situation', 'comptabilite'),
        },
      ]}
    >
      {page ? (
        <ComptabiliteBis page={suite} liasse={vue === 'tableaux'} aValider={aValider} />
      ) : (
        <BanqueBis />
      )}
    </PageBoite>
  );
}
