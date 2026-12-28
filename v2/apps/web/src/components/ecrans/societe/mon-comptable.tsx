'use client';

import { Card } from '@/components/ui/card';
import { useDossier } from '@/lib/client/dossier';

/**
 * Qui est le comptable de la société (rien si elle n'en a pas, ou si c'est lui qui regarde) ; pour
 * un sous-compte ou un collaborateur, la personne qui règle son accès.
 */
export function MonComptable() {
  const { moi, societeId, droits } = useDossier();
  const { comptable, donnePar } = moi.societes.find((s) => s.id === societeId) ?? {};
  if (donnePar)
    return (
      <Card className="max-w-[760px]" data-testid="acces-donne">
        <h3 className="mb-1">Ton accès est réglé par {donnePar}</h3>
        <p className="aide mb-0">
          Cette personne choisit les onglets ouverts pour toi. S’il t’en manque un, demande-le-lui.
        </p>
      </Card>
    );
  if (moi.role === 'comptable' || !comptable) return null;
  return (
    <Card className="max-w-[760px]" data-testid="mon-comptable">
      <h3 className="mb-1">Ton comptable : {comptable}</h3>
      <p className="aide mb-0">
        {droits
          ? 'Ton comptable tient ce dossier et choisit les onglets ouverts pour toi. S’il t’en manque un, demande-le-lui. '
          : 'Ton comptable ouvre ce dossier et peut y travailler avec toi. '}
        Pour changer de comptable, demande à l’administrateur du logiciel : rien n’est effacé.
      </p>
    </Card>
  );
}
