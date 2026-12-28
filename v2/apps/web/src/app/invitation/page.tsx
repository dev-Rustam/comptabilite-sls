import type { Metadata } from 'next';
import { PageInvitation } from '@/components/cadre/invitation';
import { compteConnecte } from '@/lib/serveur/session';

export const metadata: Metadata = {
  title: 'Ma compta · invitation',
  robots: { index: false, follow: false },
};

/** Fabriquée à chaque visite : ses scripts portent le nonce de la politique de contenu. */
export const dynamic = 'force-dynamic';

/** Un lien d'invitation : la personne crée son compte, ou s'en sert avec celui qu'elle a déjà. */
export default async function Invitation() {
  return <PageInvitation moi={(await compteConnecte())?.moi ?? null} />;
}
