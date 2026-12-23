'use client';

import {
  CONFIRMER_SUPPRESSION,
  type Entreprise,
  URL_INFOGREFFE,
  messagesEntreprise,
  numeroEntreprise,
  numeroValide,
} from '@compta/engine';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErreurApi, appel } from '@/lib/client/api';
import { cn } from '@/lib/utils';

/** Étiquette du moteur : verte (c'est bon), rouge (alerte) ou grise. */
export function Etiquette({ e }: { e: { niveau: 'ok' | 'alerte' | 'neutre'; texte: string } }) {
  return (
    <Badge
      variant={e.niveau === 'ok' ? 'ok' : e.niveau === 'alerte' ? 'no' : 'default'}
      // « Payé en partie · il manque 40,03 € » passe à la ligne dans une colonne étroite
      className="whitespace-normal"
    >
      {e.texte}
    </Badge>
  );
}

/**
 * Bouton « Supprimer » de la v1 : le premier clic demande confirmation (le
 * texte devient « Confirmer la suppression »), le second supprime.
 */
export function BoutonSupprimer({
  supprimer,
  texte = 'Supprimer',
  confirmer = CONFIRMER_SUPPRESSION,
  petit = false,
}: {
  supprimer: () => void | Promise<void>;
  texte?: string;
  confirmer?: string;
  petit?: boolean;
}) {
  const [sur, setSur] = useState(false);
  return (
    <Button
      variant="outline"
      size={petit ? 'sm' : 'default'}
      onClick={() => {
        if (sur) void supprimer();
        else setSur(true);
      }}
    >
      {sur ? confirmer : texte}
    </Button>
  );
}

/** Bouton qui ouvre le choix de fichiers (le champ de fichier lui-même est caché). */
export function BoutonFichiers({
  children,
  accept,
  plusieurs = false,
  choisir,
  variante = 'outline',
  petit = false,
  disabled = false,
  nom,
}: {
  children: ReactNode;
  accept: string;
  plusieurs?: boolean;
  choisir: (fichiers: File[]) => void;
  variante?: 'default' | 'outline';
  petit?: boolean;
  disabled?: boolean;
  /** Nom du champ, pour les tests. */
  nom?: string;
}) {
  const champ = useRef<HTMLInputElement>(null);
  return (
    <label
      className={cn(
        buttonVariants({ variant: variante, size: petit ? 'sm' : 'default' }),
        'm-0',
        disabled && 'pointer-events-none opacity-40',
      )}
    >
      {children}
      <input
        ref={champ}
        type="file"
        hidden
        data-testid={nom}
        accept={accept}
        multiple={plusieurs}
        disabled={disabled}
        onChange={(e) => {
          const fichiers = [...(e.target.files ?? [])];
          // le champ est vidé : choisir deux fois le même fichier doit marcher
          e.target.value = '';
          if (fichiers.length) choisir(fichiers);
        }}
      />
    </label>
  );
}

/**
 * « SIRET ou SIREN » avec le bouton « Remplir » : cherche l'entreprise dans
 * l'annuaire officiel (par le serveur) et rend sa fiche. La recherche part
 * toute seule dès que 14 chiffres sont tapés, comme en v1.
 */
export function RechercheEntreprise({
  libelle,
  valeur,
  changer,
  trouver,
  id,
}: {
  libelle: string;
  valeur: string;
  changer: (v: string) => void;
  trouver: (e: Entreprise) => void;
  id: string;
}) {
  const [etat, setEtat] = useState<{ texte: string; alerte: boolean; siren: string }>({
    texte: '',
    alerte: false,
    siren: '',
  });
  const [cherche, setCherche] = useState(false);

  const chercher = async (saisie: string): Promise<void> => {
    const q = numeroEntreprise(saisie);
    if (!numeroValide(q)) {
      setEtat({ texte: messagesEntreprise.numeroInvalide, alerte: true, siren: '' });
      return;
    }
    setCherche(true);
    setEtat({ texte: messagesEntreprise.recherche, alerte: false, siren: '' });
    try {
      const e = await appel<Entreprise>(`/entreprise?q=${q}`);
      trouver(e);
      setEtat({ texte: messagesEntreprise.trouve(e.ferme), alerte: false, siren: q.slice(0, 9) });
    } catch (e) {
      const texte =
        e instanceof ErreurApi && e.message
          ? e.message
          : messagesEntreprise.impossible('serveur injoignable', 'annuaire injoignable');
      setEtat({ texte, alerte: true, siren: '' });
    } finally {
      setCherche(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-end gap-2.5">
        <label className="mb-0 block min-w-[200px] flex-1 text-sm font-medium" htmlFor={id}>
          <span>{libelle}</span>
          <Input
            id={id}
            className="mt-1"
            inputMode="numeric"
            autoComplete="off"
            value={valeur}
            onChange={(e) => {
              changer(e.target.value);
              if (e.target.value.replace(/\D/g, '').length === 14) void chercher(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void chercher(valeur);
              }
            }}
          />
        </label>
        <Button variant="outline" disabled={cherche} onClick={() => void chercher(valeur)}>
          Remplir
        </Button>
      </div>
      <p className={cn('aide mt-1.5 min-h-5', etat.alerte && 'alerte')} aria-live="polite">
        {etat.texte}
        {etat.siren && (
          <>
            {' '}
            <a
              href={URL_INFOGREFFE}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                void navigator.clipboard?.writeText(etat.siren).catch(() => undefined);
              }}
            >
              {messagesEntreprise.infogreffe(etat.siren)}
            </a>
          </>
        )}
      </p>
    </>
  );
}

/** Titre d'une partie d'écran avec ses boutons à droite (`.bar-actions` de la v1). */
export function BarreTitre({
  titre,
  sousTitre,
  children,
}: {
  titre: string;
  /** Petite phrase grise sous le titre. */
  sousTitre?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="m-0">{titre}</h2>
        {sousTitre && <p className="aide mt-1 mb-0">{sousTitre}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2.5">{children}</div>}
    </div>
  );
}

/** Grille de champs côte à côte (2 ou 3 colonnes), qui s'empilent sur téléphone. */
export function Grille({
  colonnes = 2,
  children,
  className,
}: {
  colonnes?: 2 | 3 | 4;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'max-tel:grid-cols-1 grid gap-x-3.5',
        colonnes === 2 && 'grid-cols-2',
        colonnes === 3 && 'grid-cols-3',
        colonnes === 4 && 'grid-cols-4 max-[900px]:grid-cols-2',
        className,
      )}
    >
      {children}
    </div>
  );
}
