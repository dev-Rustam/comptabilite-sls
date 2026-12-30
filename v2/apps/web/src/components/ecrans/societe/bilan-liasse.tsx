'use client';

import {
  type DocumentLu,
  type FichierDepose,
  type LectureDepart,
  type LectureStatuts,
  type MoyenLecture,
  type PointFiscal,
  type PropositionDepart,
  type QuestionFiscale,
  type ReponseLue,
  type SoldeTiers,
  type SourceFiscale,
  accepterPropositions,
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
import { useAdresseLiasse, useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';
import { QuiAApporte } from './apports';
import {
  FenetreAssocie,
  FenetreCapital,
  FenetreChoix,
  FenetreDepart,
  FenetreNouvelle,
  FenetreStatuts,
} from './bilan-liasse-fenetres';
import { FenetreFiliale, FenetreQuestion, TableFiliales, TableauxLiasse } from './liasse';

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
  mainNouvelle:
    "Ce que ta société avait le jour de sa création : son capital, et l'argent déjà en banque ou encore attendu.",
} as const;

/** Ce que rend `POST …/dossier-fiscal/lire`. */
type Lue =
  | { type: 'statuts'; lecture: LectureStatuts; moyen: MoyenLecture }
  | { type: 'liasse'; lecture: LectureDepart; moyen: MoyenLecture };

/** La fenêtre ouverte. */
type Ouverte =
  | { nom: 'capital' | 'nouvelle' | 'choix' }
  | { nom: 'associe'; rang: number | null }
  | { nom: 'filiale'; rang: number | null }
  | { nom: 'question'; question: QuestionFiscale }
  | { nom: 'statuts'; lecture: LectureStatuts; moyen: MoyenLecture; doc: DocumentLu }
  | {
      nom: 'depart';
      proposition: PropositionDepart;
      origine: SourceFiscale;
      tiers: readonly SoldeTiers[];
      reponses: readonly ReponseLue[];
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

/** Les deux côtés de la page : ce qu'il faut remplir, et la liasse qui en sort. */
function Vues({ liasse, annee }: { liasse: boolean; annee: number }) {
  const adresse = useAdresseLiasse();
  const vue = (texte: string, ici: boolean, ...suite: string[]): ReactNode => (
    <Button asChild variant={ici ? 'default' : 'outline'}>
      <Link href={adresse(...suite)} aria-current={ici ? 'page' : undefined} scroll={false}>
        {texte}
      </Link>
    </Button>
  );
  return (
    <nav aria-label="Bilan et liasse" className="mt-5 flex flex-wrap gap-2.5">
      {vue('Ce qu’il faut remplir', !liasse)}
      {vue(`Ta liasse ${annee}`, liasse, 'tableaux')}
    </nav>
  );
}

/**
 * Société › Bilan et liasse : deux documents à déposer, quelques questions, tout ce qu'il reste à
 * remplir, et la liasse qui se remplit en même temps.
 *
 * @param liasse vrai pour montrer les tableaux de la liasse
 */
export function DossierFiscal({ liasse }: { liasse: boolean }) {
  const { d, y, moi, pret, bis, societeId, aujourdhui, valider } = useDossier();
  const [ouverte, setOuverte] = useState<Ouverte | null>(null);
  const [lecture, setLecture] = useState<'' | 'statuts' | 'depart'>('');
  const [erreur, setErreur] = useState<{ quoi: 'statuts' | 'depart'; texte: string } | null>(null);
  const E = useMemo(() => etatFiscal(d, y), [d, y]);
  if (!pret) return null;
  const informations = E.groupes.filter((g) => g.points.some((p) => !p.question));
  const pointsQuestions = E.groupes.flatMap((g) => g.points.filter((p) => p.question));
  const questions = pointsQuestions.flatMap((p) => (p.question ? [p.question] : []));
  const proposees = questions.filter((q) => !q.reponse && q.proposition).length;

  const fermer = (): void => setOuverte(null);
  const peut = !moi.lecture;
  const associes = d.fiscal.associes ?? [];
  const filiales = d.fiscal.filiales ?? [];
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
        reponses: r.lecture.reponses,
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
        reponses: r.reponses,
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
      reponses: [],
      doc: null,
      conseil: d.ouv.nouvelle === 'oui' ? MESSAGES.mainNouvelle : MESSAGES.main,
    });
  const ouvrirDepart = (): void => {
    if (d.ouv.nouvelle === 'oui') setOuverte({ nom: 'nouvelle' });
    else if (departFait) taper();
    else setOuverte({ nom: 'choix' });
  };

  const ouvrirQuestion = (question: QuestionFiscale): void =>
    setOuverte({ nom: 'question', question });

  const lien = (
    texte: string,
    onglet: 'societe' | 'banque' | 'comptabilite' | 'ventes' | 'achats' | 'stock' | 'situation',
    ...suite: string[]
  ): ReactNode => (
    <Button asChild size="sm" variant="outline">
      <Link href={adressePage(societeId, onglet, ...suite)}>{texte}</Link>
    </Button>
  );
  const faire = (p: PointFiscal): ReactNode => {
    if (p.action === 'infos') return lien(p.rempli ? 'Voir' : 'Compléter', 'societe');
    if (bis) {
      if (p.action === 'banque') return p.rempli ? null : lien('Ouvrir Banque bis', 'situation');
      if (p.action === 'stock' || p.action === 'bilan')
        return p.action === 'stock' && p.rempli
          ? null
          : lien(
              p.action === 'stock' ? 'Taper le stock compté' : 'Voir le bilan',
              'situation',
              'comptabilite',
            );
      // les ventes et les achats de Banque bis sont payés le jour même : aucun compte à suivre
      if (p.action === 'clients' || p.action === 'fournisseurs') return null;
    }
    if (p.action === 'banque') return p.rempli ? null : lien('Ouvrir la banque', 'banque');
    if (p.action === 'stock') return p.rempli ? null : lien('Ouvrir le stock', 'stock');
    if (p.action === 'bilan') return lien('Voir le bilan', 'comptabilite');
    if (p.action === 'clients') return lien(p.rempli ? 'Voir' : 'Compléter', 'ventes', 'comptes');
    if (p.action === 'fournisseurs')
      return lien(p.rempli ? 'Voir' : 'Compléter', 'achats', 'comptes');
    if (!peut) return null;
    if (p.action === 'question') {
      const q = p.question;
      if (!q) return null;
      return (
        <div className="flex flex-wrap justify-end gap-1.5">
          {!q.reponse && q.proposition && (
            <Button
              size="sm"
              onClick={() => void valider(accepterPropositions(d, y, q.cle))}
              aria-label={`C’est bon : ${q.question}`}
            >
              C&apos;est bon
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => ouvrirQuestion(q)}>
            {q.reponse ? 'Modifier' : q.proposition ? 'Autre réponse' : 'Répondre'}
          </Button>
        </div>
      );
    }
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

  const remplir = (
    <>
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

      <Card data-testid="questions">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <h3 className="m-0">3. Quelques questions</h3>
          {peut && proposees > 1 && (
            <Button onClick={() => void valider(accepterPropositions(d, y))}>
              Accepter les {proposees} réponses proposées
            </Button>
          )}
        </div>
        <p className="aide mb-1">
          Ce que tes comptes ne disent pas. Quand le logiciel a un indice, il propose une réponse :
          tu l&apos;acceptes ou tu la changes.
        </p>
        <ul className="m-0 list-none p-0">
          {pointsQuestions.map((p) => (
            <Point key={p.cle} p={p} faire={faire(p)} />
          ))}
        </ul>
      </Card>

      <div className="max-tel:grid-cols-1 grid grid-cols-2 items-start gap-x-4">
        {informations.map((g) => (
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
            <QuiAApporte
              ouvrir={peut ? (rang) => setOuverte({ nom: 'associe', rang }) : undefined}
              nom="liste-associes"
              liasse
            />
          ) : (
            <p className="aide m-0">
              Aucun associé pour l&apos;instant : dépose tes statuts, ou ajoute-les à la main.
            </p>
          )}
        </Card>
      )}
      {filiales.length > 0 && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h3 className="m-0">Sociétés détenues</h3>
            {peut && (
              <Button variant="outline" onClick={() => setOuverte({ nom: 'filiale', rang: null })}>
                Ajouter une société
              </Button>
            )}
          </div>
          <TableFiliales
            filiales={filiales}
            ouvrir={peut ? (rang) => setOuverte({ nom: 'filiale', rang }) : undefined}
          />
        </Card>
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
      <Vues liasse={liasse} annee={E.annee} />
      {liasse ? (
        <TableauxLiasse questions={questions} repondre={peut ? ouvrirQuestion : undefined} />
      ) : (
        remplir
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
      {ouverte?.nom === 'filiale' && <FenetreFiliale rang={ouverte.rang} fermer={fermer} />}
      {ouverte?.nom === 'question' && (
        <FenetreQuestion
          key={ouverte.question.cle}
          question={ouverte.question}
          filiale={() => setOuverte({ nom: 'filiale', rang: null })}
          fermer={fermer}
        />
      )}
    </div>
  );
}
