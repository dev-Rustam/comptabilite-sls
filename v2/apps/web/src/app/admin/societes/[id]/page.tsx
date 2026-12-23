import { EcranProfilSociete } from '@/components/administration/profils';
import { superAdmin } from '@/lib/serveur/super-admin';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await superAdmin();
  const { id } = await params;
  return <EcranProfilSociete key={id} id={id} />;
}
