'use client';

import {
  type DocumentLu,
  type FichierDepose,
  type LectureDepart,
  type LectureStatuts,
  type MoyenLecture,
  type PointFiscal,
  type PropositionDepart,
  type SoldeTiers,
  type SourceFiscale,
  departActuel,
  estRefus,
  etatFiscal,
  lireFec,
  manqueAssocie,
  num,
  proposerDepart,
  sansAssocies,
  texteCsv,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { BoutonFichiers } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErreurApi, appel, cheminSociete, envoyerFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  FenetreAssocie,
  FenetreCapital,
  FenetreChoix,
  FenetreDepart,
  FenetreNouvelle,
  FenetreStatuts,
  TableAssocies,
} from './bilan-liasse-fenetres';

const PDF_ET_PHOTOS = '.pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*';
const FEC = '.txt,.csv,.tsv,.tab,text/plain,text/csv';

const MESSAGES = {
  lectureStatuts:
    'Lecture des statuts… (un document scanné peut prendre deux ou trois minutes, reste sur cette page)',
  lectureDepart: 'Lecture du document…',
  impossible: "Le document n'a pas pu être lu. Réessaie dans un instant.",
  verifier: 'Voici ce qui a été lu. Vérifie, corrige si besoin, puis enregistre.',
  verifierIa: "Voici ce que l'IA a lu dans ta liasse : compare chaque montant avant d'enregistrer.",
  main: "Recopie les montants du dernier bilan. Laisse vide ce qui n'y est pas.",
} as const;

/** Ce que rend `POST …/dossier-fiscal/lire`. */
type Lue =
  | { type: 'statuts'; lecture: LectureStatuts; moyen: MoyenLecture }
  | { type: 'liasse'; lecture: LectureDepart; moyen: MoyenLecture };

/** La fenêtre ouverte. */
type Ouverte =
  | { nom: 'capital' | 'nouvelle' | 'choix' }
  | { nom: 'associe'; rang: number | null }
  | { nom: 'statuts'; lecture: LectureStatuts; moyen: MoyenLecture; doc: DocumentLu }
  | {
      nom: 'depart';
      proposition: PropositionDepart;
      origine: SourceFiscale;
      tiers: readonly SoldeTiers[];
      doc: DocumentLu | null;
      conseil: string;
    };

/** Où en est le dossier : une barre qui se remplit et la phrase qui va avec. */
export function Avancement({ remplis, total }: { remplis: number; total: number }) {
  return (
    <div
      role="progressbar"
      aria-label="Informations remplies"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={remplis}
      className="bg-muted border-border h-3 w-full overflow-hidden rounded-full border"
    >
      <div className="bg-accent h-full" style={{ width: `${(remplis / total) * 100}%` }} />
    </div>
  );
}

function Point({ p, faire }: { p: PointFiscal; faire: ReactNode }) {
  return (
    <li
      className="border-border grid grid-cols-[22px_minmax(0,1fr)_auto] items-start gap-x-2.5 border-b py-3 last:border-b-0"
      data-testid={'point-' + p.cle}
      data-rempli={p.rempli}
    >
      <span
        aria-hidden
        className={cn(
          'mt-0.5 grid size-[20px] place-items-center rounded-full border text-xs font-bold',
          p.rempli
            ? 'border-accent bg-accent text-accent-foreground'
            : 'border-muted-foreground border-dashed',
        )}
      >
        {p.rempli && '✓'}
      </span>
      <div>
        <b className="block">{p.libelle}</b>
        <span className="block text-sm break-words">{p.rempli ? p.valeur : p.manque}</span>
        <span className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          {p.source && <Badge>{p.source}</Badge>}
          {p.cases}
        </span>
      </div>
      <div>{faire}</div>
    </li>
  );
}

/** Société › Bilan et liasse : deux documents à déposer, et tout ce qu'il reste à remplir. */
export function DossierFiscal() {
  const { d, y, moi, pret, societeId, aujourdhui } = useDossier();
  const [ouverte, setOuverte] = useState<Ouverte | null>(null);
  const [lecture, setLecture] = useState<'' | 'statuts' | 'depart'>('');
  const [erreur, setErreur] = useState<{ quoi: 'statuts' | 'depart'; texte: string } | null>(null);
  const E = useMemo(() => etatFiscal(d, y), [d, y]);
  if (!pret) return null;

  const fermer = (): void => setOuverte(null);
  const peut = !moi.lecture;
  const associes = d.fiscal.associes ?? [];
  const deposes = d.documents.filter((x) => x.type === 'statuts' && !x.archive && x.fichier);
  const statutsDeposes = deposes.at(-1);
  const departFait = E.groupes.some((g) => g.points.some((p) => p.cle === 'depart' && p.rempli));
  const statutsLus = Object.values(d.fiscal.sources ?? {}).includes('statuts');

  const travailler = (quoi: 'statuts' | 'depart', travail: () => Promise<void>): void => {
    setErreur(null);
    setLecture(quoi);
    travail()
      .catch((e: unknown) =>
        setErreur({
          quoi,
          texte: e instanceof ErreurApi && e.message ? e.message : MESSAGES.impossible,
        }),
      )
      .finally(() => setLecture(''));
  };
  const ranger = async (f: File): Promise<FichierDepose> => {
    const r = await envoyerFichier(societeId, f);
    return { id: r.id, name: f.name, type: f.type || '', size: f.size };
  };
  const lire = async (type: 'statuts' | 'liasse', fichier: FichierDepose): Promise<void> => {
    const r = await appel<Lue>(cheminSociete(societeId, '/dossier-fiscal/lire'), {
      corps: { type, fileId: fichier.id },
    });
    const doc = { fichier, maintenant: new Date().toISOString(), aujourdhui };
    if (r.type === 'statuts') setOuverte({ nom: 'statuts', ...r, doc });
    else
      setOuverte({
        nom: 'depart',
        proposition: proposerDepart(d, r.lecture, y),
        origine: 'liasse',
        tiers: [],
        doc,
        conseil: r.moyen === 'ia' ? MESSAGES.verifierIa : MESSAGES.verifier,
      });
  };
  const lireStatuts = (f: File): void =>
    travailler('statuts', async () => lire('statuts', await ranger(f)));
  const lireLiasse = (f: File): void =>
    travailler('depart', async () => lire('liasse', await ranger(f)));
  // le FEC est lu ici, dans le navigateur : il n'est pas envoyé au serveur
  const lireLeFec = (f: File): void =>
    travailler('depart', async () => {
      const r = lireFec(texteCsv(new Uint8Array(await f.arrayBuffer())), f.name);
      if (estRefus(r)) {
        setErreur({ quoi: 'depart', texte: r.refus });
        return;
      }
      setOuverte({
        nom: 'depart',
        proposition: proposerDepart(d, r, y),
        origine: 'fec',
        tiers: r.tiers,
        doc: null,
        conseil: MESSAGES.verifier,
      });
    });
  const taper = (): void =>
    setOuverte({
      nom: 'depart',
      proposition: departActuel(d, y),
      origine: 'saisie',
      tiers: d.ouv.tiers ?? [],
      doc: null,
      conseil: MESSAGES.main,
    });
  const ouvrirDepart = (): void => {
    if (d.ouv.nouvelle === 'oui') setOuverte({ nom: 'nouvelle' });
    else if (departFait) taper();
    else setOuverte({ nom: 'choix' });
  };

  const lien = (
    texte: string,
    onglet: 'societe' | 'banque' | 'comptabilite' | 'ventes' | 'achats',
    ...suite: string[]
  ): ReactNode => (
    <Button asChild size="sm" variant="outline">
      <Link href={adressePage(societeId, onglet, ...suite)}>{texte}</Link>
    </Button>
  );
  const faire = (p: PointFiscal): ReactNode => {
    if (p.action === 'infos') return lien(p.rempli ? 'Voir' : 'Compléter', 'societe');
    if (p.action === 'banque') return p.rempli ? null : lien('Ouvrir la banque', 'banque');
    if (p.action === 'bilan') return lien('Voir le bilan', 'comptabilite');
    if (p.action === 'clients') return lien(p.rempli ? 'Voir' : 'Compléter', 'ventes', 'comptes');
    if (p.action === 'fournisseurs')
      return lien(p.rempli ? 'Voir' : 'Compléter', 'achats', 'comptes');
    if (!peut) return null;
    const actions: Record<'capital' | 'associes' | 'depart', () => void> = {
      capital: () => setOuverte({ nom: 'capital' }),
      associes: () => {
        // le premier associé à compléter, ou un nouveau
        const rang = associes.findIndex((a) => manqueAssocie(a, num(d.fiscal.parts)).length > 0);
        setOuverte({ nom: 'associe', rang: rang < 0 ? null : rang });
      },
      depart: ouvrirDepart,
    };
    if (p.cle === 'associes' && p.rempli) return null;
    return (
      <Button size="sm" variant="outline" onClick={actions[p.action]}>
        {p.rempli ? 'Modifier' : 'Compléter'}
      </Button>
    );
  };

  const boutonsDepart = (
    <>
      <BoutonFichiers
        accept={FEC}
        choisir={([f]) => {
          fermer();
          if (f) lireLeFec(f);
        }}
        variante={departFait ? 'outline' : 'default'}
        disabled={!!lecture}
        nom="fichier-fec"
      >
        Déposer le FEC
      </BoutonFichiers>
      <BoutonFichiers
        accept={PDF_ET_PHOTOS}
        choisir={([f]) => {
          fermer();
          if (f) lireLiasse(f);
        }}
        disabled={!!lecture}
        nom="fichier-liasse"
      >
        Déposer la liasse (PDF)
      </BoutonFichiers>
      <Button
        variant="outline"
        disabled={!!lecture}
        onClick={() => setOuverte({ nom: 'nouvelle' })}
      >
        Ma société vient d&apos;être créée
      </Button>
      <Button variant="outline" disabled={!!lecture} onClick={taper}>
        Taper les montants
      </Button>
    </>
  );
  const suite = (quoi: 'statuts' | 'depart'): ReactNode => (
    <>
      {lecture === quoi && (
        <p className="aide mt-3 mb-0" role="status">
          {quoi === 'statuts' ? MESSAGES.lectureStatuts : MESSAGES.lectureDepart}
        </p>
      )}
      {erreur?.quoi === quoi && (
        <p className="aide alerte mt-3 mb-0" role="alert">
          {erreur.texte}
        </p>
      )}
    </>
  );

  return (
    <div className="max-w-[980px]" data-testid="bilan-liasse">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <b className="font-display text-xl" data-testid="avancement">
          {E.phrase}
        </b>
        <span className="aide m-0">Année {E.annee}</span>
      </div>
      <Avancement remplis={E.remplis} total={E.total} />
      {E.alertes.map((a) => (
        <p key={a} className="aide alerte mt-3 mb-0">
          {a}
        </p>
      ))}

      {peut && (
        <div className="max-tel:grid-cols-1 grid grid-cols-2 gap-x-4">
          <Card data-testid="depot-statuts">
            <h3 className="mb-2 flex items-center gap-2">
              1. Tes statuts {statutsLus && <Badge variant="ok">Lus</Badge>}
            </h3>
            <p className="aide">
              Le logiciel y lit le capital, le nombre de parts, les associés et la date de clôture.
              Tu vérifies avant d&apos;enregistrer.
            </p>
            <div className="flex flex-wrap gap-2.5">
              {statutsDeposes?.fichier && !statutsLus && (
                <Button
                  disabled={!!lecture}
                  onClick={() => {
                    const f = statutsDeposes.fichier;
                    if (f)
                      travailler('statuts', () =>
                        lire('statuts', {
                          id: f.id,
                          name: f.name ?? 'statuts',
                          type: f.type,
                          size: num(f.size),
                        }),
                      );
                  }}
                >
                  Lire les statuts déjà déposés
                </Button>
              )}
              <BoutonFichiers
                accept={PDF_ET_PHOTOS}
                choisir={([f]) => f && lireStatuts(f)}
                variante={statutsDeposes ? 'outline' : 'default'}
                disabled={!!lecture}
                nom="fichier-statuts"
              >
                {statutsDeposes ? 'Déposer une autre version' : 'Déposer les statuts (PDF)'}
              </BoutonFichiers>
            </div>
            {suite('statuts')}
          </Card>
          <Card data-testid="depot-depart">
            <h3 className="mb-2 flex items-center gap-2">
              2. Ton dernier bilan {departFait && <Badge variant="ok">Rempli</Badge>}
            </h3>
            <p className="aide">
              Le mieux est le <b>FEC</b> : un fichier que ton expert-comptable t&apos;envoie sur
              simple demande, avec tous les montants au centime et le détail de chaque client et
              fournisseur. Sinon, la dernière liasse en PDF.
            </p>
            <div className="flex flex-wrap gap-2.5">{boutonsDepart}</div>
            {suite('depart')}
          </Card>
        </div>
      )}

      <div className="max-tel:grid-cols-1 grid grid-cols-2 items-start gap-x-4">
        {E.groupes.map((g) => (
          <Card key={g.titre}>
            <h3 className="mb-1">{g.titre}</h3>
            <ul className="m-0 list-none p-0">
              {g.points.map((p) => (
                <Point key={p.cle} p={p} faire={faire(p)} />
              ))}
            </ul>
          </Card>
        ))}
      </div>

      {!sansAssocies(d.cfg.forme) && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h3 className="m-0">Associés</h3>
            {peut && (
              <Button variant="outline" onClick={() => setOuverte({ nom: 'associe', rang: null })}>
                Ajouter un associé
              </Button>
            )}
          </div>
          {associes.length ? (
            <TableAssocies
              associes={associes}
              parts={num(d.fiscal.parts)}
              ouvrir={peut ? (rang) => setOuverte({ nom: 'associe', rang }) : undefined}
              nom="liste-associes"
            />
          ) : (
            <p className="aide m-0">
              Aucun associé pour l&apos;instant : dépose tes statuts, ou ajoute-les à la main.
            </p>
          )}
        </Card>
      )}
      <p className="note mt-5">
        Le logiciel prépare ton bilan et ta liasse au régime simplifié ; il ne les envoie pas aux
        impôts. Fais-les relire par ton expert-comptable avant de les déposer.
      </p>

      {ouverte?.nom === 'capital' && <FenetreCapital fermer={fermer} />}
      {ouverte?.nom === 'associe' && <FenetreAssocie rang={ouverte.rang} fermer={fermer} />}
      {ouverte?.nom === 'statuts' && (
        <FenetreStatuts
          lecture={ouverte.lecture}
          moyen={ouverte.moyen}
          doc={ouverte.doc}
          fermer={fermer}
        />
      )}
      {ouverte?.nom === 'depart' && <FenetreDepart {...ouverte} fermer={fermer} />}
      {ouverte?.nom === 'nouvelle' && (
        <FenetreNouvelle capital={() => setOuverte({ nom: 'capital' })} fermer={fermer} />
      )}
      {ouverte?.nom === 'choix' && <FenetreChoix boutons={boutonsDepart} fermer={fermer} />}
    </div>
  );
}
