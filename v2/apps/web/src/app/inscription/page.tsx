import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Inscription } from '@/components/cadre/inscription';
import { reglagesConnexion } from '@/lib/serveur/reglages';

export const metadata: Metadata = { title: 'Ma compta · créer un compte' };

export default async function PageInscription() {
  // création de compte fermée (COMPTA_INSCRIPTION=0) : retour à la connexion
  if (!(await reglagesConnexion()).inscription) redirect('/connexion');
  return <Inscription />;
}
