'use client';

import { ecranTva, eur } from '@compta/engine';
import { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';

const COLONNES = [
  'Ventes HT',
  'TVA collectée',
  'Base import',
  'TVA import due',
  'TVA déductible',
  'TVA import déduite',
  'À payer',
] as const;

/** Onglet TVA : l'année mois par mois, et les lignes de la déclaration CA3 de la période. */
export function EcranTva() {
  const { d, y, q } = useDossier();
  const E = useMemo(() => ecranTva(d, y, q), [d, y, q]);
  return (
    <section aria-label="TVA">
      <h2>TVA de l&apos;année {y}</h2>
      <Table data-testid="tableau-tva">
        <thead>
          <tr>
            <Th>Mois</Th>
            {COLONNES.map((c) => (
              <Th key={c} droite>
                {c}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {E.lignes.map(({ libelle, trimestre, t }) => {
            const Ligne = trimestre ? LigneTotal : 'tr';
            return (
              <Ligne key={libelle}>
                <Td>{libelle}</Td>
                {[t.ventesHT, t.coll, t.base, t.auto, t.ded, t.auto, t.net].map((v, i) => (
                  <Td key={i} droite>
                    {eur(v)}
                  </Td>
                ))}
              </Ligne>
            );
          })}
        </tbody>
      </Table>
      {E.attente && (
        <p className="aide alerte mt-3" data-testid="tva-attente">
          {E.attente}
        </p>
      )}
      <Card>
        <h3 data-testid="titre-ca3">{E.titreCa3}</h3>
        <p className="aide">
          Les chiffres à reporter sur ton espace professionnel impots.gouv.fr. La base et la TVA à
          l&apos;import sont normalement déjà préremplies d&apos;après la douane : compare-les avec
          ces chiffres.
        </p>
        <Table data-testid="ca3">
          <tbody>
            {E.ca3.map(([ligne, libelle, montant], i) => (
              <tr key={i}>
                <Td className="font-display w-[4em] font-bold">{ligne}</Td>
                <Td>{libelle}</Td>
                <Td droite>
                  <b>{eur(montant)}</b>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="note">
          Lignes de la déclaration 3310-CA3. Fais valider la déclaration par ton expert-comptable
          avant de l&apos;envoyer.
        </p>
      </Card>
    </section>
  );
}
