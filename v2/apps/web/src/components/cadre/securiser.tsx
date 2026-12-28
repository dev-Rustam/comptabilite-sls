'use client';

import { useState } from 'react';
import { CodesSecours, InstallerCode, nouvelleCle } from '@/components/ecrans/societe/securite';
import { Button } from '@/components/ui/button';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appelSession } from '@/lib/client/api';
import { PageMenthe } from './page-menthe';

type Etape =
  | { quoi: 'depart' }
  | { quoi: 'installer'; cle: { secret: string; uri: string } }
  | { quoi: 'codes'; secours: string[] };

/**
 * Le code à la connexion, obligatoire pour les comptes qui voient plusieurs dossiers. Tant qu'il
 * n'est pas installé, cette page est la seule qui s'ouvre (l'API refuse tout le reste).
 */
export function Securiser() {
  const dire = useMessage();
  const [etape, setEtape] = useState<Etape>({ quoi: 'depart' });
  const echec = (e: unknown): void =>
    dire(e instanceof ErreurApi && e.message ? e.message : 'Réessaie dans un instant');

  if (etape.quoi === 'codes')
    return (
      <PageMenthe titre="C’est prêt" large>
        <CodesSecours codes={etape.secours} fini={() => window.location.assign('/')} />
      </PageMenthe>
    );
  return (
    <PageMenthe titre="Protège ton compte" large>
      {etape.quoi === 'depart' ? (
        <>
          <p className="mb-3">
            Ton compte ouvre les dossiers de plusieurs entreprises : ton mot de passe seul ne suffit
            pas. À chaque connexion, ton téléphone te donnera un code à 6 chiffres.
          </p>
          <p className="mb-4">Garde ton téléphone à côté de toi pour l’installation.</p>
          <Button
            className="w-full"
            onClick={() => {
              nouvelleCle().then((cle) => setEtape({ quoi: 'installer', cle }), echec);
            }}
          >
            Installer le code sur mon téléphone
          </Button>
        </>
      ) : (
        <InstallerCode cle={etape.cle} fait={(secours) => setEtape({ quoi: 'codes', secours })} />
      )}
      <button
        type="button"
        className="mt-4 text-sm underline underline-offset-2"
        onClick={() => {
          appelSession('deconnexion').then(() => window.location.assign('/connexion'), echec);
        }}
      >
        Se déconnecter
      </button>
    </PageMenthe>
  );
}
