'use client';

import {
  type VenteEnMonnaie,
  type VenteRefusee,
  decrireVenteEnMonnaie,
  eur,
  importerEnEuros,
  messageImportVentes,
  raisonRefus,
  totalEnEuros,
} from '@compta/engine';
import { useState } from 'react';
import { Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';

/** Une facture à compléter : ce qui est écrit dessus, et ses montants en euros à taper. */
function VenteACompleter({
  vente,
  fini,
}: {
  vente: VenteEnMonnaie;
  /** Appelé une fois la facture importée, ou refusée parce que son numéro est déjà pris. */
  fini: (refusees: VenteRefusee[]) => void;
}) {
  const { d, y, q, aujourdhui, enregistrer } = useDossier();
  const dire = useMessage();
  const [envoi, setEnvoi] = useState(false);
  const [saisie, setSaisie] = useState({
    ht: '',
    // pas de TVA sur la facture : il n'y en a pas non plus en euros
    tva: vente.montants?.tva === 0 ? '0' : '',
  });
  const { lue } = vente;
  const existante = lue.numero ? d.factures.find((f) => f.numero === lue.numero) : undefined;

  const importer = async (): Promise<void> => {
    const r = importerEnEuros(d, vente, saisie, aujourdhui);
    if (!r.ok) {
      dire(r.message);
      return;
    }
    const R = r.import;
    setEnvoi(true);
    try {
      if (!(await enregistrer(R.modifications))) return;
      dire(messageImportVentes(R.ok, R.skip, 0));
      fini(R.refusees);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <li className="border-border border-t py-3 text-sm">
      <b className="break-all">{lue.fichier?.name}</b>
      <p className="mt-1 mb-2">{decrireVenteEnMonnaie(vente)}</p>
      {existante && <p className="mt-1 mb-2">{raisonRefus({ lue, existante }, y, q)}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void importer();
        }}
      >
        <Grille>
          <Champ libelle="HT en euros">
            <Input
              inputMode="decimal"
              value={saisie.ht}
              onChange={(e) => setSaisie((s) => ({ ...s, ht: e.target.value }))}
            />
          </Champ>
          <Champ libelle="TVA en euros">
            <Input
              inputMode="decimal"
              value={saisie.tva}
              onChange={(e) => setSaisie((s) => ({ ...s, tva: e.target.value }))}
            />
          </Champ>
        </Grille>
        <p className="mt-1 mb-2">
          Total TTC : <b>{eur(totalEnEuros(saisie).ttc)}</b>
        </p>
        <Actions className="justify-start">
          <Button type="submit" size="sm" disabled={envoi}>
            Importer en euros
          </Button>
          {lue.fichier && (
            <Button variant="outline" size="sm" asChild>
              <a href={adresseFichier(lue.fichier.id)} target="_blank" rel="noopener noreferrer">
                Voir la facture
              </a>
            </Button>
          )}
          <Button variant="outline" size="sm" disabled={envoi} onClick={() => fini([])}>
            Ne pas importer
          </Button>
        </Actions>
      </form>
    </li>
  );
}

/**
 * Les factures choisies pour l'import qui ne sont pas en euros : elles ne sont
 * enregistrées qu'une fois leurs montants tapés en euros.
 */
export function VentesEnMonnaie({
  ventes,
  changer,
  refuser,
}: {
  ventes: readonly VenteEnMonnaie[];
  changer: (suite: (avant: VenteEnMonnaie[]) => VenteEnMonnaie[]) => void;
  refuser: (refusees: VenteRefusee[]) => void;
}) {
  if (!ventes.length) return null;
  const n = ventes.length;
  return (
    <Card className="mt-0 mb-4" data-testid="ventes-en-monnaie">
      <h3 className="m-0">
        {n} facture{n > 1 ? 's' : ''} dans une autre monnaie que l&apos;euro
      </h3>
      <p className="aide mt-2">
        Tape les montants en euros pour importer. Le logiciel ne choisit pas de taux de change à ta
        place. Tant que ce n&apos;est pas fait, rien n&apos;est enregistré : si tu quittes cette
        page, il faudra refaire l&apos;import.
      </p>
      <ul className="m-0 mt-3 list-none p-0">
        {ventes.map((v) => (
          <VenteACompleter
            key={v.lue.fichier?.id}
            vente={v}
            fini={(refusees) => {
              changer((avant) => avant.filter((x) => x !== v));
              if (refusees.length) refuser(refusees);
            }}
          />
        ))}
      </ul>
    </Card>
  );
}
