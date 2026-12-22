'use client';

import {
  type EtatQonto,
  type FichierJoint,
  type OperationLue,
  type OperationPdf,
  QONTO_INJOIGNABLE,
  apercuPdf,
  aucuneLigneBancaire,
  ecranBanque,
  estRelevePdf,
  etatQonto,
  eur,
  frDate,
  importLines,
  ligneApercu,
  lignesAImporter,
  messageSynchro,
  messagesBanque,
  messagesImport,
  parseCsv,
  remplacer,
  texteCsv,
} from '@compta/engine';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonFichiers } from '@/components/outils';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { Fenetre } from '@/components/ui/dialog';
import { Checkbox, Select } from '@/components/ui/input';
import { Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier, appel, cheminSociete, envoyerOctets } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adresseOnglet } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Nombre de lignes envoyées d'un coup pendant un import. */
const LOT = 200;

/** Import d'opérations bancaires : sans doublon, par lots, avec l'avancement. */
export function useImportBanque(): (lignes: readonly OperationLue[]) => Promise<void> {
  const { d, enregistrer, recharger } = useDossier();
  const dire = useMessage();
  const enCours = useRef(false);
  return async (lignes) => {
    if (enCours.current) {
      dire(messagesImport.dejaEnCours);
      return;
    }
    enCours.current = true;
    try {
      const { nouvelles, doublons } = importLines(d, lignes);
      let faites = 0;
      let interrompu = false;
      for (let i = 0; i < nouvelles.length && !interrompu; i += LOT) {
        const lot = nouvelles.slice(i, i + LOT);
        const ok = await enregistrer(
          lot.map((l) => remplacer('banque', l.id, l.donnees)),
          true,
        );
        if (ok) faites += lot.length;
        else interrompu = true;
        if (nouvelles.length > LOT && !interrompu) dire(messagesImport.enCours(faites, nouvelles.length));
      }
      await recharger();
      dire(messagesImport.fin(faites, doublons, interrompu));
    } finally {
      enCours.current = false;
    }
  };
}

/** Aperçu d'un relevé PDF : on vérifie le sens de chaque opération avant l'import (`pdfPreview` de la v1). */
function ApercuReleve({
  nom,
  operations,
  fermer,
  importer,
}: {
  nom: string;
  operations: OperationPdf[];
  fermer: () => void;
  importer: (lignes: OperationLue[]) => void;
}) {
  const [choix, setChoix] = useState(() =>
    operations.map((l) => ({ coche: l.ok, sens: l.sens ?? '' })),
  );
  const [erreur, setErreur] = useState('');
  const changer = (i: number, suite: Partial<{ coche: boolean; sens: string }>): void =>
    setChoix((C) => C.map((c, k) => (k === i ? { ...c, ...suite } : c)));

  return (
    <Fenetre titre={`Relevé PDF : ${nom}`} ouverte fermer={fermer} large>
      <p className="aide">{apercuPdf(operations.length)}</p>
      <div className="max-h-[55vh] overflow-auto">
        <Table>
          <thead>
            <tr>
              <Th />
              <Th>Date</Th>
              <Th>Libellé</Th>
              <Th droite>Montant</Th>
              <Th>Sens</Th>
            </tr>
          </thead>
          <tbody>
            {operations.map((l, i) => {
              const a = ligneApercu(l);
              return (
                <tr key={i}>
                  <Td>
                    <Checkbox
                      aria-label={`Importer ${a.libelle}`}
                      checked={choix[i]?.coche ?? false}
                      onChange={(e) => changer(i, { coche: e.target.checked })}
                    />
                  </Td>
                  <Td className="whitespace-nowrap">{a.date}</Td>
                  <Td>{a.libelle}</Td>
                  <Td droite>{a.montant}</Td>
                  <Td>
                    <Select
                      aria-label={`Sens de ${a.libelle}`}
                      className={cn(
                        'w-auto px-2 py-1.5 text-sm',
                        !choix[i]?.sens && 'border-destructive',
                      )}
                      value={choix[i]?.sens ?? ''}
                      onChange={(e) => changer(i, { sens: e.target.value })}
                    >
                      <option value="">À choisir</option>
                      <option value="D">Dépense</option>
                      <option value="C">Rentrée</option>
                    </Select>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </div>
      <p className="aide alerte" role="alert">
        {erreur}
      </p>
      <div className="mt-3 flex gap-2.5">
        <Button
          onClick={() => {
            const r = lignesAImporter(operations, choix);
            if (!r.ok) {
              setErreur(r.erreur);
              return;
            }
            fermer();
            importer(r.lignes);
          }}
        >
          Importer
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </div>
    </Fenetre>
  );
}

interface AffichageQonto {
  texte: string;
  bouton: string | null;
  occupe: boolean;
}

/** Connexion Qonto : où elle en est, et « Synchroniser maintenant ». */
function ConnexionQonto() {
  const { societeId, recharger } = useDossier();
  const dire = useMessage();
  const [etat, setEtat] = useState<AffichageQonto>({
    texte: 'Vérification…',
    bouton: null,
    occupe: false,
  });
  const [synchro, setSynchro] = useState(false);
  const verifier = useRef<() => void>(() => undefined);

  useEffect(() => {
    let actif = true;
    let bientot: ReturnType<typeof setTimeout> | undefined;
    const lire = (): void => {
      appel<EtatQonto>(cheminSociete(societeId, '/qonto'))
        .then((j) => {
          if (!actif) return;
          setEtat(etatQonto(j, Date.now()));
          // pendant une synchronisation, l'état est relu toutes les 4 secondes
          if (j.enCours) bientot = setTimeout(lire, 4000);
        })
        .catch(() => undefined);
    };
    verifier.current = lire;
    const depart = setTimeout(lire, 800);
    const rythme = setInterval(lire, 120_000);
    return () => {
      actif = false;
      clearTimeout(depart);
      clearTimeout(bientot);
      clearInterval(rythme);
    };
  }, [societeId]);

  const synchroniser = async (): Promise<void> => {
    setSynchro(true);
    try {
      const j = await appel<Parameters<typeof messageSynchro>[0]>(
        cheminSociete(societeId, '/qonto/synchroniser'),
        { methode: 'POST' },
      );
      dire(messageSynchro(j));
      await recharger();
    } catch (e) {
      dire(e instanceof ErreurApi && e.statut === 403 ? e.message : QONTO_INJOIGNABLE);
    }
    setSynchro(false);
    verifier.current();
  };

  return (
    <Card className="mt-0 mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h3 className="mb-1">Connexion Qonto</h3>
          <div className="aide m-0" data-testid="etat-qonto">
            {etat.texte}
          </div>
        </div>
        {etat.bouton && (
          <Button disabled={etat.occupe || synchro} onClick={() => void synchroniser()}>
            {synchro ? 'Synchronisation…' : etat.bouton}
          </Button>
        )}
      </div>
    </Card>
  );
}

/** Le libellé d'une opération, avec « Voir la facture » quand un fichier lui est relié. */
export function LibelleBanque({
  libelle,
  voir,
}: {
  libelle: string | undefined;
  voir: FichierJoint | null;
}) {
  return (
    <>
      {libelle}
      {voir && (
        <>
          {' '}
          <a
            className={badgeVariants({ variant: 'ok' })}
            href={adresseFichier(voir.id)}
            target="_blank"
            rel="noopener noreferrer"
            title={voir.name ?? ''}
          >
            Voir la facture
          </a>
        </>
      )}
    </>
  );
}

/** Onglet Banque : on importe et on consulte ; le classement se fait dans Justificatifs. */
export function EcranBanque() {
  const { societeId, d, y, q } = useDossier();
  const dire = useMessage();
  const importer = useImportBanque();
  const [apercu, setApercu] = useState<{ nom: string; operations: OperationPdf[] } | null>(null);
  const [lecture, setLecture] = useState(false);
  const E = useMemo(() => ecranBanque(d, y, q), [d, y, q]);
  const vide = aucuneLigneBancaire(q);
  const justificatifs = adresseOnglet(societeId, 'justificatifs');

  const choisir = async (f: File): Promise<void> => {
    if (estRelevePdf(f.name, f.type)) {
      dire(messagesImport.lecturePdf);
      setLecture(true);
      try {
        const r = await envoyerOctets<{ operations: OperationPdf[] }>(
          cheminSociete(societeId, `/banque/releve?annee=${y}`),
          f,
          'application/pdf',
        );
        setApercu({ nom: f.name, operations: r.operations });
      } catch (e) {
        dire(e instanceof ErreurApi ? e.message : messagesImport.pdfIllisible(''));
      } finally {
        setLecture(false);
      }
      return;
    }
    const lignes = parseCsv(texteCsv(new Uint8Array(await f.arrayBuffer())));
    if (!lignes?.length) {
      dire(messagesImport.csvNonReconnu);
      return;
    }
    await importer(lignes);
  };

  return (
    <section aria-label="Banque">
      <BarreTitre titre="Relevé bancaire">
        <BoutonFichiers
          accept=".csv,text/csv,.pdf,application/pdf"
          choisir={(f) => f[0] && void choisir(f[0])}
          disabled={lecture}
          nom="import-banque"
        >
          Importer un relevé (CSV ou PDF)
        </BoutonFichiers>
      </BarreTitre>
      <ConnexionQonto />
      <p className="aide">
        Dépose ton relevé en CSV ou en PDF, téléchargé depuis ton espace bancaire. Le CSV est le
        plus fiable ; pour un PDF, tu vérifies les lignes avant l&apos;import. Le classement des
        opérations se fait dans l&apos;onglet Justificatifs.
      </p>
      {E.lignes.length === 0 ? (
        <Vide titre={vide.titre}>{vide.texte}</Vide>
      ) : (
        <>
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="aide m-0" data-testid="phrase-banque">
              {E.phraseBanque}
            </div>
            {E.aClasser > 0 && (
              <Button asChild>
                <Link href={justificatifs}>{messagesBanque.classer}</Link>
              </Button>
            )}
          </div>
          <Liste
            nom="banque"
            colonnes={[
              { titre: 'Date' },
              { titre: 'Libellé' },
              { titre: 'Montant', droite: true },
              { titre: 'Classement' },
            ]}
            lignes={E.lignes.map(({ b, m, voir, classement }) => ({
              cle: b.id,
              cases: [
                frDate(b.date),
                b.libelle,
                eur(m),
                classement ?? messagesBanque.aClasser,
              ],
              rendu: [
                undefined,
                <LibelleBanque key="l" libelle={b.libelle} voir={voir} />,
                <span key="m" className={m < 0 ? undefined : 'font-semibold'}>
                  {eur(m)}
                </span>,
                classement ? (
                  <Badge variant="ok">{classement}</Badge>
                ) : (
                  <Link href={justificatifs} className={badgeVariants({ variant: 'no' })}>
                    {messagesBanque.aClasser}
                  </Link>
                ),
              ],
            }))}
          />
        </>
      )}
      {apercu && (
        <ApercuReleve
          nom={apercu.nom}
          operations={apercu.operations}
          fermer={() => setApercu(null)}
          importer={(lignes) => void importer(lignes)}
        />
      )}
    </section>
  );
}
