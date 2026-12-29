import { redirect } from 'next/navigation';
import { BandeauVue } from '@/components/cadre/bandeau-vue';
import { SansSociete } from '@/components/cadre/sans-societe';
import { Aide } from '@/components/support/aide';
import { Messages } from '@/components/ui/toast';
import { compteConnecte, exigerCompte } from '@/lib/serveur/session';
import { estDuCabinet } from '@/lib/types';

/**
 * L'adresse du site sans rien derrière : on ouvre la première société du compte.
 * Un super administrateur arrive sur son tableau de bord (sauf le compte `admin`,
 * qui garde ses habitudes tant qu'il a les deux rôles), comme les personnes de son
 * équipe ; un comptable et ses collaborateurs sur la liste de leurs clients.
 */
export default async function Entree() {
  const moi = await exigerCompte(compteConnecte);
  if (moi.role === 'aide' || (moi.role === 'superadmin' && !moi.principal)) redirect('/admin');
  if (estDuCabinet(moi)) redirect('/cabinet');
  const { societes } = moi;
  const premiere = societes.find((s) => s.id === 'main') ?? societes[0];
  if (premiere) redirect(`/s/${premiere.id}`);
  return (
    <Messages>
      <BandeauVue moi={moi} />
      <SansSociete moi={moi} />
      <Aide moi={moi} />
    </Messages>
  );
}
