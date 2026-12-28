import { MesClients } from '@/components/cabinet/mes-clients';
import { cabinet } from '@/lib/serveur/comptable';

export default async function Page() {
  return <MesClients moi={await cabinet()} />;
}
