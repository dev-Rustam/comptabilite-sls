'use client';

import { ecranResultat, eur } from '@compta/engine';
import { useMemo } from 'react';
import { BarresMois } from '@/components/graphiques/barres-mois';
import { LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { cn } from '@/lib/utils';

/**
 * Onglet Résultat : le bénéfice estimé de l'année et l'impôt, les ventes et
 * les charges mois par mois, le compte de résultat simplifié et la trésorerie
 * des trois prochains mois.
 */
export function EcranResultat() {
  const { d, y, aujourdhui } = useDossier();
  const E = useMemo(() => ecranResultat(d, y, aujourdhui), [d, y, aujourdhui]);
  const mois = useMemo(() => E.mois.map((m) => ({ nom: m.nom, a: m.ca, b: m.ch })), [E]);
  const T = E.tresorerie;

  return (
    <section aria-label="Résultat">
      <div className="border-border grid grid-cols-2 border max-[760px]:grid-cols-1">
        <div className="bg-accent text-accent-foreground p-7">
          <div className="font-semibold" data-testid="resultat-titre">
            {E.titre}
          </div>
          <div
            className="num text-[clamp(44px,6vw,76px)] font-bold whitespace-nowrap"
            data-testid="resultat-montant"
          >
            {eur(E.R.res)}
          </div>
          <p className="mt-1.5 text-[15px]">{E.phrase}</p>
          <p className="mt-1.5 text-[15px]" data-testid="resultat-impot">
            {E.impot}
          </p>
          <div className="mt-[22px]">
            {E.cles.map((c) => (
              <div
                key={c.libelle}
                className="flex justify-between gap-3 border-t border-black/20 py-2 text-[15px]"
              >
                <span>
                  {c.libelle}
                  {c.note && <span className="opacity-70"> · {c.note}</span>}
                </span>
                <b className="whitespace-nowrap">{eur(c.valeur)}</b>
              </div>
            ))}
          </div>
        </div>
        <div className="px-7 py-6">
          <h3>Ventes et charges mois par mois</h3>
          <BarresMois mois={mois} noms={['Ventes HT', 'Charges']} fines />
        </div>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-7 max-tel:grid-cols-1">
        <div>
          <h3>Compte de résultat simplifié</h3>
          <Table data-testid="compte-resultat">
            <tbody>
              {E.lignes.map((l, i) => {
                const Ligne = l.total ? LigneTotal : 'tr';
                return (
                  <Ligne key={i}>
                    <Td className={cn(l.gras && 'font-bold')}>{l.libelle}</Td>
                    <Td droite>{eur(l.valeur)}</Td>
                  </Ligne>
                );
              })}
            </tbody>
          </Table>
        </div>
        <div>
          <h3>Trésorerie des 3 prochains mois</h3>
          <div className="border-border mb-3 border px-5 py-[18px]">
            <small className="text-muted-foreground block text-sm">
              Argent sur le compte aujourd&apos;hui
            </small>
            <div className="num text-[28px] font-bold whitespace-nowrap" data-testid="solde-banque">
              {T.solde}
            </div>
            <small className="text-muted-foreground block text-sm">{T.base}</small>
          </div>
          <Table data-testid="tresorerie">
            <thead>
              <tr>
                <Th>Mois</Th>
                <Th droite>À encaisser</Th>
                <Th droite>Dépenses habituelles</Th>
                <Th droite>TVA à payer</Th>
                <Th droite>Solde prévu</Th>
              </tr>
            </thead>
            <tbody>
              {T.mois.map((m) => (
                <tr key={m.nom}>
                  <Td>{m.nom}</Td>
                  <Td droite>{m.enc}</Td>
                  <Td droite>{m.out}</Td>
                  <Td droite>{m.tva}</Td>
                  <Td droite>
                    <b className={cn(m.alerte && 'alerte')}>{m.fin}</b>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="note">{T.note}</p>
        </div>
      </div>
      <p className="note" data-testid="note-resultat">
        {E.attente && (
          <>
            <span className="alerte">{E.attente.alerte}</span>
            {E.attente.suite}
          </>
        )}
        {E.note}
      </p>
    </section>
  );
}
