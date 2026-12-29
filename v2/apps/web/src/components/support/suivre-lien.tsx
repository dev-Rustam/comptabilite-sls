'use client';

import { useEffect } from 'react';
import { PageMenthe } from '@/components/cadre/page-menthe';
import { suivreLien } from '@/lib/client/ouvrir';

/** Repart tout de suite vers la page demandée par le lien d'un mail. */
export function SuivreLien() {
  useEffect(() => window.location.replace(suivreLien(window.location.hash)), []);
  return (
    <PageMenthe titre="Ma compta">
      <p className="m-0">Ouverture…</p>
    </PageMenthe>
  );
}
