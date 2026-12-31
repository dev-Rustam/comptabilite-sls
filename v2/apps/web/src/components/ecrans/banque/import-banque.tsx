'use client';

import {
  type EtatQonto,
  type Modification,
  type OperationLue,
  type OperationPdf,
  QONTO_INJOIGNABLE,
  apercuPdf,
  etatQonto,
  importLines,
  ligneApercu,
  lignesAImporter,
  messageSynchro,
  messagesImport,
  remplacer,
} from '@compta/engine';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Fenetre } from '@/components/ui/dialog';
import { Checkbox, Select } from '@/components/ui/input';
import { Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel, cheminSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Nombre de lignes envoyées d'un coup pendant un import. */
const LOT = 200;

/** Enregistre beaucoup de lignes d'un coup : par lots, avec l'avancement, un seul envoi à la fois. */
export function useLots(): (
  modifications: readonly Modification[],
) => Promise<{ faites: number; interrompu: boolean } | null> {
  const { enregistrer, recharger } = useDossier();
  const dire = useMessage();
  const enCours = useRef(false);
  return async (modifications) => {
    if (enCours.current) {
      dire(messagesImport.dejaEnCours);
      return null;
    }
    enCours.current = true;
    try {
      let faites = 0;
      let interrompu = false;
      for (let i = 0; i < modifications.length && !interrompu; i += LOT) {
        const lot = modifications.slice(i, i + LOT);
        if (await enregistrer(lot, true)) faites += lot.length;
        else interrompu = true;
        if (modifications.length > LOT && !interrompu)
          dire(messagesImport.enCours(faites, modifications.length));
      }
      await recharger();
      return { faites, interrompu };
    } finally {
      enCours.current = false;
    }
  };
}

/** Import d'opérations bancaires dans Banque, sans doublon. */
export function useImportBanque(): (lignes: readonly OperationLue[]) => Promise<void> {
  const { d } = useDossier();
  const dire = useMessage();
  const envoyer = useLots();
  return async (lignes) => {
    const { nouvelles, doublons } = importLines(d, lignes);
    const r = await envoyer(nouvelles.map((l) => remplacer('banque', l.id, l.donnees)));
    if (r) dire(messagesImport.fin(r.faites, doublons, r.interrompu));
  };
}

/** Aperçu d'un relevé PDF : on vérifie le sens de chaque opération avant l'import (`pdfPreview` de la v1). */
export function ApercuReleve({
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
  /** Pas encore de clé : le bouton mène à Société › Connexions. */
  aConnecter?: boolean;
}

const A_CONNECTER: AffichageQonto = {
  texte:
    'Pas encore connectée. Ajoute la clé de cette société : tes paiements, justificatifs et factures fournisseurs arriveront tout seuls.',
  bouton: null,
  occupe: false,
  aConnecter: true,
};

/** Connexion Qonto : où elle en est, et « Synchroniser maintenant ». */
export function ConnexionQonto() {
  const { societeId, moi, recharger } = useDossier();
  const dire = useMessage();
  const chemin = usePathname();
  const connexions = adressePage(societeId, 'societe', 'connexions');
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
    let enCours = false;
    const lire = (): void => {
      appel<EtatQonto>(cheminSociete(societeId, '/qonto'))
        .then((j) => {
          if (!actif) return;
          setEtat(j.configure ? etatQonto(j, Date.now()) : A_CONNECTER);
          // une synchronisation vient de finir : ses opérations apparaissent
          if (enCours && !j.enCours) void recharger();
          enCours = !!j.enCours;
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
  }, [societeId, recharger]);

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
        {etat.aConnecter && !moi.lecture && chemin !== connexions && (
          <Button asChild>
            <Link href={connexions}>Connecter Qonto</Link>
          </Button>
        )}
      </div>
    </Card>
  );
}
