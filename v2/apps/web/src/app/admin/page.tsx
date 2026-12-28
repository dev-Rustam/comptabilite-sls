import { EcranTableau } from '@/components/administration/tableau';
import { administration } from '@/lib/serveur/super-admin';

export default async function Page() {
  return <EcranTableau moi={await administration()} />;
}
