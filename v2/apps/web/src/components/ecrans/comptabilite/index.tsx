'use client';

import {
  AUCUNE_ECRITURE,
  DOCUMENTS_EXPORT,
  type DocumentExport,
  FORMATS_EXPORT,
  type FormatExport,
  avantEnvoi,
  choixExport,
  ecranBalance,
  eur,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Liste } from '@/components/liste';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { LigneTotal, Td } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';
import { BilanEtLiasse, Plaquette } from './bilan';
import { FinAnnee } from './fin-annee';
import { Immobilisations } from './immobilisations';

/** « Télécharger un document » : tous les documents, rangés par catégorie, en PDF ou en CSV. */
function Telecharger({ plaquette }: { plaquette: () => void }) {
  const { y, q } = useDossier();
  const telecharger = useTelechargement();
  const [document, setDocument] = useState<DocumentExport>('comptes');
  const [format, setFormat] = useState<FormatExport>('pdf');
  const [envoi, setEnvoi] = useState(false);
  const C = choixExport(document, format);

  const lancer = async (): Promise<void> => {
    if (document === 'plaquette') {
      plaquette();
      return;
    }
    setEnvoi(true);
    try {
      await telecharger(
        `/exports/${document}?format=${C.format}&annee=${y}&trimestre=${q}`,
        `${document}-${y}.${document === 'fec' ? 'txt' : C.format}`,
      );
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Card className="mt-0" data-testid="telecharger">
      <h3 className="mb-2.5">Télécharger un document</h3>
      <div className="flex flex-wrap items-end gap-2.5">
        <label className="m-0 flex-[1_1_260px] text-sm font-medium">
          <span>Document</span>
          <Select
            className="mt-1"
            value={document}
            onChange={(e) => setDocument(e.target.value as DocumentExport)}
          >
            {DOCUMENTS_EXPORT.map(([categorie, documents]) => (
              <optgroup key={categorie} label={categorie}>
                {documents.map(([cle, libelle]) => (
                  <option key={cle} value={cle}>
                    {libelle}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </label>
        <label className="m-0 text-sm font-medium">
          <span>Format</span>
          <Select
            className="mt-1"
            disabled={C.formatFige}
            value={C.formatAffiche}
            onChange={(e) => setFormat(e.target.value as FormatExport)}
          >
            {FORMATS_EXPORT.map(([cle, libelle]) => (
              <option key={cle} value={cle}>
                {libelle}
              </option>
            ))}
          </Select>
        </label>
        <Button disabled={envoi} onClick={() => void lancer()}>
          Télécharger
        </Button>
      </div>
      <p className="aide mt-2 mb-0" data-testid="aide-export">
        {C.aide}
      </p>
    </Card>
  );
}

/**
 * Onglet Comptabilité : les documents à télécharger, ce qu'il faut vérifier
 * avant de les envoyer, les immobilisations, les écritures de fin d'année, le
 * bilan, la liasse fiscale et la balance. Comptabilité bis est ce même écran, avec le dossier de
 * situation à la place, et ses propres cartes en plus.
 */
export function EcranComptabilite({
  titre = 'Comptabilité',
  introduction,
  children,
}: {
  titre?: string;
  introduction?: ReactNode;
  children?: ReactNode;
}) {
  const { d, y, q } = useDossier();
  const [plaquette, setPlaquette] = useState(false);
  const A = useMemo(() => avantEnvoi(d, y, q), [d, y, q]);
  const B = useMemo(() => ecranBalance(d, y), [d, y]);

  return (
    <section aria-label={titre}>
      <h2>{titre}</h2>
      {introduction}
      <p className="aide" data-testid="periode-export">
        {A.periode}
      </p>
      <Telecharger plaquette={() => setPlaquette(true)} />
      <Card data-testid="avant-envoi">
        <h3 className="mb-2">Avant d&apos;envoyer</h3>
        <ul className="m-0 list-disc pl-5">
          {A.points.map((p, i) => (
            <li key={i}>
              {p.texte}
              {p.alerte && <span className="alerte">{p.alerte}</span>}
              {p.suite}
            </li>
          ))}
        </ul>
      </Card>
      {children}
      <Immobilisations />
      <FinAnnee />
      <BilanEtLiasse plaquette={() => setPlaquette(true)} />
      <Card data-testid="balance">
        <h3>Balance générale {y}</h3>
        {B.lignes.length ? (
          <Liste
            nom="balance"
            empile={false}
            colonnes={[
              { titre: 'Compte' },
              { titre: 'Intitulé' },
              { titre: 'Débit', droite: true },
              { titre: 'Crédit', droite: true },
              { titre: 'Solde', droite: true },
            ]}
            lignes={B.lignes.map((b) => ({
              cle: b.c,
              cases: [b.c, b.intitule, eur(b.de), eur(b.cr), eur(b.solde)],
              rendu: [<b key="c">{b.c}</b>],
            }))}
            pied={
              <LigneTotal>
                <Td>Total</Td>
                <Td>{B.etat}</Td>
                <Td droite>{eur(B.debit)}</Td>
                <Td droite>{eur(B.credit)}</Td>
                <Td />
              </LigneTotal>
            }
          />
        ) : (
          <p className="aide">{AUCUNE_ECRITURE}</p>
        )}
      </Card>
      <p className="note">
        Plan comptable général : 707 ventes, 607 achats de marchandises et droits de douane, 44571
        TVA collectée, 44566 TVA déductible, 4452 TVA autoliquidée, 411 clients, 401 fournisseurs,
        512 banque, 641 et 645 salaires et charges, 421, 431 et 4421 dettes de paie, 471 attente
        pour ce qui n&apos;est pas encore classé. Le FEC suit le format de l&apos;article A47 A-1 du
        livre des procédures fiscales ; le stock de fin d&apos;année reste à passer par ton
        comptable.
      </p>
      {plaquette && <Plaquette fermer={() => setPlaquette(false)} />}
    </section>
  );
}
