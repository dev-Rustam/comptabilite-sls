'use client';

import {
  COMPTES_VENTILATION,
  type LigneVentilee,
  eur,
  numeroCompte,
  raccourciChoisi,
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
  /** `cle` : le raccourci choisi dans la liste, quand le numéro ne suffit pas. */
  classer: (compte: string, cle: string) => Promise<boolean>;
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
        void classer(numeroCompte(v), raccourciChoisi(v)).then(() => setSaisie(null));
      }}
    />
  );
}

/** Un montant de TVA et, en dessous, le compte où il va, ou la TVA de la facture s'il en manque. */
export function MontantTva({
  montant,
  compte,
  facture = montant,
}: {
  montant: number;
  compte: string;
  /** La TVA écrite sur la facture. */
  facture?: number;
}) {
  const dessous = facture !== montant ? `sur ${eur(facture)}` : montant !== 0 && compte;
  return (
    <>
      {eur(montant)}
      {dessous && <span className="text-muted-foreground block text-xs">{dessous}</span>}
    </>
  );
}
