'use client';

import {
  type VenteRefusee,
  importerQuandMeme,
  messageImportVentes,
  raisonRefus,
} from '@compta/engine';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

/**
 * Les factures que l'import a laissées de côté : laquelle porte déjà leur
 * numéro, un lien pour l'ouvrir, et de quoi importer quand même.
 */
export function RefusImport({
  refusees,
  changer,
}: {
  refusees: readonly VenteRefusee[];
  changer: (refusees: VenteRefusee[]) => void;
}) {
  const { societeId, d, y, q, aujourdhui, enregistrer } = useDossier();
  const dire = useMessage();
  const [envoi, setEnvoi] = useState(false);
  if (!refusees.length) return null;
  const s = refusees.length > 1 ? 's' : '';

  const forcer = async (r: VenteRefusee): Promise<void> => {
    setEnvoi(true);
    try {
      const R = importerQuandMeme(d, r, aujourdhui);
      if (!(await enregistrer(R.modifications))) return;
      dire(messageImportVentes(R.ok, R.skip, 0));
      changer(refusees.filter((x) => x !== r));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Card className="mt-0 mb-4" data-testid="refus-import">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="m-0">
          {refusees.length} facture{s} pas importée{s}
        </h3>
        <Button variant="outline" size="sm" onClick={() => changer([])}>
          Fermer
        </Button>
      </div>
      <ul className="m-0 mt-3 list-none p-0">
        {refusees.map((r, i) => (
          <li key={i} className="border-border border-t py-3 text-sm">
            <b className="break-all">{r.lue.fichier?.name ?? `Facture ${r.lue.numero}`}</b>
            <p className="mt-1 mb-2">{raisonRefus(r, y, q)}</p>
            <Actions className="justify-start">
              {r.existante && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={adressePage(societeId, 'ventes', 'facture', r.existante.id)}>
                    Voir cette facture
                  </Link>
                </Button>
              )}
              <Button size="sm" disabled={envoi} onClick={() => void forcer(r)}>
                Importer quand même
              </Button>
            </Actions>
          </li>
        ))}
      </ul>
      <p className="aide mb-0">
        Le numéro lu est faux ? « Importer quand même » crée la facture avec un numéro provisoire, à
        corriger avec « Modifier ».
      </p>
    </Card>
  );
}
