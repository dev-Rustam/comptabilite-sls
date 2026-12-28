import { MesClients } from '@/components/cabinet/mes-clients';
import { comptable } from '@/lib/serveur/comptable';

export default async function Page() {
  return <MesClients moi={await comptable()} />;
}
