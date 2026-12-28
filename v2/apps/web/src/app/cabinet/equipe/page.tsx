import { MonEquipe } from '@/components/cabinet/equipe';
import { comptable } from '@/lib/serveur/comptable';

export default async function Page() {
  return <MonEquipe moi={await comptable()} />;
}
