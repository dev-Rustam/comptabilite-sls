'use client';

import {
  type CollectionSuivie,
  type GenreDocument,
  type Maillon,
  chaineDocument,
} from '@compta/engine';
import { ArrowDown, ArrowRight, Check, CircleAlert, Clock } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';
import { LienFiche } from './fiche';

const GENRES: Readonly<Record<CollectionSuivie, GenreDocument>> = {
  pieces: 'piece',
  achats: 'achat',
  factures: 'vente',
  banque: 'banque',
};

/** Au-delà, l'étape dit seulement combien il y en a d'autres. */
const MAXIMUM = 3;

const SIGNES = { ok: Check, alerte: CircleAlert, neutre: Clock } as const;

function Etape({ m, id }: { m: Maillon; id: string }) {
  const { societeId } = useDossier();
  const Signe = SIGNES[m.niveau];
  const reste = m.fiches.length - MAXIMUM;
  return (
    <div
      className={cn(
        'h-full min-w-0 flex-1 rounded-md border-[1.5px] px-3 py-2.5 text-sm',
        m.ici
          ? 'border-accent bg-accent text-accent-foreground'
          : m.niveau === 'alerte'
            ? 'border-destructive border-dashed'
            : 'border-border',
      )}
      data-testid={`etape-${m.cle}`}
      data-niveau={m.niveau}
      aria-current={m.ici ? 'true' : undefined}
    >
      <div className={cn('text-xs', !m.ici && 'text-muted-foreground')}>
        {m.nom}
        {m.ici && ' · ce document'}
      </div>
      {m.fiches.slice(0, MAXIMUM).map((f) => (
        <div key={f.genre + f.id + f.titre} className="mt-1">
          <div className="font-semibold break-words">
            {m.ici && f.id === id ? f.titre : <LienFiche fiche={f} />}
          </div>
          {(f.detail || f.montant) && (
            <div className={cn('text-[13px] break-words', !m.ici && 'text-muted-foreground')}>
              {f.detail}
              {f.detail && f.montant && ' · '}
              {f.montant && <span className="num whitespace-nowrap">{f.montant}</span>}
            </div>
          )}
        </div>
      ))}
      {reste > 0 && (
        <div className="mt-1 text-[13px]">
          et {reste} autre{reste > 1 ? 's' : ''}
        </div>
      )}
      <div
        className={cn(
          'mt-1.5 flex items-start gap-1.5 text-[13px] break-words',
          m.niveau === 'alerte' && !m.ici && 'text-destructive font-medium',
        )}
      >
        <Signe aria-hidden="true" className="mt-[3px] size-3.5 flex-none" />
        <span className="min-w-0">{m.texte}</span>
      </div>
      {m.cle === 'comptabilite' && m.niveau === 'ok' && (
        <Link href={adressePage(societeId, 'tva')} className="mt-1 inline-block text-[13px]">
          Voir la TVA
        </Link>
      )}
    </div>
  );
}

/**
 * « Relié à » : tout ce qui est relié à un document, étape par étape, et ce
 * qui manque en rouge. De gauche à droite sur ordinateur, de haut en bas sur
 * téléphone.
 */
export function Chaine({ collection, id }: { collection: CollectionSuivie; id: string }) {
  const { d, aujourdhui } = useDossier();
  const L = useMemo(
    () => chaineDocument(d, GENRES[collection], id, aujourdhui),
    [d, collection, id, aujourdhui],
  );
  if (L.length < 2) return null;
  return (
    <section aria-label="Relié à" className="mb-6" data-testid="relie-a">
      <h3 className="mb-2 text-base">Relié à</h3>
      <ol className="m-0 flex list-none flex-wrap gap-2 p-0 max-[760px]:flex-col">
        {L.map((m, i) => (
          <li
            key={m.cle + i}
            className="flex min-w-[180px] flex-1 items-center gap-2 max-[760px]:min-w-0 max-[760px]:flex-col max-[760px]:items-stretch"
          >
            {i > 0 && (
              <>
                <ArrowRight
                  aria-hidden="true"
                  className="text-muted-foreground size-4 flex-none max-[760px]:hidden"
                />
                <ArrowDown
                  aria-hidden="true"
                  className="text-muted-foreground size-4 flex-none self-center min-[761px]:hidden"
                />
              </>
            )}
            <Etape m={m} id={id} />
          </li>
        ))}
      </ol>
    </section>
  );
}
