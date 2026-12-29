import { EquipeSuperAdmin } from '@/components/administration/equipe';
import { superAdmin } from '@/lib/serveur/super-admin';

export default async function Page() {
  await superAdmin();
  return <EquipeSuperAdmin />;
}
