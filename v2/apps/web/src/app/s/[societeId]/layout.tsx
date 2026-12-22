import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Cadre } from '@/components/cadre/cadre';
import { Messages } from '@/components/ui/toast';
import { FournisseurDossier } from '@/lib/client/dossier';
import { compteConnecte } from '@/lib/serveur/session';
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
  const compte = await compteConnecte();
  if (!compte) redirect('/connexion');
  if (!ID_SOCIETE.test(societeId) || !compte.moi.societes.some((s) => s.id === societeId)) {
    notFound();
  }
  return (
    <Messages>
      <FournisseurDossier societeId={societeId} moi={compte.moi}>
        <Cadre>{children}</Cadre>
      </FournisseurDossier>
    </Messages>
  );
}
