'use client';

import { ecranSocial } from '@compta/engine';
import { useMemo } from 'react';
import { Segments } from '@/components/ui/segments';
import { useDossier } from '@/lib/client/dossier';
import { useMemoire } from '@/lib/client/memoire';
import { NotesFrais } from './frais';
import { Paie } from './paie';
import { CartesBtp, Registre, Retraite, Visites } from './suivi';

const VUES = [
  ['paie', 'Paie'],
  ['frais', 'Notes de frais'],
  ['registre', 'Registre du personnel'],
  ['retraite', 'Retraite et prévoyance'],
  ['visites', 'Visites médicales'],
  ['btp', 'Cartes BTP'],
] as const;
const CLES = VUES.map(([k]) => k);

/**
 * Onglet Social : la paie, les notes de frais, le registre du personnel, la retraite et la
 * prévoyance, les visites médicales et les cartes BTP. Le sous-onglet ouvert
 * est gardé par le navigateur, comme en v1.
 */
export function EcranSocial() {
  const { d, y, aujourdhui } = useDossier();
  const [vue, choisir] = useMemoire('sub', CLES, 'paie');
  const E = useMemo(() => ecranSocial(d, y, aujourdhui), [d, y, aujourdhui]);
  return (
    <section aria-label="Social">
      <Segments libelle="Partie de Social" choix={VUES} valeur={vue} choisir={choisir} />
      {vue === 'paie' && <Paie />}
      {vue === 'frais' && <NotesFrais />}
      {vue === 'registre' && <Registre E={E} />}
      {vue === 'retraite' && <Retraite E={E} />}
      {vue === 'visites' && <Visites E={E} />}
      {vue === 'btp' && <CartesBtp E={E} />}
    </section>
  );
}
