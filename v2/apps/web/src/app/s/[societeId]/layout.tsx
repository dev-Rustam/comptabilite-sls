import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { BandeauVue } from '@/components/cadre/bandeau-vue';
import { Cadre } from '@/components/cadre/cadre';
import { Aide } from '@/components/support/aide';
import { AnnonceSupport } from '@/components/support/annonce';
import { Messages } from '@/components/ui/toast';
import { FournisseurDossier } from '@/lib/client/dossier';
import { compteConnecte, exigerCompte } from '@/lib/serveur/session';
import { ID_SOCIETE } from '@/lib/types';

interface Parametres {
  params: Promise<{ societeId: string }>;
}

export async function generateMetadata({ params }: Parametres): Promise<Metadata> {
  const { societeId } = await params;
  const compte = await compteConnecte();
  const societe = compte?.moi.societes.find((s) => s.id === societeId);
  return { title: societe ? `${societe.nom} · Ma compta` : 'Ma compta' };
}

/**
 * Toutes les pages d'une société. Avant d'afficher quoi que ce soit, le site
 * demande à l'API qui est connecté et quelles sociétés ce compte peut ouvrir.
 * (L'API refait ce contrôle sur chaque requête de données.)
 */
export default async function PagesSociete({
  children,
  params,
}: Parametres & { children: ReactNode }) {
  const { societeId } = await params;
  const moi = await exigerCompte(compteConnecte);
  if (!ID_SOCIETE.test(societeId) || !moi.societes.some((s) => s.id === societeId)) notFound();
  return (
    <Messages>
      <BandeauVue moi={moi} />
      <FournisseurDossier societeId={societeId} moi={moi}>
        <Cadre>{children}</Cadre>
      </FournisseurDossier>
      <Aide moi={moi} />
      <AnnonceSupport moi={moi} />
    </Messages>
  );
}
