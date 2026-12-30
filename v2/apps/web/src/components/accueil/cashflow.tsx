'use client';

import {
  type Cashflow,
  type CouleurAuChoix,
  type CouleurCashflow,
  type PartCashflow,
  COULEURS_CASHFLOW,
  cashflow,
  changerCouleur,
  eur,
  moisDuCashflow,
} from '@compta/engine';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useMemo, useState } from 'react';
import { Camembert } from '@/components/graphiques/camembert';
import { Button } from '@/components/ui/button';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { GraphiqueCache, MASQUE, Oeil, useBloc } from './discretion';

export const BLOC_CASHFLOW = 'cashflow';

const TEINTES: Readonly<Record<CouleurCashflow, { fond: string; encre: string }>> = {
  fixe: { fond: 'var(--cash-fixe)', encre: '#ffffff' },
  flexible: { fond: 'var(--cash-flexible)', encre: '#0b0b0b' },
  stock: { fond: 'var(--foreground)', encre: 'var(--background)' },
  aclasser: { fond: 'var(--cash-aclasser)', encre: '#0b0b0b' },
  surplus: { fond: 'var(--cash-surplus)', encre: '#ffffff' },
};
/** Ce qu'on nomme quand tout est caché : toujours pareil, pour ne rien dire du mois. */
const CACHEES: readonly CouleurCashflow[] = ['fixe', 'flexible', 'surplus'];

function Pastille({ cle }: { cle: CouleurCashflow }) {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 flex-none rounded-[3px]"
      style={{ background: TEINTES[cle].fond }}
    />
  );
}

/** Le détail d'une couleur : chaque dépense, ce qui est encore à venir, et le bouton qui la déplace. */
function Detail({ p }: { p: PartCashflow }) {
  const { d, peut, valider, societeId } = useDossier();
  const autre: CouleurAuChoix | null =
    p.cle === 'fixe' ? 'flexible' : p.cle === 'flexible' ? 'fixe' : null;
  return (
    <ul className="m-0 list-none pt-0 pr-0 pb-3 pl-[26px] text-[15px]">
      {p.familles.map((f) => (
        <li key={f.cle} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1">
          <span className="grow">
            {f.nom}
            {f.avenir > 0 && (
              <span className="text-muted-foreground block text-[13px]">
                {f.paye > 0 ? `dont ${eur(f.avenir)} à venir (estimation)` : 'à venir (estimation)'}
              </span>
            )}
          </span>
          <span className="whitespace-nowrap tabular-nums">{eur(f.paye + f.avenir)}</span>
          {autre && peut('banque') && (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Passer « ${f.nom} » dans « ${COULEURS_CASHFLOW[autre]} »`}
              onClick={() => void valider(changerCouleur(d.cfg, f.cle, autre))}
            >
              <Pastille cle={autre} />
              {autre === 'fixe' ? 'Mettre en rouge' : 'Mettre en orange'}
            </Button>
          )}
        </li>
      ))}
      {p.cle === 'flexible' && p.avenir > 0 && (
        <li className="flex gap-3 py-1">
          <span className="grow">À venir (estimation)</span>
          <span className="whitespace-nowrap tabular-nums">{eur(p.avenir)}</span>
        </li>
      )}
      {p.cle === 'aclasser' && (
        <li className="py-1">
          <Link href={adressePage(societeId, 'banque')}>Classer ces paiements dans Banque</Link>
        </li>
      )}
    </ul>
  );
}

function Ligne({ p }: { p: PartCashflow }) {
  const contenu = (
    <>
      <Pastille cle={p.cle} />
      <span className="min-w-0 grow font-medium break-words hyphens-auto">{p.nom}</span>
      <span className="flex-none font-semibold whitespace-nowrap tabular-nums">
        {eur(p.montant)}
      </span>
      <span className="text-muted-foreground w-12 flex-none text-right text-[15px] whitespace-nowrap tabular-nums max-[760px]:w-10 max-[760px]:text-sm">
        {p.pct || '< 1'}&nbsp;%
      </span>
    </>
  );
  if (p.cle === 'surplus')
    return (
      <div className="flex min-h-11 items-center gap-3 pr-[22px] max-[760px]:gap-2 max-[760px]:text-[15px]">
        {contenu}
      </div>
    );
  return (
    <details className="group">
      <summary className="focus-visible:outline-ring flex min-h-11 list-none items-center gap-3 outline-none focus-visible:outline-[3px] max-[760px]:gap-2 max-[760px]:text-[15px] [&::-webkit-details-marker]:hidden">
        {contenu}
        <ChevronDown
          aria-hidden="true"
          className="-ml-1.5 size-4 flex-none transition-transform group-open:rotate-180"
        />
      </summary>
      <Detail p={p} />
    </details>
  );
}

/** Ce que le chiffre du haut veut dire. */
function phraseSurplus(c: Cashflow): string {
  const fin = c.nom.replace(/ \d+$/, '');
  if (!c.enCours)
    return c.manque
      ? 'Le compte était à découvert à la fin du mois.'
      : `Ce qui restait en banque fin ${fin}.`;
  return c.manque
    ? `Pour payer tout ce qui est attendu d’ici la fin du mois.`
    : `Ce qui devrait rester fin ${fin}, une fois tout payé : tu peux l’investir.`;
}

/** D'où viennent les chiffres, en une ou deux phrases. */
function Sources({ c }: { c: Cashflow }) {
  const L: string[] = [];
  if (c.solde != null)
    L.push(
      `Argent du mois : ${eur(c.disponible)}, ce que tu avais en banque au 1er plus ce qui est rentré.`,
    );
  if (c.enCours)
    L.push(
      c.surMois
        ? `« À venir » est une estimation, d’après ${c.surMois > 1 ? `la médiane des ${c.surMois} derniers mois` : 'le mois dernier'}.`
        : 'Rien n’est encore estimé : il faut au moins un mois passé en banque.',
      'Pas compté : ce que tes clients te doivent, et tes factures fournisseurs pas encore payées.',
    );
  if (c.associes) L.push(`${eur(c.associes)} virés aux associés ne sont pas dans le camembert.`);
  return <p className="text-muted-foreground mt-3 mb-0 max-w-[62ch] text-[13px]">{L.join(' ')}</p>;
}

function SansSolde(): ReactNode {
  const { societeId, peut } = useDossier();
  return (
    <p className="m-0">
      Pour voir ton surplus, il faut ton solde en banque. Qonto le donne tout seul ; sinon,{' '}
      {peut('societe', 'voir') ? (
        <Link href={adressePage(societeId, 'societe', 'comptes-bancaires')}>
          indique-le dans Société, avec sa date
        </Link>
      ) : (
        'il s’indique dans Société, avec sa date'
      )}
      .
    </p>
  );
}

/** Où part l'argent du mois : charges fixes, charges flexibles, stock, et ce qui reste. */
export function BlocCashflow() {
  const { d, aujourdhui } = useDossier();
  const { visible } = useBloc(BLOC_CASHFLOW);
  const mois = useMemo(() => moisDuCashflow(d, aujourdhui), [d, aujourdhui]);
  // `null` : le mois en cours
  const [choisi, setChoisi] = useState<string | null>(null);
  const rang = Math.max(0, choisi ? mois.indexOf(choisi) : mois.length - 1);
  const c = useMemo(() => cashflow(d, aujourdhui, mois[rang]), [d, aujourdhui, mois, rang]);
  const tranches = c.parts.map((p) => ({
    cle: p.cle,
    valeur: p.montant,
    pct: p.pct,
    ...TEINTES[p.cle],
  }));

  return (
    <section
      aria-label="Argent du mois"
      className="border-border mb-7 border px-7 py-6 max-[760px]:px-5"
    >
      <div className="mb-4 flex items-center gap-2">
        <h3 className="m-0 grow" data-testid="cashflow-titre">
          Ton argent en {c.nom}
        </h3>
        {mois.length > 1 && (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Mois précédent"
              disabled={rang === 0}
              onClick={() => setChoisi(mois[rang - 1] ?? null)}
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Mois suivant"
              disabled={rang === mois.length - 1}
              onClick={() => setChoisi(rang + 2 >= mois.length ? null : (mois[rang + 1] ?? null))}
            >
              <ChevronRight aria-hidden="true" className="size-5" />
            </Button>
          </>
        )}
        <Oeil bloc={BLOC_CASHFLOW} nom="ton argent du mois" />
      </div>
      <div className="grid grid-cols-[minmax(0,260px)_minmax(0,1fr)] items-start gap-x-10 gap-y-6 max-[760px]:grid-cols-1">
        <div className="mx-auto w-full max-w-[260px]">
          {visible && c.solde != null && tranches.length ? (
            <Camembert tranches={tranches} />
          ) : visible ? (
            <div className="bg-muted text-muted-foreground grid aspect-square w-full place-items-center rounded-full text-sm">
              Rien à montrer
            </div>
          ) : (
            <GraphiqueCache bloc={BLOC_CASHFLOW} className="aspect-square w-full rounded-full" />
          )}
        </div>
        <div>
          {visible && c.solde == null ? (
            <SansSolde />
          ) : (
            <>
              <div className="font-semibold">
                {visible && c.manque ? 'Il manque' : 'Surplus de trésorerie'}
              </div>
              <div
                className={`num text-[clamp(34px,4.4vw,52px)] font-bold whitespace-nowrap ${visible && c.manque ? 'alerte' : ''}`}
                data-testid="cashflow-surplus"
              >
                {visible
                  ? eur(c.manque || (c.parts.find((p) => p.cle === 'surplus')?.montant ?? 0))
                  : MASQUE}
              </div>
              {visible && <p className="mt-1 mb-0 text-[15px]">{phraseSurplus(c)}</p>}
            </>
          )}
          <ul
            className="divide-border m-0 mt-4 list-none divide-y p-0"
            data-testid="cashflow-parts"
          >
            {visible
              ? c.parts.map((p) => (
                  // une autre couleur ou un autre mois referme les détails
                  <li key={`${c.mois}-${p.cle}`}>
                    <Ligne p={p} />
                  </li>
                ))
              : CACHEES.map((cle) => (
                  <li key={cle} className="flex min-h-11 items-center gap-3">
                    <Pastille cle={cle} />
                    <span className="grow font-medium">{COULEURS_CASHFLOW[cle]}</span>
                    <span className="font-semibold">{MASQUE}</span>
                  </li>
                ))}
          </ul>
          {visible && <Sources c={c} />}
        </div>
      </div>
    </section>
  );
}
