'use client';

import { PageMenthe } from '@/components/cadre/page-menthe';
import { Button } from '@/components/ui/button';

/** Affichée quand une page ne peut pas se construire (le plus souvent : le serveur de données ne répond pas). */
export default function Erreur({ reset }: { error: Error; reset: () => void }) {
  return (
    <PageMenthe titre="Ma compta">
      <p className="mb-4">
        Le serveur ne répond pas pour l&apos;instant. Tes données ne sont pas perdues : réessaie
        dans un instant.
      </p>
      <Button className="w-full" onClick={reset}>
        Réessayer
      </Button>
    </PageMenthe>
  );
}
