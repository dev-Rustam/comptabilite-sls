import { EcranTableau } from '@/components/administration/tableau';
import { superAdmin } from '@/lib/serveur/super-admin';

export default async function Page() {
  return <EcranTableau moi={await superAdmin()} />;
}
