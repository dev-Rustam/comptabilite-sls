'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMessage } from '@/components/ui/toast';
import { ROLES } from '@/lib/administration';
import { ErreurApi, REPERE_VUE, appelSession } from '@/lib/client/api';
import type { Moi } from '@/lib/types';

/** De qui est cet écran, et qui est-ce : « Boulangerie Exemple », « Camille · client de Martin ». */
function qui({ nom, login, role, societes }: Moi): { titre: string; sous: string } {
  const personne = nom || login;
  const seule = role === 'client' && societes.length === 1 ? societes[0] : undefined;
  const comptable = role === 'client' && societes.find((s) => s.comptable)?.comptable;
  const place = comptable ? `client de ${comptable}` : ROLES[role].toLowerCase();
  return { titre: seule?.nom ?? personne, sous: `${seule ? personne : login} · ${place}` };
}

/** « Voir comme » : le rappel, en haut de chaque page, qu'on regarde l'écran de quelqu'un d'autre. */
export function BandeauVue({ moi }: { moi: Moi }) {
  const dire = useMessage();
  const [envoi, setEnvoi] = useState(false);
  if (!moi.regarde) return null;
  const { titre, sous } = qui(moi);
  const quitter = (): void => {
    setEnvoi(true);
    appelSession('fin-de-vue')
      .then(() => window.location.assign('/admin'))
      .catch((e: unknown) => {
        setEnvoi(false);
        dire(e instanceof ErreurApi ? e.message : 'Réessaie dans un instant');
      });
  };
  return (
    <div
      {...{ [REPERE_VUE]: moi.regarde.id }}
      role="status"
      data-testid="bandeau-vue"
      className="bande bg-foreground text-background sticky top-0 z-30 py-2.5"
    >
      <div className="page flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="m-0 min-w-0">
          <b className="break-words">Tu vois l’écran de : {titre}</b>
          <span className="block text-[13px]">{sous}, en lecture seule</span>
        </p>
        <Button
          size="sm"
          variant="outline"
          className="border-background text-background focus-visible:outline-background"
          disabled={envoi}
          onClick={quitter}
        >
          Quitter
        </Button>
      </div>
    </div>
  );
}
