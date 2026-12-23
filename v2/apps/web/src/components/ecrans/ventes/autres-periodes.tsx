'use client';

import { facturesCachees, perLab } from '@compta/engine';
import Link from 'next/link';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

/** Rappelle les factures que la période choisie cache, avec un bouton pour les afficher. */
export function AutresPeriodes() {
  const { societeId, d, y, q, choisirPeriode } = useDossier();
  const C = useMemo(() => facturesCachees(d, y, q), [d, y, q]);
  const n = C.reduce((s, c) => s + c.factures.length, 0);
  if (!n) return null;
  return (
    <p
      className="aide flex flex-wrap items-center gap-x-2 gap-y-1.5"
      data-testid="factures-cachees"
    >
      <span>
        La liste montre : {perLab(y, q)}. {n} facture{n > 1 ? 's' : ''} sur une autre période :
      </span>
      {C.map(({ annee, factures }) =>
        annee === null ? (
          factures.map((f) => (
            <Link key={f.id} href={adressePage(societeId, 'ventes', 'facture', f.id)}>
              {f.numero || 'Sans numéro'} (date à corriger)
            </Link>
          ))
        ) : (
          <Button key={annee} variant="outline" size="sm" onClick={() => choisirPeriode(annee, 0)}>
            Voir {annee} ({factures.length})
          </Button>
        ),
      )}
    </p>
  );
}
