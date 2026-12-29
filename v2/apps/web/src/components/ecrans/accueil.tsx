'use client';

import { accueil, eur, voitCashflow } from '@compta/engine';
import { useMemo } from 'react';
import { BLOC_CASHFLOW, BlocCashflow } from '@/components/accueil/cashflow';
import { Discretion, GraphiqueCache, Oeil, useBloc } from '@/components/accueil/discretion';
import { AccueilClient } from '@/components/espace/accueil-client';
import { BarresMois } from '@/components/graphiques/barres-mois';
import { Phrase, Tuiles } from '@/components/phrase';
import { useDossier } from '@/lib/client/dossier';
import { PagesAccueil } from './pages-accueil';

/** Accueil : celui du comptable, ou l'écran simple d'un client. */
export function EcranAccueil() {
  const { simple } = useDossier();
  return simple ? <AccueilClient /> : <AccueilComplet />;
}

const BLOCS = [BLOC_CASHFLOW, 'tva', 'mois', 'chiffres'] as const;

/** L'argent du mois, la TVA de la période, la TVA mois par mois, les chiffres clés, et ce qui reste à faire. */
function AccueilComplet() {
  const { droits } = useDossier();
  return (
    <section aria-label="Accueil">
      <PagesAccueil page="" />
      <Discretion blocs={BLOCS}>
        {voitCashflow(droits) && <BlocCashflow />}
        <Periode />
      </Discretion>
    </section>
  );
}

function Periode() {
  const { d, y, q, aujourdhui, peut } = useDossier();
  const tva = useBloc('tva');
  const parMois = useBloc('mois');
  const chiffres = useBloc('chiffres');
  const a = useMemo(() => accueil(d, y, q, aujourdhui), [d, y, q, aujourdhui]);
  // sans les salaires ni les comptes, le résultat serait faux : il ne se montre qu'à qui peut l'ouvrir
  const tuiles = a.tuiles
    .filter((t) => peut('resultat', 'voir') || !t.libelle.startsWith('Résultat'))
    .map((t) => ({ ...t, valeur: chiffres.montre(t.valeur) }));
  const mois = useMemo(
    () => a.mois.map((m) => ({ nom: m.nom, note: 'net ' + eur(m.net), a: m.coll, b: m.ded })),
    [a],
  );

  return (
    <>
      <div className="border-border grid grid-cols-2 border max-[760px]:grid-cols-1">
        <div className="bg-accent text-accent-foreground p-7">
          <div className="flex items-start gap-2">
            <div className="grow font-semibold" data-testid="tva-titre">
              {a.titre}
            </div>
            <Oeil bloc="tva" nom="la TVA de la période" />
          </div>
          <div
            className="num text-[clamp(44px,6vw,76px)] font-bold whitespace-nowrap"
            data-testid="tva-montant"
          >
            {tva.montre(eur(a.tva))}
          </div>
          {tva.visible && <p className="mt-1.5 text-[15px]">{a.detail}</p>}
          <p className="mt-1.5 text-[15px]">{a.echeance}</p>
        </div>
        <div className="px-7 py-6">
          <div className="flex items-start gap-2">
            <h3 className="grow">TVA mois par mois</h3>
            <Oeil bloc="mois" nom="la TVA mois par mois" />
          </div>
          {parMois.visible ? (
            <BarresMois
              mois={mois}
              noms={['Collectée sur tes ventes', 'Déductible sur tes achats']}
            />
          ) : (
            <GraphiqueCache bloc="mois" />
          )}
        </div>
      </div>
      <div className="mt-7 flex items-start gap-2">
        <h3 className="grow">Chiffres clés</h3>
        <Oeil bloc="chiffres" nom="les chiffres clés" />
      </div>
      <Tuiles tuiles={tuiles} haut />
      <div className="mt-7">
        <h3>À faire</h3>
        <ul className="list-disc pl-5">
          {a.aFaire.map((ligne, i) => (
            <li key={i} className="my-1.5">
              <Phrase morceaux={ligne} />
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
