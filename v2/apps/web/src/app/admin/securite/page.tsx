import { SecuriteCompte } from '@/components/ecrans/societe/securite';
import { administration } from '@/lib/serveur/super-admin';

export default async function Page() {
  return <SecuriteCompte moi={await administration()} />;
}
