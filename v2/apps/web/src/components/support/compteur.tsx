'use client';

import { useEffect } from 'react';
import { useSuivi } from '@/lib/client/suivi';
import { DIRECT_SUPPORT, type NouveauSupport } from '@/lib/support';

const CHANGE = 'compta:support-change';

/** À appeler après une réponse : le chiffre des onglets se met à jour sans attendre. */
export const supportChange = (): boolean => window.dispatchEvent(new Event(CHANGE));

/** Les personnes qui attendent une réponse du support, à côté du nom de l'onglet. */
export function CompteurSupport() {
  const { donnees, relire } = useSuivi<NouveauSupport>(
    '/administration/support/nouveau',
    30_000,
    DIRECT_SUPPORT,
  );
  useEffect(() => {
    window.addEventListener(CHANGE, relire);
    return () => window.removeEventListener(CHANGE, relire);
  }, [relire]);
  if (!donnees?.nombre) return null;
  return (
    <span
      data-testid="compteur-support"
      className="bg-accent text-accent-foreground ml-1.5 inline-block min-w-6 rounded-full px-1.5 text-center text-sm font-semibold"
    >
      {donnees.nombre}
      <span className="sr-only"> à traiter</span>
    </span>
  );
}
