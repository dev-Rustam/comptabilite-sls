import { EcranProfilCompte } from '@/components/administration/profils';
import { administration } from '@/lib/serveur/super-admin';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // `key` : passer d'un profil à l'autre repart de zéro, sans montrer le précédent
  return <EcranProfilCompte key={id} id={id} moi={await administration()} />;
}
