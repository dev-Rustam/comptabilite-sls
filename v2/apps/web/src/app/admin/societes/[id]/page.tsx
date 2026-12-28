import { EcranProfilSociete } from '@/components/administration/profils';
import { administration } from '@/lib/serveur/super-admin';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EcranProfilSociete key={id} id={id} moi={await administration()} />;
}
