'use client';

import {
  COMPTES_VENTILATION,
  type LigneVentilee,
  eur,
  numeroCompte,
  resumeVentilation,
} from '@compta/engine';
import { useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { Badge } from '@/components/ui/badge';
import { useDossier } from '@/lib/client/dossier';

/**
 * Le compte d'un document dans sa liste : on peut le changer sur place. Une
 * ventilation sur plusieurs comptes se change dans la page du document.
 */
export function CompteLigne({
  nom,
  lignes,
  genre,
  classer,
}: {
  nom: string;
  lignes: readonly LigneVentilee[];
  genre: 'vente' | 'achat';
  classer: (compte: string) => Promise<boolean>;
}) {
  const { moi } = useDossier();
  const enregistre = resumeVentilation(lignes);
  const [saisie, setSaisie] = useState<string | null>(null);
  if (lignes.length > 1) return <Badge variant="ok">{enregistre}</Badge>;
  if (moi.lecture) return <>{enregistre}</>;
  return (
    <ChoixCompte
      libelle={nom}
      valeur={saisie ?? enregistre}
      filtre={COMPTES_VENTILATION[genre]}
      className="w-full min-w-[12em] px-2 py-1.5 text-sm"
      changer={setSaisie}
      valider={(v) => {
        // le texte tapé laisse la place à ce qui est enregistré, ou à l'ancien compte en cas de refus
        void classer(numeroCompte(v)).then(() => setSaisie(null));
      }}
    />
  );
}

/** Un montant de TVA et, en dessous, le compte où il va. */
export function MontantTva({ montant, compte }: { montant: number; compte: string }) {
  return (
    <>
      {eur(montant)}
      {montant !== 0 && <span className="text-muted-foreground block text-xs">{compte}</span>}
    </>
  );
}
