'use client';

import { listeComptes, messagesBanque, normTxt, pickVal } from '@compta/engine';
import { Popover } from 'radix-ui';
import { useId, useMemo, useRef, useState } from 'react';
import { CHAMP } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface CompteCherche {
  libelle: string;
  /** Le libellé sans accents ni majuscules. */
  cherche: string;
  /** Le numéro du compte. */
  numero: string;
}

let COMPTES: CompteCherche[] | null = null;

/** Les comptes du plan 2026, raccourcis d'abord, préparés une fois pour la recherche. */
const comptes = (): CompteCherche[] =>
  (COMPTES ??= listeComptes().map((libelle) => ({
    libelle,
    cherche: normTxt(libelle),
    numero: /\d{3,6}/.exec(libelle)?.[0] ?? '',
  })));

/** Nombre de comptes montrés à la fois : au-delà, il faut préciser la recherche. */
export const COMPTES_MONTRES = 40;

/**
 * Les comptes qui correspondent à ce qui est tapé, sans tenir compte des
 * accents ni des majuscules. Chaque mot doit s'y trouver ; un nombre doit être
 * le début du numéro de compte (« 62 » montre les comptes 62…).
 */
export function comptesTrouves(saisie: string, max = COMPTES_MONTRES, filtre?: RegExp): string[] {
  const mots = normTxt(saisie)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const trouves: string[] = [];
  for (const c of comptes()) {
    if (filtre && !filtre.test(c.numero)) continue;
    if (mots.every((m) => (/^\d+$/.test(m) ? c.numero.startsWith(m) : c.cherche.includes(m)))) {
      trouves.push(c.libelle);
      if (trouves.length >= max) break;
    }
  }
  return trouves;
}

/**
 * Recherche d'un compte dans le plan comptable 2026 : on tape un numéro ou un
 * mot, la liste suit. Choisir un compte dans la liste, appuyer sur Entrée ou
 * quitter le champ avec un compte reconnu le valide tout de suite, comme en v1.
 */
export function ChoixCompte({
  valeur,
  changer,
  valider = () => undefined,
  libelle,
  exemple = messagesBanque.chercher,
  propose = false,
  filtre,
  entreeEnvoie = false,
  className,
}: {
  valeur: string;
  changer: (v: string) => void;
  /** Un compte reconnu vient d'être choisi ou tapé (inutile dans un formulaire qui a son bouton). */
  valider?: (v: string) => void;
  /** Nom du champ pour les lecteurs d'écran. */
  libelle: string;
  /** Texte gris affiché tant que le champ est vide. */
  exemple?: string;
  /** Vrai quand le champ montre une proposition : il est mis en avant. */
  propose?: boolean;
  /** Seuls les comptes dont le numéro correspond sont proposés (« 6… » pour un achat). */
  filtre?: RegExp;
  /** Dans une saisie rapide : avec un compte reconnu, Entrée envoie le formulaire. */
  entreeEnvoie?: boolean;
  className?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const champ = useRef<HTMLInputElement>(null);
  /** Ce que le champ contenait en y entrant : on ne valide que ce qui a changé. */
  const depart = useRef(valeur);
  const id = useId();
  const trouves = useMemo(
    () => (ouvert ? comptesTrouves(valeur, COMPTES_MONTRES, filtre) : []),
    [ouvert, valeur, filtre],
  );

  const prendre = (v: string): void => {
    changer(v);
    depart.current = v;
    setOuvert(false);
    setActif(-1);
    valider(v);
  };
  const viser = (i: number): void => {
    setActif(i);
    document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <Popover.Root open={ouvert && trouves.length > 0} onOpenChange={setOuvert}>
      <Popover.Anchor asChild>
        <input
          ref={champ}
          role="combobox"
          aria-label={libelle}
          aria-expanded={ouvert && trouves.length > 0}
          aria-controls={`${id}-liste`}
          aria-autocomplete="list"
          aria-activedescendant={actif >= 0 ? `${id}-${actif}` : undefined}
          autoComplete="off"
          placeholder={exemple}
          className={cn(
            CHAMP,
            'm-0 min-w-[16em] flex-1',
            propose && 'border-foreground',
            className,
          )}
          value={valeur}
          onFocus={() => {
            depart.current = valeur;
          }}
          onChange={(e) => {
            changer(e.target.value);
            setOuvert(true);
            setActif(-1);
          }}
          onClick={() => setOuvert(true)}
          onBlur={() => {
            setOuvert(false);
            if (valeur !== depart.current && pickVal(valeur)) {
              depart.current = valeur;
              valider(valeur);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!ouvert) setOuvert(true);
              else viser(Math.min(actif + 1, trouves.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              viser(Math.max(actif - 1, 0));
            } else if (e.key === 'Enter') {
              const choisi = ouvert && actif >= 0 ? trouves[actif] : undefined;
              if (choisi) {
                e.preventDefault();
                prendre(choisi);
              } else if (pickVal(valeur) && entreeEnvoie) {
                setOuvert(false);
              } else if (pickVal(valeur)) {
                e.preventDefault();
                prendre(valeur);
              }
            } else if (e.key === 'Escape' && ouvert) {
              e.stopPropagation();
              setOuvert(false);
            }
          }}
        />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          // le curseur reste dans le champ : la liste ne prend jamais le focus
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => {
            if (e.target === champ.current) e.preventDefault();
          }}
          onMouseDown={(e) => e.preventDefault()}
          className="border-foreground bg-background z-50 max-h-[min(320px,var(--radix-popover-content-available-height))] w-[max(var(--radix-popover-trigger-width),18rem)] max-w-[calc(100vw-16px)] overflow-y-auto rounded-md border-[1.5px] py-1 shadow-lg"
        >
          <ul id={`${id}-liste`} role="listbox" aria-label={libelle}>
            {trouves.map((c, i) => (
              <li
                key={c}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === actif}
                className={cn(
                  'cursor-pointer px-3 py-2 text-sm',
                  i === actif ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
                )}
                onClick={() => prendre(c)}
              >
                {c}
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
