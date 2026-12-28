import { SecuriteCompte } from '@/components/ecrans/societe/securite';
import { comptable } from '@/lib/serveur/comptable';

export default async function Page() {
  return <SecuriteCompte moi={await comptable()} />;
}
