'use client';

import { accueil, eur } from '@compta/engine';
import { useMemo } from 'react';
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

/** La TVA de la période dans le grand aplat menthe, la TVA mois par mois, les chiffres clés, et ce qui reste à faire. */
function AccueilComplet() {
  const { d, y, q, aujourdhui, peut } = useDossier();
  const a = useMemo(() => accueil(d, y, q, aujourdhui), [d, y, q, aujourdhui]);
  // sans les salaires ni les comptes, le résultat serait faux : il ne se montre qu'à qui peut l'ouvrir
  const tuiles = a.tuiles.filter(
    (t) => peut('resultat', 'voir') || !t.libelle.startsWith('Résultat'),
  );
  const mois = useMemo(
    () => a.mois.map((m) => ({ nom: m.nom, note: 'net ' + eur(m.net), a: m.coll, b: m.ded })),
    [a],
  );

  return (
    <section aria-label="Accueil">
      <PagesAccueil page="" />
      <div className="border-border grid grid-cols-2 border max-[760px]:grid-cols-1">
        <div className="bg-accent text-accent-foreground p-7">
          <div className="font-semibold" data-testid="tva-titre">
            {a.titre}
          </div>
          <div
            className="num text-[clamp(44px,6vw,76px)] font-bold whitespace-nowrap"
            data-testid="tva-montant"
          >
            {eur(a.tva)}
          </div>
          <p className="mt-1.5 text-[15px]">{a.detail}</p>
          <p className="mt-1.5 text-[15px]">{a.echeance}</p>
        </div>
        <div className="px-7 py-6">
          <h3>TVA mois par mois</h3>
          <BarresMois
            mois={mois}
            noms={['Collectée sur tes ventes', 'Déductible sur tes achats']}
          />
        </div>
      </div>
      <Tuiles tuiles={tuiles} />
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
    </section>
  );
}
