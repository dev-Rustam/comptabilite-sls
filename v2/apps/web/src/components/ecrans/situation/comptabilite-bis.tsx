'use client';

import {
  type TvaSituation,
  enregistrerStockCompte,
  eur,
  num,
  perLab,
  stockCompte,
  stockValue,
  tvaSituation,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { EcranComptabilite } from '@/components/ecrans/comptabilite';
import { DossierFiscal } from '@/components/ecrans/societe/bilan-liasse';
import { BarreTitre, Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { AvecBanqueBis, useDossier } from '@/lib/client/dossier';
import { enTexte } from '@/lib/saisie-bis';
import { adressePage } from '@/lib/types';

/** La TVA de la période, taux par taux, telle que Banque bis la donne. */
function TvaDeLaPeriode() {
  const { d, y, q } = useDossier();
  const T: TvaSituation = useMemo(() => tvaSituation(d, y, q), [d, y, q]);
  const lignes: (readonly [string, number | null, number])[] = [
    ...T.ventes.map(
      (v) => [`Ventes à ${String(v.taux).replace('.', ',')} %`, v.ht, v.tva] as const,
    ),
    ...(T.auto ? ([['Achats autoliquidés : TVA due', T.baseAuto, T.auto]] as const) : []),
    ...(T.auto ? ([['La même, déduite', null, -T.auto]] as const) : []),
    ['TVA déductible sur les immobilisations', null, -T.immobilisations],
    ['TVA déductible sur les autres achats', null, -T.autres],
  ];
  return (
    <Card data-testid="tva-bis">
      <h3>TVA de la période · {perLab(y, q)}</h3>
      <Table>
        <thead>
          <tr>
            <Th />
            <Th droite>Hors taxe</Th>
            <Th droite>TVA</Th>
          </tr>
        </thead>
        <tbody>
          {lignes.map(([nom, ht, tva]) => (
            <tr key={nom}>
              <Td>{nom}</Td>
              <Td droite>{ht === null ? '' : eur(ht)}</Td>
              <Td droite>{eur(tva || 0)}</Td>
            </tr>
          ))}
          <LigneTotal>
            <Td>{T.net < 0 ? 'Crédit de TVA' : 'TVA à payer'}</Td>
            <Td />
            <Td droite>{eur(Math.abs(T.net))}</Td>
          </LigneTotal>
        </tbody>
      </Table>
      <p className="note">
        Calculée sur les dates de paiement, avec la TVA validée ou proposée dans Banque bis. Sur la
        déclaration, chaque taux a sa ligne.
      </p>
    </Card>
  );
}

const texteStock = (n: number | null): string => (n === null ? '' : enTexte(n) || '0');

/** Le stock compté à la main, au début et à la fin de l'année. */
function StockCompte() {
  const { d, y, moi, enregistrer } = useDossier();
  const dire = useMessage();
  const [saisie, setSaisie] = useState(() => [y - 1, y].map((a) => texteStock(stockCompte(d, a))));
  const [envoi, setEnvoi] = useState(false);
  const sauver = async (): Promise<void> => {
    const lire = (t = ''): number | null => (t.trim() ? num(t) : null);
    const debut = enregistrerStockCompte(d, y - 1, lire(saisie[0]));
    const [m] = debut;
    const suite = m?.op === 'regler' ? { ...d, situation: m.donnees } : d;
    setEnvoi(true);
    if (await enregistrer(enregistrerStockCompte(suite, y, lire(saisie[1]))))
      dire('Stock enregistré');
    setEnvoi(false);
  };
  return (
    <Card data-testid="stock-compte">
      <h3>Stock compté</h3>
      <p className="aide">
        Le montant de l’inventaire, hors taxe. Laisse vide pour prendre celui des produits du
        dossier ({eur(stockValue(d.bis?.origine ?? d, `${y}-12-31`))} fin {y}). Mets 0 s’il n’y a
        pas de stock.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sauver();
        }}
      >
        <Grille colonnes={3}>
          {[y - 1, y].map((annee, i) => (
            <Champ key={annee} libelle={`Au 31 décembre ${annee}`}>
              <Input
                inputMode="decimal"
                className="text-right"
                disabled={moi.lecture}
                value={saisie[i]}
                onChange={(e) => setSaisie((S) => S.map((t, k) => (k === i ? e.target.value : t)))}
              />
            </Champ>
          ))}
          {!moi.lecture && (
            <div className="tel:pt-6">
              <Button type="submit" variant="outline" disabled={envoi}>
                Enregistrer
              </Button>
            </div>
          )}
        </Grille>
      </form>
    </Card>
  );
}

/** Comptabilité bis : les mêmes documents que Comptabilité, faits seulement avec Banque bis. */
export function ComptabiliteBis({
  page,
  liasse,
  aValider,
}: {
  page: string;
  liasse: boolean;
  aValider: number;
}) {
  const { societeId, d, y, pret } = useDossier();
  if (page === 'bilan-liasse')
    return (
      <AvecBanqueBis>
        <p className="mt-0 text-sm">
          <Link href={adressePage(societeId, 'situation', 'comptabilite')}>← Comptabilité bis</Link>
        </p>
        <BarreTitre
          titre="Bilan et liasse, avec Banque bis"
          sousTitre="Les réponses sont communes avec Société › Bilan et liasse ; les montants viennent de Banque bis"
        />
        <DossierFiscal liasse={liasse} />
      </AvecBanqueBis>
    );
  return (
    <AvecBanqueBis>
      <EcranComptabilite
        titre="Comptabilité bis"
        introduction={
          <p className="aide" data-testid="reste-a-valider">
            Faite seulement avec Banque bis.{' '}
            {aValider > 0 && (
              <>
                <Link href={adressePage(societeId, 'situation')} className="alerte">
                  {aValider} ligne{aValider > 1 ? 's' : ''} de la période à valider
                </Link>{' '}
                : en attendant, {aValider > 1 ? 'elles comptent' : 'elle compte'} avec la
                proposition du logiciel. Les immobilisations et les écritures de fin d’année sont
                communes avec Comptabilité.
              </>
            )}
            {!aValider &&
              'Les immobilisations et les écritures de fin d’année sont communes avec Comptabilité.'}
          </p>
        }
      >
        <TvaDeLaPeriode />
        <StockCompte key={`${pret}-${y}-${JSON.stringify(d.situation)}`} />
      </EcranComptabilite>
    </AvecBanqueBis>
  );
}
