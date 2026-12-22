'use client';

import Link from 'next/link';
import { Fragment } from 'react';
import { useDossier } from '@/lib/client/dossier';
import { adresseOnglet } from '@/lib/types';

/** Un morceau de phrase préparé par le moteur : en rouge (alerte) ou cliquable vers un onglet. */
export interface MorceauPhrase {
  texte: string;
  alerte?: boolean;
  onglet?: string;
}

/** Affiche une phrase du moteur, morceau par morceau. */
export function Phrase({ morceaux }: { morceaux: readonly MorceauPhrase[] }) {
  const { societeId } = useDossier();
  return (
    <>
      {morceaux.map((m, i) => {
        const texte = m.onglet ? (
          <Link href={adresseOnglet(societeId, m.onglet)} className="text-inherit">
            {m.texte}
          </Link>
        ) : (
          m.texte
        );
        return m.alerte ? (
          <span key={i} className="alerte">
            {texte}
          </span>
        ) : (
          <Fragment key={i}>{texte}</Fragment>
        );
      })}
    </>
  );
}

/** Rangée de chiffres clés (les « tuiles » de la v1). */
export function Tuiles({
  tuiles,
  haut = false,
}: {
  tuiles: readonly { libelle: string; valeur: string | number; note?: string }[];
  /** Sous un bandeau : pas de bord en haut. */
  haut?: boolean;
}) {
  return (
    <div
      className={
        'border-border grid grid-cols-[repeat(auto-fit,minmax(11em,1fr))] border ' +
        (haut ? '' : 'border-t-0')
      }
    >
      {tuiles.map((t) => (
        <div
          key={t.libelle}
          className="border-border border-r px-5 py-[18px] last:border-r-0 max-[760px]:border-r-0 max-[760px]:border-b max-[760px]:last:border-b-0"
        >
          <small className="text-muted-foreground block text-sm">{t.libelle}</small>
          <div className="num text-[28px] font-bold whitespace-nowrap">{t.valeur}</div>
          {t.note && <small className="text-muted-foreground block text-sm">{t.note}</small>}
        </div>
      ))}
    </div>
  );
}
