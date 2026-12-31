'use client';

import { REFUS_DROITS, REFUS_SITUATION_SEULE, TEXTES_RUBRIQUES, enTete } from '@compta/engine';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CompteurSupport } from '@/components/support/compteur';
import { Badge } from '@/components/ui/badge';
import { Vide } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appelSession } from '@/lib/client/api';
import { useAutomatismes } from '@/lib/client/automatismes';
import { EnLecture, MESSAGES_DOSSIER, useDossier } from '@/lib/client/dossier';
import {
  ONGLETS,
  adressePage,
  estAdministrateur,
  estDuCabinet,
  ongletCourant,
  ongletsDuCompte,
  rubriqueOnglet,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import { NouvelleSociete } from './nouvelle-societe';

const TRIMESTRES = [
  [1, '1er trimestre'],
  [2, '2e trimestre'],
  [3, '3e trimestre'],
  [4, '4e trimestre'],
  [0, 'Année complète'],
] as const;

const NOUVELLE = '__nouvelle';

/** Des pages à lire par nature : inutile d'y dire qu'on ne peut rien modifier. */
const A_LIRE: ReadonlySet<string> = new Set(['', 'bulletins', 'tva']);

/**
 * Le cadre commun à tous les écrans d'une société, comme en v1 : le nom de la
 * société, le choix de la société (chacune s'ouvre dans un nouvel onglet du
 * navigateur), la période, puis les douze onglets, ou ceux que le comptable a ouverts à ce client.
 * L'onglet Situation s'y ajoute, ou les remplace, selon ce que le super administrateur a choisi.
 */
export function Cadre({ children }: { children: ReactNode }) {
  const {
    societeId,
    moi,
    droits,
    simple,
    peut,
    d,
    pret,
    erreur,
    y,
    q,
    choisirPeriode,
    aujourdhui,
  } = useDossier();
  useAutomatismes();
  const chemin = usePathname();
  const dire = useMessage();
  const [creation, setCreation] = useState(false);
  const anneeDuJour = Number(aujourdhui.slice(0, 4));
  const annees = [1, 0, -1, -2, -3].map((k) => anneeDuJour + k);
  if (!annees.includes(y)) annees.push(y);

  const racine = `/s/${societeId}`;
  const partie = chemin === racine ? '' : (chemin.slice(racine.length + 1).split('/')[0] ?? '');
  const courant = ongletCourant(partie);
  const onglets = ongletsDuCompte(droits, moi.role, moi.situation);
  const acces = moi.societes.find((s) => s.id === societeId);
  const comptable = moi.role === 'client' && acces?.comptable;

  // ce qui n'est pas ouvert à ce compte ne s'affiche pas (et l'API ne l'envoie pas)
  const rubrique = rubriqueOnglet(courant);
  const seule = moi.situation === 'seule';
  const ferme =
    (!!droits || seule || courant === 'situation') &&
    courant !== 'compte' &&
    (!onglets.some(([o]) => o === courant) || (simple && partie === 'connexions'));
  // l'accueil fermé mène au premier onglet ouvert, y compris depuis un lien déjà chargé
  const premier = ferme && !partie ? adressePage(societeId, onglets[0]?.[0] ?? 'compte') : '';
  const routeur = useRouter();
  useEffect(() => {
    if (premier) routeur.replace(premier);
  }, [premier, routeur]);
  const regarde =
    !!droits && !moi.lecture && !!rubrique && !A_LIRE.has(courant) && !peut(rubrique, 'faire');

  // les listes à menu latéral ont besoin de largeur
  const large = ['ventes', 'achats', 'banque', 'justificatifs', 'situation'].includes(courant);
  const page = cn('page', large && 'max-w-[1600px]');

  const changerSociete = (id: string): void => {
    if (id === NOUVELLE) setCreation(true);
    else if (id !== societeId) window.open(`/s/${id}`, '_blank', 'noopener');
  };

  const deconnecter = (): void => {
    appelSession('deconnexion')
      .then(() => window.location.assign('/connexion'))
      .catch((e: unknown) => dire(e instanceof ErreurApi ? e.message : 'Déconnexion impossible'));
  };

  return (
    <>
      <header className="bande border-border border-b pt-5">
        <div className={page}>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div>
              <h1>Ma compta</h1>
              <div className="text-muted-foreground mt-1 text-sm" data-testid="nom-societe">
                {enTete(d)}
              </div>
              {comptable && (
                <div className="text-muted-foreground mt-0.5 text-sm" data-testid="son-comptable">
                  Mon comptable : {comptable}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {moi.role === 'superadmin' && (
                <Link href="/admin" className="mr-1.5 font-medium">
                  Super admin
                  <CompteurSupport />
                </Link>
              )}
              {estDuCabinet(moi) && (
                <Link href="/cabinet" className="mr-1.5 font-medium">
                  Mes clients
                </Link>
              )}
              {moi.role === 'admintest' && <Badge className="mr-1.5">Administrateur test</Badge>}
              {!(droits && moi.societes.length === 1) && (
                <Select
                  aria-label="Société"
                  className="mr-1.5 w-auto max-w-[220px]"
                  value={societeId}
                  onChange={(e) => changerSociete(e.target.value)}
                >
                  {moi.societes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nom}
                    </option>
                  ))}
                  {estAdministrateur(moi) && (
                    <option value={NOUVELLE}>+ Ajouter une société</option>
                  )}
                </Select>
              )}
              {droits && (
                <Link href={adressePage(societeId, 'compte')} className="mr-1.5 font-medium">
                  Mon compte
                </Link>
              )}
              {/* (pendant « Voir comme », le bandeau a son bouton « Quitter ») */}
              {!moi.regarde && (
                <button
                  type="button"
                  className="text-muted-foreground mr-2 underline underline-offset-2"
                  onClick={deconnecter}
                >
                  Se déconnecter
                </button>
              )}
              <label htmlFor="periode-annee">Période</label>
              <Select
                aria-label="Trimestre"
                className="w-auto"
                value={q}
                onChange={(e) => choisirPeriode(y, Number(e.target.value))}
              >
                {TRIMESTRES.map(([v, nom]) => (
                  <option key={v} value={v}>
                    {nom}
                  </option>
                ))}
              </Select>
              <Select
                id="periode-annee"
                className="w-auto"
                value={y}
                onChange={(e) => choisirPeriode(Number(e.target.value), q)}
              >
                {annees.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <nav aria-label="Onglets" className="sans-barre mt-4 flex gap-1 overflow-x-auto">
            {onglets.map(([o, nom]) => (
              <Link
                key={o}
                href={o ? `${racine}/${o}` : racine}
                aria-current={o === courant ? 'page' : undefined}
                className={cn(
                  'focus-visible:outline-ring flex-none border-b-[3px] pt-2.5 pb-3 text-[15px] font-medium whitespace-nowrap no-underline outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]',
                  // un onglet de plus que les douze : serrés, ils tiennent encore sur la largeur
                  onglets.length > ONGLETS.length ? 'px-2' : 'px-3',
                  o === courant
                    ? 'border-foreground text-foreground'
                    : 'text-muted-foreground border-transparent',
                )}
              >
                {nom}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="bande pt-6 pb-20">
        <div className={page}>
          {moi.lecture && (
            <div className="text-muted-foreground mb-4 text-sm" data-testid="lecture-seule">
              Accès en lecture seule ({moi.role === 'comptable' ? 'comptable' : 'client'}) : tu peux
              consulter et télécharger, pas modifier.
            </div>
          )}
          {erreur ? (
            <div className="alerte mb-4 text-sm" role="alert">
              {erreur}
            </div>
          ) : (
            !pret && (
              <div className="text-muted-foreground mb-4 text-sm" data-testid="chargement">
                {MESSAGES_DOSSIER.chargement}
              </div>
            )
          )}
          {premier ? null : ferme ? (
            <Vide titre="Cette page n’est pas ouverte pour toi">
              {seule
                ? REFUS_SITUATION_SEULE
                : courant === 'situation'
                  ? REFUS_DROITS.situation
                  : rubrique
                    ? REFUS_DROITS.rien(rubrique)
                    : REFUS_DROITS.paie}
            </Vide>
          ) : (
            <EnLecture seule={regarde}>
              {regarde && rubrique && (
                <p className="aide mt-0" data-testid="a-regarder">
                  Tu peux regarder « {TEXTES_RUBRIQUES[rubrique].nom} », pas modifier
                  {acces?.donnePar
                    ? ` : c’est ${acces.donnePar} qui règle ton accès.`
                    : ' : c’est ton comptable qui s’en occupe.'}
                </p>
              )}
              {children}
            </EnLecture>
          )}
        </div>
      </main>
      <NouvelleSociete ouverte={creation} fermer={() => setCreation(false)} />
    </>
  );
}
