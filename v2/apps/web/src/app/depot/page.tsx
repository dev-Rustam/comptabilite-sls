import type { Metadata } from 'next';
import { PageDepot } from '@/components/depot/page-depot';

export const metadata: Metadata = {
  title: 'Ma compta · envoyer un justificatif',
  robots: { index: false, follow: false },
};

/** Fabriquée à chaque visite : ses scripts portent le nonce de la politique de contenu. */
export const dynamic = 'force-dynamic';

/** Le dépôt d'un salarié par un lien temporaire, sans compte. */
export default function Depot() {
  return <PageDepot />;
}
