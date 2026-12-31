'use client';

import {
  COMPTES_VENTILATION,
  type CompteProposePar,
  type GenreVentilation,
  type LigneVentilee,
  type ResultatSaisie,
  apercuEcritures,
  accLab,
  eur,
  num,
  numeroCompte,
  r2,
  raccourciChoisi,
  resteVentilation,
  texteCompte,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { cn } from '@/lib/utils';

interface LigneSaisie {
  compte: string;
  libelle: string;
  ht: string;
  tva: string;
}

const montant = (n: number): string => (n ? n.toFixed(2).replace('.', ',') : '');

const enSaisie = (l: LigneVentilee): LigneSaisie => ({
  compte: texteCompte(l.compte),
  libelle: l.libelle,
  ht: montant(l.ht),
  tva: montant(l.tva),
});

const lues = (S: readonly LigneSaisie[]): LigneVentilee[] =>
  S.map((s) => ({
    compte: numeroCompte(s.compte),
    cle: raccourciChoisi(s.compte),
    libelle: s.libelle,
    ht: r2(num(s.ht)),
    tva: r2(num(s.tva)),
  }));

/** Le document dont on montre les écritures. */
export interface DocumentVentile {
  collection: 'factures' | 'achats' | 'banque';
  id: string;
}

/**
 * La ventilation d'un document : sur quels comptes son montant se répartit.
 * Elle est remplie d'avance ; on peut changer le compte, ou couper le montant
 * en plusieurs lignes. En dessous, les écritures comptables suivent la saisie.
 */
export function EditeurVentilation({
  genre,
  document,
  depart,
  total,
  essayer,
  proposer,
  compteTva,
  tvaAcceptee,
  avis = '',
}: {
  genre: GenreVentilation;
  document: DocumentVentile;
  depart: readonly LigneVentilee[];
  /** Ce qu'il faut répartir : le hors taxe, ou le montant de l'opération bancaire. */
  total: number;
  /** Ce que donnerait cette ventilation : un refus expliqué, ou ce qu'il faut enregistrer. */
  essayer: (L: LigneVentilee[]) => ResultatSaisie;
  proposer: () => CompteProposePar;
  /** Compte de TVA du document, montré pour information. */
  compteTva: string;
  /** Pour la banque : ce compte peut-il porter de la TVA ? */
  tvaAcceptee?: (compte: string) => boolean;
  /** Quand le compte de départ n'est qu'une proposition : sa raison. */
  avis?: string;
}) {
  const { d, valider, moi } = useDossier();
  const avecTva = genre === 'banque';
  const [S, setS] = useState<LigneSaisie[]>(() => depart.map(enSaisie));
  const [raison, setRaison] = useState(avis);
  const [envoi, setEnvoi] = useState(false);

  const L = lues(S);
  const seule = S.length === 1 && !avecTva;
  const reparti = r2(L.reduce((s, l) => s + l.ht + (avecTva ? l.tva : 0), 0));
  const reste = seule ? 0 : r2(total - reparti);
  const essai = essayer(L);
  const cle = JSON.stringify(L);
  const ecritures = useMemo(
    () =>
      essai.ok ? apercuEcritures(d, essai.modifications, document.collection, document.id) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `cle` résume les lignes tapées
    [d, cle, document.collection, document.id],
  );

  const changer = (i: number, suite: Partial<LigneSaisie>): void =>
    setS((X) => X.map((l, k) => (k === i ? { ...l, ...suite } : l)));

  /** Un seul compte pour tout le montant. */
  const auto = (): void => {
    const p = proposer();
    const [premiere] = depart;
    const tva = depart.length === 1 && avecTva ? (premiere?.tva ?? 0) : 0;
    const garde = !tvaAcceptee || tvaAcceptee(p.compte) ? tva : 0;
    setS([enSaisie({ compte: p.compte, libelle: '', ht: r2(total - garde), tva: garde })]);
    setRaison(p.raison);
  };

  const ajouter = (): void => {
    setRaison('');
    setS((X) => {
      // la première ligne perd son « tout le montant » : elle montre maintenant sa part
      const base = seule ? [{ ...(X[0] as LigneSaisie), ht: montant(total) }] : X;
      const reste = r2(total - lues(base).reduce((s, l) => s + l.ht + (avecTva ? l.tva : 0), 0));
      return [...base, { compte: '', libelle: '', ht: montant(reste), tva: '' }];
    });
  };

  return (
    <section
      aria-label="Ventilation"
      data-testid="ventilation"
      className="border-border mt-5 border-t pt-4"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0">Ventilation</h3>
        {!moi.lecture && (
          <Button variant="outline" size="sm" onClick={auto}>
            Ventiler automatiquement
          </Button>
        )}
      </div>
      {raison && (
        <p className="aide mt-0 mb-2" role="status">
          Proposition à enregistrer : {raison}.
        </p>
      )}
      <fieldset disabled={moi.lecture} className="m-0 border-0 p-0">
        {S.map((l, i) => (
          <div key={i} data-testid="ligne-ventilation" className="border-border mb-3 border-b pb-1">
            <div className="flex items-end gap-2">
              <Champ libelle="Compte" className="flex-1">
                <ChoixCompte
                  libelle={`Compte de la ligne ${i + 1}`}
                  valeur={l.compte}
                  filtre={COMPTES_VENTILATION[genre]}
                  className="w-full min-w-0"
                  changer={(v) => changer(i, { compte: v })}
                />
              </Champ>
              {S.length > 1 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mb-3"
                  aria-label={`Retirer la ligne ${i + 1}`}
                  onClick={() => setS((X) => X.filter((_, k) => k !== i))}
                >
                  ✕
                </Button>
              )}
            </div>
            <div
              className={cn(
                'max-tel:grid-cols-2 grid gap-2',
                avecTva ? 'grid-cols-[1fr_120px_110px]' : 'grid-cols-[1fr_130px]',
              )}
            >
              <Champ libelle="Libellé" className="max-tel:col-span-2">
                <Input
                  value={l.libelle}
                  onChange={(e) => changer(i, { libelle: e.target.value })}
                />
              </Champ>
              <Champ libelle="Montant HT">
                <Input
                  inputMode="decimal"
                  readOnly={seule}
                  className={cn('text-right', seule && 'opacity-70')}
                  value={seule ? montant(total) : l.ht}
                  onChange={(e) => changer(i, { ht: e.target.value })}
                />
              </Champ>
              {avecTva && (
                <Champ libelle="TVA">
                  <Input
                    inputMode="decimal"
                    className="text-right"
                    value={l.tva}
                    onChange={(e) => changer(i, { tva: e.target.value })}
                  />
                </Champ>
              )}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Button variant="outline" size="sm" onClick={ajouter}>
            Ajouter une ligne
          </Button>
          <span className={cn(reste && 'alerte')} data-testid="reste-ventilation">
            {reste ? resteVentilation(reste) : `${eur(total)} répartis`}
          </span>
        </div>
      </fieldset>
      {compteTva && <p className="aide mt-3 mb-0">Compte de TVA : {compteTva}</p>}
      {!moi.lecture && (
        <Button
          className="mt-3"
          disabled={envoi}
          onClick={() => {
            setEnvoi(true);
            void valider(essai).finally(() => setEnvoi(false));
          }}
        >
          Enregistrer la ventilation
        </Button>
      )}
      <h4 className="mt-5 mb-1 text-sm font-semibold">Écritures comptables</h4>
      {ecritures.length ? (
        <div data-testid="ecritures">
          <Table>
            <thead>
              <tr>
                <Th>Compte</Th>
                <Th droite>Débit</Th>
                <Th droite>Crédit</Th>
              </tr>
            </thead>
            <tbody>
              {ecritures.map((e, i) => (
                <tr key={i}>
                  <Td>
                    <b>{e.c}</b> {accLab(e.c)}
                  </Td>
                  <Td droite>{e.de ? eur(e.de) : ''}</Td>
                  <Td droite>{e.cr ? eur(e.cr) : ''}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : (
        <p className="aide m-0">
          {essai.ok ? 'Aucune écriture : le montant est à zéro.' : essai.message}
        </p>
      )}
    </section>
  );
}
