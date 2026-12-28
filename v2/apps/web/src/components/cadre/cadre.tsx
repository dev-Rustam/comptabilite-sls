'use client';

import { enTete } from '@compta/engine';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/input';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appelSession } from '@/lib/client/api';
import { useAutomatismes } from '@/lib/client/automatismes';
import { MESSAGES_DOSSIER, useDossier } from '@/lib/client/dossier';
import { ONGLETS, estAdministrateur, ongletCourant } from '@/lib/types';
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

/**
 * Le cadre commun à tous les écrans d'une société, comme en v1 : le nom de la
 * société, le choix de la société (chacune s'ouvre dans un nouvel onglet du
 * navigateur), la période, puis les douze onglets.
 */
export function Cadre({ children }: { children: ReactNode }) {
  const { societeId, moi, d, pret, erreur, y, q, choisirPeriode, aujourdhui } = useDossier();
  useAutomatismes();
  const chemin = usePathname();
  const dire = useMessage();
  const [creation, setCreation] = useState(false);
  const anneeDuJour = Number(aujourdhui.slice(0, 4));
  const annees = [1, 0, -1, -2, -3].map((k) => anneeDuJour + k);
  if (!annees.includes(y)) annees.push(y);

  const racine = `/s/${societeId}`;
  const courant = ongletCourant(
    chemin === racine ? '' : (chemin.slice(racine.length + 1).split('/')[0] ?? ''),
  );

  // les listes à menu latéral ont besoin de largeur
  const large = ['ventes', 'achats', 'banque', 'justificatifs'].includes(courant);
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
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {moi.role === 'superadmin' && (
                <Link href="/admin" className="mr-1.5 font-medium">
                  Super admin
                </Link>
              )}
              {moi.role === 'comptable' && (
                <Link href="/cabinet" className="mr-1.5 font-medium">
                  Mes clients
                </Link>
              )}
              {moi.role === 'admintest' && <Badge className="mr-1.5">Administrateur test</Badge>}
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
                {estAdministrateur(moi) && <option value={NOUVELLE}>+ Ajouter une société</option>}
              </Select>
              <button
                type="button"
                className="text-muted-foreground mr-2 underline underline-offset-2"
                onClick={deconnecter}
              >
                Se déconnecter
              </button>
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
            {ONGLETS.map(([o, nom]) => (
              <Link
                key={o}
                href={o ? `${racine}/${o}` : racine}
                aria-current={o === courant ? 'page' : undefined}
                className={cn(
                  'focus-visible:outline-ring flex-none border-b-[3px] px-3 pt-2.5 pb-3 text-[15px] font-medium whitespace-nowrap no-underline outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]',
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
      <main className="bande pt-6 pb-16">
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
          {children}
        </div>
      </main>
      <NouvelleSociete ouverte={creation} fermer={() => setCreation(false)} />
    </>
  );
}
