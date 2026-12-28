'use client';

import type { CollectionSuivie, SuiviLu } from '@compta/engine';
import { etiquetteSuivi, modifier } from '@compta/engine';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Tabs } from 'radix-ui';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Etiquette } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Textarea } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { appel, cheminSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { Chaine } from '@/components/connexions/chaine';
import { actionsRangement, useRangement } from './boite-documents';
import { type ActionMenu, MenuActions } from './menu-actions';

/** Les fiches voisines d'un document, dans l'ordre de sa liste. */
export interface Voisins {
  n: number;
  total: number;
  precedent?: string;
  suivant?: string;
}

/** Où se trouve un document dans sa liste (`null` s'il n'y est pas, par exemple sur une autre période). */
export function voisins(ids: readonly string[], id: string, adresse: (id: string) => string) {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  const vers = (k: number): string | undefined => (ids[k] ? adresse(ids[k]) : undefined);
  return { n: i + 1, total: ids.length, precedent: vers(i - 1), suivant: vers(i + 1) };
}

/** Une ligne de l'historique, telle que l'API la donne. */
interface Action {
  le: string;
  par: string;
  action: string;
}

const MOMENT = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});

function Historique({ collection, id }: { collection: CollectionSuivie; id: string }) {
  const { societeId, d } = useDossier();
  const [L, setL] = useState<Action[] | null>(null);
  const [erreur, setErreur] = useState(false);
  // relu à chaque changement du dossier : l'action qu'on vient de faire apparaît
  useEffect(() => {
    let actif = true;
    appel<Action[]>(cheminSociete(societeId, `/historique/${collection}/${encodeURIComponent(id)}`))
      .then((r) => {
        if (!actif) return;
        setL(r);
        setErreur(false);
      })
      .catch(() => actif && setErreur(true));
    return () => {
      actif = false;
    };
  }, [societeId, collection, id, d]);

  if (erreur) return <p className="aide m-0">L&apos;historique n&apos;a pas pu être lu.</p>;
  if (!L) return <p className="aide m-0">Lecture…</p>;
  if (!L.length)
    return (
      <p className="aide m-0">
        Rien pour l&apos;instant : l&apos;historique commence à la prochaine modification.
      </p>
    );
  return (
    <ol className="m-0 list-none p-0" data-testid="historique">
      {L.map((a, i) => (
        <li key={i} className="border-border border-b py-2 text-sm">
          <div>{a.action}</div>
          <div className="text-muted-foreground text-xs">
            {MOMENT.format(new Date(a.le))} · {a.par}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Note({
  collection,
  id,
  remarque,
}: {
  collection: CollectionSuivie;
  id: string;
  remarque: string;
}) {
  const { enregistrer, moi } = useDossier();
  const dire = useMessage();
  const [texte, setTexte] = useState(remarque);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void enregistrer([modifier(collection, id, { remarque: texte.trim() })]).then(
          (ok) => ok && dire('Note enregistrée'),
        );
      }}
    >
      <Champ libelle="Note sur ce document (visible par tous ceux qui ouvrent la société)">
        <Textarea
          rows={6}
          maxLength={10000}
          readOnly={moi.lecture}
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
        />
      </Champ>
      {!moi.lecture && (
        <Button type="submit" size="sm" disabled={texte.trim() === remarque}>
          Enregistrer la note
        </Button>
      )}
    </form>
  );
}

const ONGLET =
  'text-muted-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground focus-visible:outline-ring border-b-[3px] border-transparent px-3 py-2 text-sm font-medium outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]';

/** Les informations d'un document : un nom, une valeur. */
export function Fiche({ champs }: { champs: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
      {champs.map(([nom, valeur]) => (
        <div key={nom}>
          <dt className="text-muted-foreground text-xs">{nom}</dt>
          <dd className="m-0 font-medium break-words">{valeur || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * La page d'un document : le document à gauche, ses informations, sa
 * ventilation, sa note et son historique à droite.
 */
export function PageDetail({
  titre,
  retour,
  collection,
  id,
  suivi,
  remarque,
  position,
  archiveSeule = false,
  actions = [],
  apercu,
  children,
}: {
  titre: string;
  /** Adresse de la liste. */
  retour: string;
  collection: CollectionSuivie;
  id: string;
  suivi: SuiviLu;
  remarque: string | undefined;
  position: Voisins | null;
  /** En banque, on range seulement dans les archives. */
  archiveSeule?: boolean;
  /** Actions propres à ce document, en tête du menu « Actions ». */
  actions?: readonly ActionMenu[];
  apercu: ReactNode;
  /** Contenu de l'onglet « Détails ». */
  children: ReactNode;
}) {
  const { moi, simple } = useDossier();
  const rangerIds = useRangement(collection);
  const ranger = (s: Parameters<typeof rangerIds>[1]): void => void rangerIds([id], s);
  const archive = suivi.etat === 'archive';
  const rangements = actionsRangement(ranger);

  // ranger un document (Prêt, Archivé…) est le travail du comptable
  const boutons = !moi.lecture && !simple && (
    <>
      <Button variant="outline" size="sm" onClick={() => ranger(archive ? '' : 'archive')}>
        {archive ? 'Désarchiver' : 'Archiver'}
      </Button>
      {suivi.etat !== 'pret' && !archiveSeule && (
        <Button size="sm" onClick={() => ranger('pret')}>
          Déplacer vers Prêt
        </Button>
      )}
    </>
  );

  return (
    <div data-testid="detail-document">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={retour}>
              <ArrowLeft aria-hidden="true" className="size-4" /> Retour
            </Link>
          </Button>
          {boutons}
          {!moi.lecture && (
            <MenuActions
              actions={[
                ...actions,
                ...(simple ? [] : archiveSeule ? rangements.slice(2) : rangements),
              ]}
            />
          )}
        </div>
        {position && position.total > 1 && (
          <div className="flex items-center gap-2 text-sm">
            {position.precedent && (
              <Link href={position.precedent} className="inline-flex items-center">
                <ChevronLeft aria-hidden="true" className="size-4" /> Précédent
              </Link>
            )}
            <span className="text-muted-foreground tabular-nums">
              {position.n}/{position.total}
            </span>
            {position.suivant && (
              <Link href={position.suivant} className="inline-flex items-center">
                Suivant <ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            )}
          </div>
        )}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <h2 className="m-0 break-words">{titre}</h2>
        {!simple && <Etiquette e={etiquetteSuivi(suivi)} />}
      </div>
      {!simple && <Chaine collection={collection} id={id} />}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-6 max-[1100px]:grid-cols-1">
        <div>{apercu}</div>
        <Tabs.Root defaultValue="details">
          <Tabs.List
            aria-label="Informations du document"
            className="border-border mb-4 flex gap-1 border-b"
          >
            <Tabs.Trigger value="details" className={ONGLET}>
              Détails
            </Tabs.Trigger>
            <Tabs.Trigger value="note" className={ONGLET}>
              Note{remarque ? ' •' : ''}
            </Tabs.Trigger>
            <Tabs.Trigger value="historique" className={ONGLET}>
              Historique
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="details" className="outline-none">
            {suivi.alertes.length > 0 && (
              <ul
                className="border-destructive alerte mb-4 list-none border-l-[3px] py-1 pl-3 text-sm"
                data-testid="alertes-document"
              >
                {suivi.alertes.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            )}
            {children}
            <div className="mt-5 flex flex-wrap gap-2">{boutons}</div>
          </Tabs.Content>
          <Tabs.Content value="note" className="outline-none">
            <Note key={remarque ?? ''} collection={collection} id={id} remarque={remarque ?? ''} />
          </Tabs.Content>
          <Tabs.Content value="historique" className="outline-none">
            <Historique collection={collection} id={id} />
          </Tabs.Content>
        </Tabs.Root>
      </div>
    </div>
  );
}

/** Une adresse qui ne mène à aucun document (supprimé, ou lien d'une autre société). */
export function DocumentIntrouvable({ retour }: { retour: string }) {
  const { pret } = useDossier();
  if (!pret) return null;
  return (
    <Vide titre="Document introuvable">
      Il a peut-être été supprimé. <Link href={retour}>Revenir à la liste</Link>
    </Vide>
  );
}
