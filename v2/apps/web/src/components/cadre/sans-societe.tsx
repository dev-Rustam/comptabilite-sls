'use client';

import { Button } from '@/components/ui/button';
import { appelSession } from '@/lib/client/api';
import type { Moi } from '@/lib/types';
import { PageMenthe } from './page-menthe';

/** Un compte auquel aucune société n'est (encore) ouverte. */
export function SansSociete({ moi }: { moi: Moi }) {
  return (
    <PageMenthe titre="Ma compta">
      <p className="mb-4">
        Bonjour {moi.nom || moi.login}. Aucune société ne t&apos;est ouverte pour l&apos;instant :
        demande à l&apos;administrateur de te donner accès à ton dossier.
      </p>
      {!moi.regarde && (
        <Button
          className="w-full"
          onClick={() => {
            void appelSession('deconnexion').finally(() => window.location.assign('/connexion'));
          }}
        >
          Se déconnecter
        </Button>
      )}
    </PageMenthe>
  );
}
