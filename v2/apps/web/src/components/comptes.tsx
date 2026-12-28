'use client';

import type { ReactNode } from 'react';
import { BoutonSupprimer } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useMessage } from '@/components/ui/toast';
import { jourFr } from '@/lib/administration';
import { ErreurApi, appel } from '@/lib/client/api';

/** Un compte dans une liste : qui c'est, ce qu'il ouvre, et ce qu'on peut y changer. */
export function LigneCompte({
  compte: { nom, login, derniere, bloque },
  children,
  actions,
}: {
  compte: { nom: string; login: string; derniere: string; bloque: boolean };
  /** Ce qu'il ouvre. */
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3.5 py-2.5 last:border-b-0">
      <span className="min-w-[180px] flex-1">
        <b className="break-words">{nom || login}</b> {bloque && <Badge variant="no">Bloqué</Badge>}
        <span className="text-muted-foreground block text-[13px] break-words">
          {nom && `${login} · `}
          {derniere ? `vu le ${jourFr(derniere)}` : 'jamais connecté'}
        </span>
        <span className="block text-[13px]">{children}</span>
      </span>
      {actions && <span className="flex flex-wrap gap-2">{actions}</span>}
    </li>
  );
}

/** Le cadre d'une liste de comptes. */
export function ListeComptes({ nom, children }: { nom: string; children: ReactNode }) {
  return (
    <ul className="border-border mt-0 mb-5 list-none border p-0" data-testid={nom}>
      {children}
    </ul>
  );
}

/** Bloque un compte, ou le débloque. Rien n'est effacé : ce qu'il a fait reste dans le dossier. */
export function BoutonBloquer({
  bloque,
  chemin,
  fait,
  petit = true,
}: {
  bloque: boolean;
  /** Route de l'API qui l'enregistre. */
  chemin: string;
  fait: () => void;
  petit?: boolean;
}) {
  const dire = useMessage();
  const changer = async (): Promise<void> => {
    try {
      await appel(chemin, { methode: 'PUT', corps: { bloque: !bloque } });
      dire(bloque ? 'Accès débloqué' : 'Accès bloqué');
      fait();
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
    }
  };
  if (bloque)
    return (
      <Button size={petit ? 'sm' : 'default'} variant="outline" onClick={() => void changer()}>
        Débloquer
      </Button>
    );
  return (
    <BoutonSupprimer petit={petit} texte="Bloquer" confirmer="Confirmer" supprimer={changer} />
  );
}
