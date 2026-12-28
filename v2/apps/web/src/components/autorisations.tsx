'use client';

import {
  type Droits,
  MAXIMUM_CLIENT,
  NIVEAUX,
  type Niveau,
  type NomProfil,
  PROFILS_CLIENT,
  RUBRIQUES,
  TEXTES_RUBRIQUES,
  profilDe,
} from '@compta/engine';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Segments } from '@/components/ui/segments';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel } from '@/lib/client/api';
import { cn } from '@/lib/utils';

const NOMS_NIVEAUX: Readonly<Record<Niveau, string>> = {
  rien: 'Rien',
  voir: 'Voir',
  faire: 'Faire',
};
/** Tous les onglets : ni profil, ni limite. */
const TOUT = 'tout';

/** Ce qu'un compte ouvre, en un mot. */
export function nomAutorisations(droits: Droits | null): string {
  if (!droits) return 'Tous les onglets';
  const profil = profilDe(droits);
  return profil ? PROFILS_CLIENT[profil].nom : 'Sur mesure';
}

/** Les niveaux possibles pour une rubrique : jamais plus que ce qu'un client peut avoir. */
const niveauxPossibles = (r: (typeof RUBRIQUES)[number]): (readonly [Niveau, string])[] =>
  NIVEAUX.slice(0, NIVEAUX.indexOf(MAXIMUM_CLIENT[r]) + 1).map((n) => [n, NOMS_NIVEAUX[n]]);

function CarteProfil({
  nom,
  texte,
  choisi,
  choisir,
}: {
  nom: string;
  texte: ReactNode;
  choisi: boolean;
  choisir: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={choisi}
      onClick={choisir}
      className={cn(
        'focus-visible:outline-ring flex flex-col items-start rounded-md border-[1.5px] p-3.5 text-left outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2',
        choisi ? 'border-foreground bg-accent text-accent-foreground' : 'border-border',
      )}
    >
      <b className="block">{nom}</b>
      <span className="mt-0.5 block text-[13px]">{texte}</span>
    </button>
  );
}

/**
 * Ce que le comptable (ou le super administrateur) ouvre à un client : un profil tout prêt, puis
 * chaque rubrique au choix. L'API vérifie ces choix à chaque demande du client.
 */
export function FenetreAutorisations({
  nom,
  droits,
  chemin,
  toutPossible = false,
  fermer,
  fait,
}: {
  /** À qui sont ces autorisations. */
  nom: string;
  /** Celles d'aujourd'hui ; `null` : tous les onglets. */
  droits: Droits | null;
  /** Route de l'API qui les enregistre. */
  chemin: string;
  /** Peut-on lui rendre tous les onglets ? (super administrateur seulement) */
  toutPossible?: boolean;
  fermer: () => void;
  fait: () => void;
}) {
  const dire = useMessage();
  const [choix, setChoix] = useState<Droits | null>(droits);
  const [touche, setTouche] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const profil: NomProfil | typeof TOUT | null = choix ? profilDe(choix) : TOUT;
  const choisir = (d: Droits | null): void => {
    setChoix(d);
    setTouche(true);
  };
  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      await appel(chemin, { methode: 'PUT', corps: { droits: choix } });
      dire('Autorisations enregistrées');
      fait();
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
      setEnvoi(false);
    }
  };
  return (
    <Fenetre titre={`Ce que ${nom} peut ouvrir`} ouverte fermer={fermer}>
      <p className="aide mt-0">
        Choisis un profil, puis change une ligne si besoin. Ton client voit seulement les onglets
        ouverts, tout de suite après l’enregistrement.
      </p>
      {!droits && !toutPossible && (
        <p className="alerte" data-testid="tout-ouvert">
          Pour l’instant, ce compte ouvre tous les onglets, comme toi. Choisis un profil pour lui
          donner l’écran simple.
        </p>
      )}
      <div
        role="group"
        aria-label="Profil"
        className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5"
      >
        {(Object.keys(PROFILS_CLIENT) as NomProfil[]).map((p) => (
          <CarteProfil
            key={p}
            nom={PROFILS_CLIENT[p].nom}
            texte={PROFILS_CLIENT[p].texte}
            choisi={profil === p}
            choisir={() => choisir(PROFILS_CLIENT[p].droits)}
          />
        ))}
        {toutPossible && (
          <CarteProfil
            nom="Tous les onglets"
            texte="Sans limite, la paie comprise : comme une entreprise sans comptable."
            choisi={profil === TOUT}
            choisir={() => choisir(null)}
          />
        )}
      </div>
      {choix && (
        <ul className="border-border mt-0 mb-5 list-none border p-0" data-testid="rubriques">
          {RUBRIQUES.map((r) => (
            <li
              key={r}
              className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-3.5 py-2.5 last:border-b-0"
            >
              <span className="min-w-[180px] flex-1">
                {TEXTES_RUBRIQUES[r].nom}
                {TEXTES_RUBRIQUES[r].aide && (
                  <span className="text-muted-foreground block text-[13px]">
                    {TEXTES_RUBRIQUES[r].aide}
                  </span>
                )}
              </span>
              <Segments
                libelle={TEXTES_RUBRIQUES[r].nom}
                className="mb-0"
                choix={niveauxPossibles(r)}
                valeur={choix[r]}
                choisir={(n) => choisir({ ...choix, [r]: n })}
              />
            </li>
          ))}
        </ul>
      )}
      <BoutonsFenetre>
        <Button disabled={envoi || !touche} onClick={() => void enregistrer()}>
          Enregistrer
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}
