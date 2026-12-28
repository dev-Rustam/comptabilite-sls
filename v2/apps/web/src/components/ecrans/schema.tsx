'use client';

import {
  type BlocSchema,
  type CleBloc,
  type CleLiaison,
  type Liaison,
  type VueLiaison,
  ecranConnexions,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { LienFiche } from '@/components/connexions/fiche';
import { BarreTitre, Etiquette } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { useDossier } from '@/lib/client/dossier';
import { useMemoire } from '@/lib/client/memoire';
import { type Onglet, adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PagesAccueil } from './pages-accueil';

/** Où se trouve chaque bloc (colonne, ligne) : la banque est au centre, tout y passe. */
const PLACES: Readonly<Record<CleBloc, readonly [number, number]>> = {
  factures: [0, 0],
  achats: [1, 0],
  stock: [2, 0],
  salaires: [0, 1],
  banque: [1, 1],
  ventes: [2, 1],
  frais: [0, 2],
  comptabilite: [1, 2],
};

const ONGLETS: Readonly<Record<CleBloc, Onglet>> = {
  factures: 'justificatifs',
  achats: 'achats',
  stock: 'stock',
  salaires: 'social',
  banque: 'banque',
  ventes: 'ventes',
  frais: 'social',
  comptabilite: 'comptabilite',
};

/** Les liaisons dont tout ce qui manque se corrige aussi dans Justificatifs › À vérifier. */
const A_VERIFIER: ReadonlySet<CleLiaison> = new Set([
  'factures-achats',
  'factures-banque',
  'achats-banque',
  'ventes-banque',
  'salaires-banque',
  'banque-comptabilite',
]);

/** Le centre d'un bloc, dans un dessin de 6 sur 6. */
const centre = (c: CleBloc): [number, number] => {
  const [x, y] = PLACES[c];
  return [2 * x + 1, 2 * y + 1];
};

const TRAITS = {
  ok: 'stroke-accent [stroke-width:6]',
  alerte: 'stroke-destructive [stroke-width:2.5]',
  neutre: 'stroke-muted-foreground/50 [stroke-dasharray:5_5] [stroke-width:1.5]',
} as const;

function Bloc({ b }: { b: BlocSchema }) {
  const { societeId } = useDossier();
  const [, choisir] = useMemoire('sub', ['paie', 'frais'], 'paie');
  const [x, y] = PLACES[b.cle];
  const social = b.cle === 'salaires' ? 'paie' : b.cle === 'frais' ? 'frais' : null;
  return (
    <div className="flex items-center justify-center" style={{ gridColumn: x + 1, gridRow: y + 1 }}>
      <Link
        href={adressePage(societeId, ONGLETS[b.cle])}
        onClick={social ? () => choisir(social) : undefined}
        data-testid={`bloc-${b.cle}`}
        className={cn(
          'focus-visible:outline-ring relative z-10 w-[62%] max-w-[220px] rounded-md border-[1.5px] px-3 py-3 text-center no-underline outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2',
          b.cle === 'banque'
            ? 'border-foreground bg-foreground text-background'
            : 'border-foreground bg-background',
        )}
      >
        <span className="block font-semibold">{b.nom}</span>
        <span
          className={cn(
            'block text-[13px]',
            b.cle === 'banque' ? 'opacity-80' : 'text-muted-foreground',
          )}
        >
          {b.detail}
        </span>
      </Link>
    </div>
  );
}

/** Le dessin, sur un écran assez large : les blocs, les traits, et une étiquette par trait. */
function Dessin({
  blocs,
  liaisons,
  choisie,
  choisir,
}: {
  blocs: readonly BlocSchema[];
  liaisons: readonly Liaison[];
  choisie: CleLiaison | null;
  choisir: (c: CleLiaison) => void;
}) {
  return (
    <div
      className="border-border relative grid h-[500px] grid-cols-3 grid-rows-3 border max-[760px]:hidden"
      data-testid="dessin"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 6 6"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
      >
        {liaisons.map((l) => {
          const [x1, y1] = centre(l.de);
          const [x2, y2] = centre(l.a);
          return (
            <line
              key={l.cle}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              vectorEffect="non-scaling-stroke"
              className={TRAITS[l.etat.niveau]}
            />
          );
        })}
      </svg>
      {blocs.map((b) => (
        <Bloc key={b.cle} b={b} />
      ))}
      {liaisons.map((l) => {
        const [x1, y1] = centre(l.de);
        const [x2, y2] = centre(l.a);
        return (
          <button
            key={l.cle}
            type="button"
            aria-pressed={choisie === l.cle}
            aria-label={`${l.nom} : ${l.etat.texte}`}
            onClick={() => choisir(l.cle)}
            data-testid={`trait-${l.cle}`}
            style={{ left: `${((x1 + x2) / 12) * 100}%`, top: `${((y1 + y2) / 12) * 100}%` }}
            className={cn(
              'focus-visible:outline-ring absolute z-20 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border-[1.5px] px-2.5 py-1 text-xs font-semibold whitespace-nowrap outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2',
              l.etat.niveau === 'ok'
                ? 'bg-accent text-accent-foreground'
                : l.etat.niveau === 'alerte'
                  ? 'bg-background text-destructive'
                  : 'bg-background text-muted-foreground',
              choisie === l.cle
                ? 'border-foreground ring-foreground ring-2'
                : l.etat.niveau === 'alerte'
                  ? 'border-destructive'
                  : l.etat.niveau === 'ok'
                    ? 'border-accent'
                    : 'border-border',
            )}
          >
            {l.etat.texte}
          </button>
        );
      })}
      <div
        className="text-muted-foreground flex items-center p-4 text-[13px]"
        style={{ gridColumn: 3, gridRow: 3 }}
      >
        <p className="m-0">
          Les ventes, les achats et les salaires vont tout seuls en comptabilité. La banque, elle,
          doit être classée.
        </p>
      </div>
    </div>
  );
}

/** Lignes montrées d'abord ; le bouton montre le reste. */
const DEBUT = 10;

function Vue({ v, annee }: { v: VueLiaison; annee: number }) {
  const [tout, setTout] = useState(false);
  const montrees = tout ? v.manquants : v.manquants.slice(0, DEBUT);
  const part = v.total ? Math.round((v.relies / v.total) * 100) : 0;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-semibold">{v.titre}</span>
        <span className="text-sm tabular-nums" data-testid="compte-vue">
          {v.relies} sur {v.total} en {annee}
        </span>
      </div>
      {v.total > 0 && (
        <div className="bg-muted mt-1.5 h-2 overflow-hidden rounded-full" aria-hidden="true">
          <div className="bg-accent h-full" style={{ width: `${part}%` }} />
        </div>
      )}
      {v.attente > 0 && (
        <p className="aide mt-1.5 mb-0">
          {v.attente} en attente : trop récent{v.attente > 1 ? 's' : ''} ou pas encore à payer, rien
          à faire.
        </p>
      )}
      {v.ailleurs > 0 && (
        <p className="aide mt-1.5 mb-0">
          Et {v.ailleurs} à relier dans d&apos;autres années : change la période en haut de la page.
        </p>
      )}
      {montrees.length > 0 && (
        <ul className="border-border m-0 mt-2.5 list-none border p-0" data-testid="a-relier">
          {montrees.map((f) => (
            <li
              key={f.genre + f.id}
              className="border-border flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b px-3 py-2 text-sm last:border-b-0"
            >
              <span className="min-w-0 flex-1 break-words">
                <span className="font-medium">
                  <LienFiche fiche={f} />
                </span>
                {f.detail && (
                  <span className="text-muted-foreground block text-[13px]">{f.detail}</span>
                )}
              </span>
              <b className="num whitespace-nowrap">{f.montant}</b>
            </li>
          ))}
        </ul>
      )}
      {v.manquants.length > montrees.length && (
        <Button variant="outline" size="sm" className="mt-2" onClick={() => setTout(true)}>
          Tout afficher ({v.manquants.length})
        </Button>
      )}
    </div>
  );
}

/** Ce qui est relié et ce qui ne l'est pas sur un trait du schéma. */
function Detail({ l, titre = false }: { l: Liaison; titre?: boolean }) {
  const { societeId, y } = useDossier();
  const vues = l.vues.filter((v) => v.total || v.ailleurs);
  return (
    <div data-testid="detail-liaison">
      {titre && (
        <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h3 className="m-0">{l.nom}</h3>
          <Etiquette e={l.etat} />
        </div>
      )}
      {l.manque > 0 && (
        <p className="bg-muted m-0 rounded-md px-3.5 py-2.5 text-sm">
          <b>Que faire :</b> {l.faire}
        </p>
      )}
      {vues.length ? (
        vues.map((v) => <Vue key={v.titre} v={v} annee={y} />)
      ) : (
        <p className="aide m-0">Rien à relier ici en {y}.</p>
      )}
      {l.manque > 0 && A_VERIFIER.has(l.cle) && (
        <p className="mt-3 mb-0 text-sm">
          <Link href={adressePage(societeId, 'justificatifs', 'controles')}>
            Tout corriger dans Justificatifs › À vérifier
          </Link>
        </p>
      )}
    </div>
  );
}

/**
 * Accueil › Schéma des connexions : les parties du logiciel, ce qui les relie,
 * et sur chaque trait ce qui n'est pas encore relié. Un dessin sur ordinateur,
 * une liste sur téléphone. Cet écran ne fait que lire : il n'enregistre rien.
 */
export function EcranSchema() {
  const { d, y, aujourdhui } = useDossier();
  const E = useMemo(() => ecranConnexions(d, y, aujourdhui), [d, y, aujourdhui]);
  const [choisie, setChoisie] = useState<CleLiaison | null>(null);
  const choisir = (c: CleLiaison): void => setChoisie((x) => (x === c ? null : c));
  const liaison = E.liaisons.find((l) => l.cle === choisie);
  return (
    <section aria-label="Schéma des connexions">
      <PagesAccueil page="connexions" />
      <BarreTitre
        titre="Schéma des connexions"
        sousTitre="Ce qui est relié, et ce qui ne l’est pas encore"
      >
        <span data-testid="resume-connexions">
          <Etiquette e={E.resume} />
        </span>
      </BarreTitre>
      <Dessin blocs={E.blocs} liaisons={E.liaisons} choisie={choisie} choisir={choisir} />
      <div className="mt-5 max-[760px]:hidden">
        {liaison ? (
          <Detail key={liaison.cle} l={liaison} titre />
        ) : (
          <p className="aide m-0">
            Clique sur une étiquette du schéma pour voir ce qui est relié et ce qui manque. Clique
            sur un bloc pour ouvrir son onglet.
          </p>
        )}
      </div>
      <ul
        className="border-border m-0 list-none border p-0 min-[761px]:hidden"
        data-testid="liste-liaisons"
      >
        {E.liaisons.map((l) => (
          <li key={l.cle} className="border-border border-b last:border-b-0">
            <button
              type="button"
              aria-expanded={choisie === l.cle}
              onClick={() => choisir(l.cle)}
              className="focus-visible:outline-ring flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3.5 py-3 text-left outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]"
            >
              <span className="font-medium">{l.nom}</span>
              <Etiquette e={l.etat} />
            </button>
            {choisie === l.cle && (
              <div className="border-border border-t px-3.5 pt-3.5 pb-4">
                <Detail l={l} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
