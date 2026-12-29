import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Securiser } from '@/components/cadre/securiser';
import { Messages } from '@/components/ui/toast';
import { sonCompte } from '@/lib/serveur/session';

export const metadata: Metadata = { title: 'Ma compta · code à la connexion' };

/** La page qui installe le code obligatoire ; une fois installé, elle mène au logiciel. */
export default async function PageSecuriser() {
  const compte = await sonCompte();
  if (!compte) redirect('/connexion');
  if (!compte.moi.codeAFaire) redirect('/');
  return (
    <Messages>
      <Securiser />
    </Messages>
  );
}
