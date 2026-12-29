import type { Metadata } from 'next';
import { SuivreLien } from '@/components/support/suivre-lien';

export const metadata: Metadata = {
  title: 'Ma compta',
  robots: { index: false, follow: false },
};

/** Fabriquée à chaque visite : ses scripts portent le nonce de la politique de contenu. */
export const dynamic = 'force-dynamic';

/** L'arrivée des liens envoyés par mail. */
export default function Ouvrir() {
  return <SuivreLien />;
}
