import { redirect } from 'next/navigation';
import { EcranAccueil } from '@/components/ecrans/accueil';
import { compteConnecte } from '@/lib/serveur/session';
import { adressePage, ongletsDuCompte } from '@/lib/types';

/** L'accueil. Un compte à qui il n'est pas ouvert arrive sur le premier onglet qui l'est. */
export default async function PageAccueil({ params }: { params: Promise<{ societeId: string }> }) {
  const { societeId } = await params;
  const moi = (await compteConnecte())?.moi;
  const droits = moi?.societes.find((s) => s.id === societeId)?.droits;
  if (droits?.accueil === 'rien' || moi?.situation === 'seule') {
    const [premier] = ongletsDuCompte(droits ?? null, moi?.role, moi?.situation);
    redirect(adressePage(societeId, premier?.[0] ?? 'compte'));
  }
  return <EcranAccueil />;
}
