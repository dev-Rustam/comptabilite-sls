import { EcranConversation } from '@/components/support/boite';
import { administration } from '@/lib/serveur/super-admin';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EcranConversation key={id} id={id} moi={await administration()} />;
}
