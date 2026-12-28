'use client';

import {
  type ColonneModele,
  type ConfigSociete,
  EXEMPLES_MODELE,
  LOGO_LARGEUR,
  type ModeleFacture,
  type PoliceModele,
  TITRE_COLONNE_MAX,
  TITRES_COLONNES,
  suivreExemple,
} from '@compta/engine';
import Link from 'next/link';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { BoutonFichiers } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox, Input } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { cn } from '@/lib/utils';

export type Groupe = 'exemple' | 'logo' | 'style' | 'blocs' | 'tableau' | 'textes' | 'societe';

/** Un groupe de réglages qui s'ouvre et se ferme ; un seul est ouvert à la fois. */
export function Volet({
  nom,
  ouvert,
  basculer,
  signal,
  children,
}: {
  nom: string;
  ouvert: boolean;
  basculer: () => void;
  /** Petite étiquette à droite du nom : ce qui reste à faire. */
  signal?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="border-border border-b">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={ouvert}
          aria-controls={id}
          onClick={basculer}
          className="focus-visible:outline-ring flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-base font-semibold outline-none focus-visible:outline-[3px]"
        >
          <span>{nom}</span>
          <span className="flex items-center gap-2">
            {signal && <Badge variant="no">{signal}</Badge>}
            <span aria-hidden="true" className="text-muted-foreground w-4 text-center">
              {ouvert ? '−' : '+'}
            </span>
          </span>
        </button>
      </h3>
      <div id={id} hidden={!ouvert} className="pb-4">
        {children}
      </div>
    </section>
  );
}

type Changer = (suite: Partial<ModeleFacture>) => void;

/** Une petite facture dessinée, pour reconnaître chaque exemple. */
function Vignette({
  couleur,
  bandeau,
  plein,
}: {
  couleur: string;
  bandeau: boolean;
  plein: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="border-border relative block h-20 w-full overflow-hidden border bg-white"
    >
      <span
        className="absolute top-0 left-0 w-full"
        style={{ height: bandeau ? 18 : 3, background: bandeau ? couleur : 'transparent' }}
      />
      <span
        className="absolute top-2 left-2 h-1.5 w-6"
        style={{ background: bandeau ? '#ffffff' : couleur }}
      />
      <span className="absolute top-6 right-2 h-1 w-8 bg-neutral-300" />
      <span
        className="absolute top-9 right-2 left-2"
        style={{ height: plein ? 7 : 1.5, background: couleur }}
      />
      {[50, 57, 64].map((y) => (
        <span key={y} className="absolute right-2 left-2 h-px bg-neutral-300" style={{ top: y }} />
      ))}
    </span>
  );
}

export function ReglagesExemple({
  m,
  poser,
  importer,
}: {
  m: ModeleFacture;
  poser: (m: ModeleFacture) => void;
  importer: (f: File) => void;
}) {
  return (
    <>
      <p className="aide mt-0">
        Un clic change l’allure. Ton logo, tes titres et tes textes ne bougent pas.
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        {EXEMPLES_MODELE.map((e) => (
          <button
            key={e.cle}
            type="button"
            aria-label={`Exemple ${e.nom}`}
            onClick={() => poser(suivreExemple(m, e))}
            className="border-border hover:border-foreground focus-visible:outline-ring rounded-md border-[1.5px] p-2 text-left outline-none focus-visible:outline-[3px]"
          >
            <Vignette
              couleur={e.style.couleur ?? '#000000'}
              bandeau={e.style.entete === 'bandeau'}
              plein={e.style.tableau !== 'lignes'}
            />
            <span className="mt-1.5 block text-sm font-semibold">{e.nom}</span>
            <span className="text-muted-foreground block text-xs">{e.texte}</span>
          </button>
        ))}
      </div>
      <p className="aide mt-4">Ou reprends l’allure d’une facture que tu as déjà :</p>
      <BoutonFichiers
        accept="application/pdf,image/png,image/jpeg,image/webp"
        choisir={([f]) => f && importer(f)}
        petit
        nom="import-modele"
      >
        Importer une facture
      </BoutonFichiers>
    </>
  );
}

export function ReglagesLogo({
  m,
  changer,
  avecLogo,
  choisir,
  enlever,
  refus,
}: {
  m: ModeleFacture;
  changer: Changer;
  avecLogo: boolean;
  choisir: (f: File) => void;
  enlever: () => void;
  refus: string;
}) {
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2.5">
        <BoutonFichiers
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          choisir={([f]) => f && choisir(f)}
          petit
          nom="logo-modele"
        >
          {avecLogo ? 'Changer le logo' : 'Choisir un logo'}
        </BoutonFichiers>
        {avecLogo && (
          <Button variant="outline" size="sm" onClick={enlever}>
            Enlever le logo
          </Button>
        )}
      </div>
      {refus && (
        <p className="alerte" role="alert">
          {refus}
        </p>
      )}
      {!avecLogo && !refus && (
        <p className="aide">Sans logo, le nom de ta société prend sa place.</p>
      )}
      {avecLogo && (
        <>
          <p className="mb-1.5 text-sm font-medium">Place du logo</p>
          <Segments
            libelle="Place du logo"
            choix={[
              ['gauche', 'Gauche'],
              ['centre', 'Centre'],
              ['droite', 'Droite'],
            ]}
            valeur={m.logoPlace}
            choisir={(logoPlace) => changer({ logoPlace })}
          />
          <Champ libelle={`Largeur du logo : ${m.logoLargeur} mm`}>
            <input
              type="range"
              aria-label="Largeur du logo"
              min={LOGO_LARGEUR.min}
              max={LOGO_LARGEUR.max}
              value={m.logoLargeur}
              onChange={(e) => changer({ logoLargeur: Number(e.target.value) })}
              className="w-full accent-[var(--foreground)]"
            />
          </Champ>
          {m.entete === 'bandeau' && (
            <ChampCase className="mb-0">
              <Checkbox
                checked={m.logoFond}
                onChange={(e) => changer({ logoFond: e.target.checked })}
              />
              Fond blanc derrière le logo
            </ChampCase>
          )}
        </>
      )}
    </>
  );
}

export function ReglagesStyle({
  m,
  changer,
  couleurs,
}: {
  m: ModeleFacture;
  changer: Changer;
  couleurs: readonly string[];
}) {
  return (
    <>
      <p className="mb-1.5 text-sm font-medium">Couleur principale</p>
      <div
        className="mb-3.5 flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Couleur principale"
      >
        {couleurs.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Couleur ${c}`}
            aria-pressed={c === m.couleur}
            onClick={() => changer({ couleur: c })}
            style={{ background: c }}
            className={cn(
              'focus-visible:outline-ring size-9 rounded-md border-[1.5px] outline-offset-2',
              c === m.couleur ? 'border-foreground outline-foreground outline-2' : 'border-border',
            )}
          />
        ))}
        <label className="border-border flex min-h-9 items-center gap-2 rounded-md border-[1.5px] px-2 text-sm font-medium">
          Autre
          <input
            type="color"
            aria-label="Autre couleur"
            value={m.couleur}
            onChange={(e) => changer({ couleur: e.target.value })}
            className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>
      </div>
      <p className="mb-1.5 text-sm font-medium">Haut de la page</p>
      <Segments
        libelle="Haut de la page"
        choix={[
          ['simple', 'Fond blanc'],
          ['bandeau', 'Bandeau de couleur'],
        ]}
        valeur={m.entete}
        choisir={(entete) => changer({ entete })}
      />
      <p className="mb-1.5 text-sm font-medium">Police</p>
      <Segments<PoliceModele>
        libelle="Police"
        className="mb-0"
        choix={[
          ['moderne', 'Moderne'],
          ['classique', 'Classique'],
          ['machine', 'Machine à écrire'],
        ]}
        valeur={m.police}
        choisir={(police) => changer({ police })}
      />
    </>
  );
}

export function ReglagesBlocs({ m, changer }: { m: ModeleFacture; changer: Changer }) {
  const cotes = [
    ['gauche', 'Gauche'],
    ['droite', 'Droite'],
  ] as const;
  return (
    <>
      <p className="mb-1.5 text-sm font-medium">Titre et numéro de la facture</p>
      <Segments
        libelle="Titre et numéro de la facture"
        choix={cotes}
        valeur={m.titrePlace}
        choisir={(titrePlace) => changer({ titrePlace })}
      />
      <p className="mb-1.5 text-sm font-medium">Adresse du client</p>
      <Segments
        libelle="Adresse du client"
        choix={cotes}
        valeur={m.clientPlace}
        choisir={(clientPlace) => changer({ clientPlace })}
      />
      <p className="aide mb-0">
        Le numéro, la date, ton SIRET et la TVA restent toujours affichés : la loi les demande.
      </p>
    </>
  );
}

export function ReglagesTableau({ m, changer }: { m: ModeleFacture; changer: Changer }) {
  const cles = (Object.keys(TITRES_COLONNES) as ColonneModele[]).filter(
    (c) => c !== 'tva' || m.colonneTva,
  );
  return (
    <>
      <p className="mb-1.5 text-sm font-medium">Allure</p>
      <Segments
        libelle="Allure du tableau"
        choix={[
          ['plein', 'Titres en couleur'],
          ['zebre', 'Une ligne sur deux'],
          ['lignes', 'Lignes fines'],
        ]}
        valeur={m.tableau}
        choisir={(tableau) => changer({ tableau })}
      />
      <p className="mb-1.5 text-sm font-medium">Titres des colonnes</p>
      <div className="grid grid-cols-2 gap-x-2.5">
        {cles.map((c) => (
          <Champ key={c} libelle={TITRES_COLONNES[c]}>
            <Input
              maxLength={TITRE_COLONNE_MAX}
              value={m.titres[c]}
              onChange={(e) => changer({ titres: { ...m.titres, [c]: e.target.value } })}
            />
          </Champ>
        ))}
      </div>
      <ChampCase className="mb-0">
        <Checkbox
          checked={m.colonneTva}
          onChange={(e) => changer({ colonneTva: e.target.checked })}
        />
        Ajouter une colonne avec le taux de TVA
      </ChampCase>
    </>
  );
}

export function ReglagesSociete({ cfg, adresse }: { cfg: ConfigSociete; adresse: string }) {
  const lignes = [
    ['Nom', cfg.nom],
    ['Adresse', [cfg.adr, cfg.ville].filter(Boolean).join('\n')],
    ['SIRET', cfg.siret],
    ['N° TVA', cfg.tvai],
    ['IBAN', cfg.iban],
  ] as const;
  return (
    <>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {lignes.map(([nom, v]) => (
          <div key={nom} className="contents">
            <dt className="text-muted-foreground">{nom}</dt>
            <dd className="m-0 break-words whitespace-pre-line">
              {v || <span className="alerte">à remplir</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="aide mt-3 mb-0">
        Ces informations viennent de <Link href={adresse}>Société › Infos</Link>.
      </p>
    </>
  );
}
