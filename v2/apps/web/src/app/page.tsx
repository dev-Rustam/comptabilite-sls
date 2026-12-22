import { redirect } from 'next/navigation';
import { SansSociete } from '@/components/cadre/sans-societe';
import { compteConnecte } from '@/lib/serveur/session';

/** L'adresse du site sans rien derrière : on ouvre la première société du compte. */
export default async function Entree() {
  const compte = await compteConnecte();
  if (!compte) redirect('/connexion');
  const societes = compte.moi.societes;
  const premiere = societes.find((s) => s.id === 'main') ?? societes[0];
  if (premiere) redirect(`/s/${premiere.id}`);
  return <SansSociete nom={compte.moi.nom || compte.moi.login} />;
}
