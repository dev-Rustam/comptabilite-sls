import { redirect } from 'next/navigation';
import { EcranAccueil } from '@/components/ecrans/accueil';
import { compteConnecte } from '@/lib/serveur/session';
import { adressePage, ongletsDuCompte } from '@/lib/types';

/** L'accueil. Un client à qui il n'est pas ouvert arrive sur le premier onglet qui l'est. */
export default async function PageAccueil({ params }: { params: Promise<{ societeId: string }> }) {
  const { societeId } = await params;
  const droits = (await compteConnecte())?.moi.societes.find((s) => s.id === societeId)?.droits;
  if (droits?.accueil === 'rien')
    redirect(adressePage(societeId, ongletsDuCompte(droits)[0]?.[0] ?? 'compte'));
  return <EcranAccueil />;
}
