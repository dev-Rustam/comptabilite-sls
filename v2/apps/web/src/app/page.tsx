import { redirect } from 'next/navigation';
import { SansSociete } from '@/components/cadre/sans-societe';
import { compteConnecte } from '@/lib/serveur/session';

/**
 * L'adresse du site sans rien derrière : on ouvre la première société du compte.
 * Un super administrateur arrive sur son tableau de bord (sauf le compte `admin`,
 * qui garde ses habitudes tant qu'il a les deux rôles), un comptable sur la liste
 * de ses clients.
 */
export default async function Entree() {
  const compte = await compteConnecte();
  if (!compte) redirect('/connexion');
  if (compte.moi.role === 'superadmin' && !compte.moi.principal) redirect('/admin');
  if (compte.moi.role === 'comptable') redirect('/cabinet');
  const societes = compte.moi.societes;
  const premiere = societes.find((s) => s.id === 'main') ?? societes[0];
  if (premiere) redirect(`/s/${premiere.id}`);
  return <SansSociete nom={compte.moi.nom || compte.moi.login} />;
}
