'use client';

import { RECUPS, type RecupBis, TAUX_BIS, compteVente, numeroCompte } from '@compta/engine';
import { Select } from '@/components/ui/input';
import type { PartTapee } from '@/lib/saisie-bis';

const texteTaux = (t: number): string => `${String(t).replace('.', ',')} %`;

/** Le taux de TVA d'une part. */
export function ChoixTaux({
  valeur,
  changer,
  libelle,
}: {
  valeur: number;
  changer: (t: number) => void;
  libelle: string;
}) {
  return (
    <Select aria-label={libelle} value={valeur} onChange={(e) => changer(Number(e.target.value))}>
      {TAUX_BIS.map((t) => (
        <option key={t} value={t}>
          {texteTaux(t)}
        </option>
      ))}
    </Select>
  );
}

/** Ce qui est récupéré de cette TVA. Une vente la collecte toute. */
export function ChoixRecup({
  part,
  changer,
  libelle,
}: {
  part: Pick<PartTapee, 'compte' | 'taux' | 'recup'>;
  changer: (r: RecupBis) => void;
  libelle: string;
}) {
  const vente = compteVente(numeroCompte(part.compte));
  return (
    <Select
      aria-label={libelle}
      disabled={vente || !part.taux}
      value={vente ? 'oui' : part.recup}
      onChange={(e) => changer(e.target.value as RecupBis)}
    >
      {vente ? (
        <option value="oui">Collectée</option>
      ) : (
        RECUPS.map(([r, nom]) => (
          <option key={r} value={r}>
            {nom}
          </option>
        ))
      )}
    </Select>
  );
}
