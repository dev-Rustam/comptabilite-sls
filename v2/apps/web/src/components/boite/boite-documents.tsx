'use client';

import {
  type CollectionSuivie,
  type EtatSuivi,
  type OngletSuivi,
  type Suivi,
  type SuiviLu,
  dansOnglet,
  etiquetteSuivi,
  messageRange,
  ongletsSuivi,
  ranger,
} from '@compta/engine';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { type ColonneListe, type LigneAffichee, Liste } from '@/components/liste';
import { Etiquette } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';
import { cn } from '@/lib/utils';
import { type ActionMenu, MenuActions } from './menu-actions';

/** L'onglet choisi dans chaque boîte, gardé tant que la page reste ouverte (comme le tri des listes). */
const CHOISIS = new Map<CollectionSuivie, OngletSuivi>();

/** L'onglet ouvert dans une boîte : la page d'un document s'en sert pour « Précédent » et « Suivant ». */
export const ongletChoisi = (c: CollectionSuivie): OngletSuivi => CHOISIS.get(c) ?? 'boite';

export interface LigneDocument extends LigneAffichee {
  suivi: SuiviLu;
  /** Adresse de la page du document. */
  adresse?: string;
}

/** Rangée d'onglets avec leur compteur. */
export function OngletsBoite<T extends string>({
  onglets,
  valeur,
  choisir,
}: {
  onglets: readonly { cle: T; nom: string; n?: number }[];
  valeur: T;
  choisir: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Afficher"
      className="border-border sans-barre mb-3 flex gap-1 overflow-x-auto border-b"
    >
      {onglets.map((o) => (
        <button
          key={o.cle}
          type="button"
          aria-pressed={o.cle === valeur}
          onClick={() => choisir(o.cle)}
          className={cn(
            'focus-visible:outline-ring flex-none border-b-[3px] px-3 py-2 text-sm font-medium whitespace-nowrap outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]',
            o.cle === valeur ? 'border-foreground' : 'text-muted-foreground border-transparent',
          )}
        >
          {o.nom}
          {o.n !== undefined && <span className="ml-1.5 tabular-nums">({o.n})</span>}
        </button>
      ))}
    </div>
  );
}

/** Ranger des documents (archiver, déplacer vers Prêt…) et le dire. */
export function useRangement(
  collection: CollectionSuivie,
): (ids: string[], s: Suivi) => Promise<boolean> {
  const { enregistrer } = useDossier();
  const dire = useMessage();
  return async (ids, suivi) => {
    if (!ids.length || !(await enregistrer(ranger(collection, ids, suivi)))) return false;
    dire(messageRange(ids.length, suivi));
    return true;
  };
}

/** Les façons de ranger un document, pour le menu « Actions ». */
export const actionsRangement = (ranger: (s: Suivi) => void, disabled = false): ActionMenu[] => [
  { nom: 'Déplacer vers Prêt', faire: () => ranger('pret'), disabled },
  { nom: 'Envoyer à la validation', faire: () => ranger('a_valider'), disabled },
  { nom: 'Archiver', faire: () => ranger('archive'), disabled },
  { nom: 'Remettre dans la boîte de réception', faire: () => ranger(''), disabled },
];

/** « Tout exporter » : le tableau de la période, en CSV. */
export function BoutonExporter({ document }: { document: 'ventes' | 'achats' | 'banque' }) {
  const { y, q } = useDossier();
  const telecharger = useTelechargement();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() =>
        void telecharger(
          `/exports/${document}?format=csv&annee=${y}&trimestre=${q}`,
          `${document}-${y}.csv`,
        )
      }
    >
      Tout exporter
    </Button>
  );
}

/**
 * Une boîte de documents : les onglets de suivi avec leur compteur, les cases
 * à cocher, les actions sur les documents cochés, puis la liste. Un clic sur
 * une ligne ouvre le document.
 */
export function BoiteDocuments({
  nom,
  collection,
  colonnes,
  lignes,
  avecLecture = false,
  exporter,
  vide,
}: {
  nom: string;
  collection: CollectionSuivie;
  /** Les colonnes, sans celle du statut, ajoutée en tête. */
  colonnes: readonly ColonneListe[];
  lignes: readonly LigneDocument[];
  avecLecture?: boolean;
  exporter?: 'ventes' | 'achats' | 'banque';
  /** Ce qui s'affiche quand il n'y a aucun document sur la période. */
  vide: { titre: string; texte: ReactNode };
}) {
  const { moi } = useDossier();
  const router = useRouter();
  const rangerIds = useRangement(collection);
  const [onglet, setOnglet] = useState<OngletSuivi>(() => ongletChoisi(collection));
  const [coches, setCoches] = useState<ReadonlySet<string>>(new Set());

  if (!lignes.length) return <Vide titre={vide.titre}>{vide.texte}</Vide>;

  const etats: EtatSuivi[] = lignes.map((l) => l.suivi.etat);
  const montrees = lignes.filter((l) => dansOnglet(l.suivi.etat, onglet));
  // une ligne cochée qui n'est plus dans l'onglet n'est plus concernée
  const choisies = montrees.filter((l) => coches.has(l.cle)).map((l) => l.cle);
  const rangerChoisies = async (s: Suivi): Promise<void> => {
    if (await rangerIds(choisies, s)) setCoches(new Set());
  };
  const rien = !choisies.length;

  return (
    <>
      <OngletsBoite
        onglets={ongletsSuivi(etats, avecLecture)}
        valeur={onglet}
        choisir={(o) => {
          CHOISIS.set(collection, o);
          setOnglet(o);
          setCoches(new Set());
        }}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {exporter && <BoutonExporter document={exporter} />}
        {!moi.lecture && (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={rien}
              onClick={() => void rangerChoisies(onglet === 'archive' ? '' : 'archive')}
            >
              {onglet === 'archive' ? 'Désarchiver' : 'Archiver'}
            </Button>
            <MenuActions
              disabled={rien}
              actions={actionsRangement((s) => void rangerChoisies(s))}
            />
          </>
        )}
        {!rien && (
          <span className="text-muted-foreground text-[13px]" aria-live="polite">
            {choisies.length} coché{choisies.length > 1 ? 's' : ''}
          </span>
        )}
      </div>
      {montrees.length ? (
        <Liste
          boutonsFixes
          nom={nom}
          colonnes={[{ titre: 'Statut' }, ...colonnes]}
          selection={moi.lecture ? undefined : { choisies: coches, changer: setCoches }}
          lignes={montrees.map((l) => {
            const e = etiquetteSuivi(l.suivi);
            const { adresse } = l;
            return {
              ...l,
              cases: [e.texte, ...l.cases],
              tri: l.tri && [undefined, ...l.tri],
              ouvrir: adresse ? () => router.push(adresse) : undefined,
              rendu: [
                <span key="s" title={l.suivi.alertes.join(' · ') || undefined}>
                  <Etiquette e={e} />
                </span>,
                ...(l.rendu ?? []),
              ],
            };
          })}
        />
      ) : (
        <Vide titre="Rien dans cet onglet">
          Les documents de la période sont dans les autres onglets.
        </Vide>
      )}
    </>
  );
}
