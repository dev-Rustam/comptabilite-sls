'use client';

import { Button } from '@/components/ui/button';
import { appelSession } from '@/lib/client/api';
import { PageMenthe } from './page-menthe';

/** Un compte auquel aucune société n'est (encore) ouverte. */
export function SansSociete({ nom }: { nom: string }) {
  return (
    <PageMenthe titre="Ma compta">
      <p className="mb-4">
        Bonjour {nom}. Aucune société ne t&apos;est ouverte pour l&apos;instant : demande à
        l&apos;administrateur de te donner accès à ton dossier.
      </p>
      <Button
        className="w-full"
        onClick={() => {
          void appelSession('deconnexion').finally(() => window.location.assign('/connexion'));
        }}
      >
        Se déconnecter
      </Button>
    </PageMenthe>
  );
}
