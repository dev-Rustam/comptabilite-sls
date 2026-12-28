'use client';

import {
  type Droits,
  MAXIMUM_CABINET,
  MAXIMUM_CLIENT,
  NIVEAUX,
  type Niveau,
  PROFILS_CABINET,
  PROFILS_CLIENT,
  type ProfilDroits,
  RUBRIQUES,
  TEXTES_RUBRIQUES,
  plafonner,
  profilParmi,
  profilsSousCompte,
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

/** Les profils proposés, et le plus qu'on peut donner. */
export interface Regle {
  profils: Readonly<Record<string, ProfilDroits>>;
  maximum: Droits;
}
/** Un comptable règle ce qu'ouvre son client. */
export const POUR_CLIENT: Regle = { profils: PROFILS_CLIENT, maximum: MAXIMUM_CLIENT };
/** Un comptable règle ce que fait son collaborateur. */
export const POUR_CABINET: Regle = { profils: PROFILS_CABINET, maximum: MAXIMUM_CABINET };
/** Un client règle ce qu'ouvre une personne de son entreprise : jamais plus que lui. */
export const pourSousCompte = (plafond: Droits): Regle => ({
  profils: profilsSousCompte(plafond),
  maximum: plafonner(MAXIMUM_CLIENT, plafond),
});

/** Ce qu'un compte ouvre, en un mot. */
export function nomAutorisations(droits: Droits | null, { profils } = POUR_CLIENT): string {
  if (!droits) return 'Tous les onglets';
  const profil = profilParmi(profils, droits);
  return (profil && profils[profil]?.nom) ?? 'Sur mesure';
}

const niveauxPossibles = (n: Niveau): (readonly [Niveau, string])[] =>
  NIVEAUX.slice(0, NIVEAUX.indexOf(n) + 1).map((x) => [x, NOMS_NIVEAUX[x]]);

/** Ce que « faire » veut dire pour les bulletins : seul un collaborateur du cabinet peut l'avoir. */
const AIDE_PAIE = 'Faire : les salariés, les bulletins et les notes de frais.';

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

/** Un profil tout prêt, puis chaque rubrique au choix, dans la limite de la règle. */
export function ChoixDroits({
  regle: { profils, maximum },
  choix,
  choisir,
  toutPossible = false,
}: {
  regle: Regle;
  choix: Droits | null;
  choisir: (d: Droits | null) => void;
  /** Peut-on rendre tous les onglets ? (super administrateur seulement) */
  toutPossible?: boolean;
}) {
  const profil = choix ? profilParmi(profils, choix) : TOUT;
  return (
    <>
      <div
        role="group"
        aria-label="Profil"
        className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5"
      >
        {Object.entries(profils).map(([p, { nom, texte, droits }]) => (
          <CarteProfil
            key={p}
            nom={nom}
            texte={texte}
            choisi={profil === p}
            choisir={() => choisir(droits)}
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
          {RUBRIQUES.filter((r) => maximum[r] !== 'rien').map((r) => {
            const { nom, aide } = TEXTES_RUBRIQUES[r];
            const texte = r === 'bulletins' && maximum[r] === 'faire' ? AIDE_PAIE : aide;
            return (
              <li
                key={r}
                className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-3.5 py-2.5 last:border-b-0"
              >
                <span className="min-w-[180px] flex-1">
                  {nom}
                  {texte && (
                    <span className="text-muted-foreground block text-[13px]">{texte}</span>
                  )}
                </span>
                <Segments
                  libelle={nom}
                  className="mb-0"
                  choix={niveauxPossibles(maximum[r])}
                  valeur={choix[r]}
                  choisir={(n) => choisir({ ...choix, [r]: n })}
                />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/**
 * Change ce qu'un compte peut ouvrir. L'API vérifie ces choix à chacune de ses demandes.
 */
export function FenetreAutorisations({
  nom,
  droits,
  chemin,
  regle = POUR_CLIENT,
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
  regle?: Regle;
  /** Peut-on lui rendre tous les onglets ? (super administrateur seulement) */
  toutPossible?: boolean;
  fermer: () => void;
  fait: () => void;
}) {
  const dire = useMessage();
  const [choix, setChoix] = useState<Droits | null>(droits);
  const [touche, setTouche] = useState(false);
  const [envoi, setEnvoi] = useState(false);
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
        Choisis un profil, puis change une ligne si besoin. Seuls les onglets ouverts s’affichent,
        tout de suite après l’enregistrement.
      </p>
      {!droits && !toutPossible && (
        <p className="alerte" data-testid="tout-ouvert">
          Pour l’instant, ce compte ouvre tous les onglets, comme toi. Choisis un profil pour lui
          donner l’écran simple.
        </p>
      )}
      <ChoixDroits
        regle={regle}
        choix={choix}
        choisir={(d) => {
          setChoix(d);
          setTouche(true);
        }}
        toutPossible={toutPossible}
      />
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
