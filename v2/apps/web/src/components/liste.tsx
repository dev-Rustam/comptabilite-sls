'use client';

import {
  type EtatListe,
  type LigneListe,
  appliquerListe,
  colonneMontant,
  colonnesMontant,
  effacerListe,
  etatListeVide,
  trierColonne,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { CHAMP, Checkbox } from '@/components/ui/input';
import { Table, Td, Th } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export interface ColonneListe {
  /** Titre de la colonne (vide : colonne des boutons, ni triée ni cherchée). */
  titre: string;
  /** Montants : alignés à droite. */
  droite?: boolean;
  /** Titre court affiché dans l'en-tête, quand une ligne de groupes donne déjà le reste. */
  court?: string;
  className?: string;
}

/** Un titre au-dessus de plusieurs colonnes (« Prévoyance » au-dessus de « Salarié » et « Employeur »). */
export interface GroupeColonnes {
  titre: string;
  /** Nombre de colonnes couvertes. */
  colonnes: number;
  droite?: boolean;
}

export interface LigneAffichee extends LigneListe {
  cle: string;
  /** Ce qui s'affiche dans chaque case, quand ce n'est pas seulement le texte de `cases`. */
  rendu?: readonly ReactNode[];
  className?: string;
  /** Ouvre la fiche de la ligne : un clic n'importe où, sauf sur un lien, un bouton ou un champ. */
  ouvrir?: () => void;
}

/** Cases à cocher en tête de ligne. */
export interface SelectionListe {
  choisies: ReadonlySet<string>;
  changer: (choisies: ReadonlySet<string>) => void;
}

/** Colonne des boutons d'une liste large (sur téléphone, la ligne est une fiche : rien à fixer). */
const FIXE =
  'min-[600px]:bg-background min-[600px]:border-l-border min-[600px]:sticky min-[600px]:right-0 min-[600px]:border-l';

/** Ce qui garde son propre clic à l'intérieur d'une ligne qui s'ouvre. */
const CLIQUABLE = 'a, button, input, select, textarea, label, [role="option"]';

/**
 * Ce que l'utilisateur a choisi sur chaque liste (tri, recherche, filtre),
 * gardé tant que la page reste ouverte, comme en v1 : on retrouve sa liste
 * telle quelle en revenant sur un onglet.
 */
const ETATS = new Map<string, EtatListe>();

/**
 * Une liste de la v1 : un clic sur un titre trie la colonne (un second clic
 * inverse), la recherche ignore les accents et les majuscules, et le filtre
 * garde les lignes dont le montant est entre un minimum et un maximum, sur la
 * colonne choisie. Avec moins de deux lignes, la liste s'affiche telle quelle.
 */
export function Liste({
  nom,
  colonnes,
  lignes,
  groupes,
  pied,
  empile = true,
  className,
  selection,
  boutonsFixes = false,
  nue = false,
}: {
  /** Nom unique de la liste, pour retrouver son tri et sa recherche. */
  nom: string;
  colonnes: readonly ColonneListe[];
  lignes: readonly LigneAffichee[];
  /** Ligne de titres au-dessus des colonnes, quand elles vont par groupes. */
  groupes?: readonly GroupeColonnes[];
  /** Lignes de total, toujours en bas, jamais triées ni filtrées. */
  pied?: ReactNode;
  /** Sur téléphone, chaque ligne devient une fiche (par défaut). */
  empile?: boolean;
  className?: string;
  selection?: SelectionListe;
  /** Liste large : les boutons de chaque ligne restent visibles à droite quand elle défile. */
  boutonsFixes?: boolean;
  /** Sans recherche ni tri : la page a sa propre recherche, et un ordre qui compte. */
  nue?: boolean;
}) {
  const [etat, setEtat] = useState<EtatListe>(() => ETATS.get(nom) ?? etatListeVide());
  const titres = useMemo(() => colonnes.map((c) => c.titre), [colonnes]);
  const outils = !nue && lignes.length >= 2;
  const montants = useMemo(
    () => (outils ? colonnesMontant(titres, lignes) : []),
    [outils, titres, lignes],
  );
  const nc = outils ? colonneMontant(titres, lignes, etat.nc) : -1;
  const vue = useMemo(
    () => (outils ? appliquerListe(lignes, { ...etat, nc }) : null),
    [outils, lignes, etat, nc],
  );

  const changer = (suite: EtatListe): void => {
    ETATS.set(nom, suite);
    setEtat(suite);
  };
  const trier = (i: number): void => changer(trierColonne({ ...etat, nc }, i, lignes, titres[i]));

  const ordre = vue ? vue.ordre : lignes.map((_, i) => i);
  const visibles = selection ? lignes.filter((_, i) => !vue?.cachees.has(i)).map((l) => l.cle) : [];
  const toutes = visibles.length > 0 && visibles.every((c) => selection?.choisies.has(c));

  return (
    <div className={className} data-testid={`liste-${nom}`}>
      {outils && vue && (
        <div className="mb-2 flex flex-wrap items-center gap-2" data-testid={`outils-${nom}`}>
          <input
            type="search"
            className={cn(
              CHAMP,
              'max-w-[280px] min-w-[150px] flex-[1_1_200px] px-2 py-1.5 text-sm',
            )}
            placeholder="Rechercher (nom, libellé, n°…)"
            aria-label="Rechercher dans la liste"
            value={etat.q}
            onChange={(e) => changer({ ...etat, q: e.target.value })}
          />
          {montants.length > 0 && (
            <>
              <select
                className={cn(CHAMP, 'w-auto px-2 py-1.5 text-sm')}
                aria-label="Colonne du montant"
                value={nc}
                onChange={(e) => changer({ ...etat, nc: Number(e.target.value) })}
              >
                {montants.map((i) => (
                  <option key={i} value={i}>
                    {titres[i]}
                  </option>
                ))}
              </select>
              <input
                className={cn(CHAMP, 'w-[110px] px-2 py-1.5 text-sm')}
                inputMode="decimal"
                placeholder="minimum"
                aria-label="Montant minimum"
                value={etat.min}
                onChange={(e) => changer({ ...etat, min: e.target.value })}
              />
              <input
                className={cn(CHAMP, 'w-[110px] px-2 py-1.5 text-sm')}
                inputMode="decimal"
                placeholder="maximum"
                aria-label="Montant maximum"
                value={etat.max}
                onChange={(e) => changer({ ...etat, max: e.target.value })}
              />
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => changer(effacerListe({ ...etat, nc }))}
          >
            Effacer
          </Button>
          <span className="text-muted-foreground text-[13px]" data-testid={`compteur-${nom}`}>
            {vue.compteur}
          </span>
        </div>
      )}
      <Table empile={empile}>
        <thead>
          {groupes && (
            <tr>
              {groupes.map((g, i) => (
                <Th key={i} colSpan={g.colonnes} droite={g.droite} className="border-b-0 pb-0">
                  {g.titre}
                </Th>
              ))}
            </tr>
          )}
          <tr>
            {selection && (
              <Th className="w-8">
                <Checkbox
                  aria-label="Tout cocher"
                  checked={toutes}
                  onChange={() => selection.changer(new Set(toutes ? [] : visibles))}
                />
              </Th>
            )}
            {colonnes.map((c, i) => {
              const triable = outils && c.titre !== '';
              const sens = etat.col === i ? (etat.dir > 0 ? 'ascending' : 'descending') : 'none';
              return (
                <Th
                  key={i}
                  droite={c.droite}
                  className={cn(
                    triable && 'cursor-pointer select-none',
                    boutonsFixes && c.titre === '' && FIXE,
                    c.className,
                  )}
                  {...(triable
                    ? {
                        tabIndex: 0,
                        'aria-sort': sens,
                        onClick: () => trier(i),
                        onKeyDown: (e: React.KeyboardEvent) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            trier(i);
                          }
                        },
                      }
                    : {})}
                >
                  {c.court ?? c.titre}
                  {triable && etat.col === i ? (etat.dir > 0 ? ' ▲' : ' ▼') : ''}
                </Th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {ordre.map((rang) => {
            const l = lignes[rang];
            if (!l) return null;
            return (
              <tr
                key={l.cle}
                hidden={vue?.cachees.has(rang)}
                className={cn(l.ouvrir && 'hover:bg-muted cursor-pointer', l.className)}
                onClick={
                  l.ouvrir &&
                  ((e) => {
                    if (!(e.target as Element).closest(CLIQUABLE)) l.ouvrir?.();
                  })
                }
              >
                {selection && (
                  <Td titre="Cocher">
                    <Checkbox
                      aria-label={`Cocher ${l.cases.filter(Boolean).slice(0, 4).join(' ')}`}
                      checked={selection.choisies.has(l.cle)}
                      onChange={(e) => {
                        const suite = new Set(selection.choisies);
                        if (e.target.checked) suite.add(l.cle);
                        else suite.delete(l.cle);
                        selection.changer(suite);
                      }}
                    />
                  </Td>
                )}
                {colonnes.map((c, i) => (
                  <Td
                    key={i}
                    droite={c.droite}
                    titre={c.titre || undefined}
                    actions={c.titre === ''}
                    className={cn(boutonsFixes && c.titre === '' && FIXE, c.className)}
                  >
                    {l.rendu?.[i] ?? l.cases[i] ?? ''}
                  </Td>
                ))}
              </tr>
            );
          })}
          {pied}
        </tbody>
      </Table>
    </div>
  );
}
