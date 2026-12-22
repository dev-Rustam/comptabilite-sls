import type { Metadata } from 'next';
import { Connexion } from '@/components/cadre/connexion';
import { reglagesConnexion } from '@/lib/serveur/reglages';

export const metadata: Metadata = { title: 'Ma compta · connexion' };

export default async function PageConnexion() {
  const { inscription } = await reglagesConnexion();
  return <Connexion inscription={inscription} />;
}
