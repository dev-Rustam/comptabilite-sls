'use client';

import { SecuriteCompte } from '@/components/ecrans/societe/securite';
import { MonComptable } from '@/components/ecrans/societe/mon-comptable';
import { BarreTitre } from '@/components/outils';
import { MonEquipeClient } from './sous-comptes';
import { useDossier } from '@/lib/client/dossier';

/** « Mon compte » : son comptable, son équipe, son mot de passe et la double authentification. */
export function EcranMonCompte() {
  const { moi } = useDossier();
  return (
    <section aria-label="Mon compte">
      <BarreTitre
        titre="Mon compte"
        sousTitre={moi.nom ? `${moi.nom} · ${moi.login}` : moi.login}
      />
      <MonComptable />
      <MonEquipeClient />
      <SecuriteCompte moi={moi} />
    </section>
  );
}
