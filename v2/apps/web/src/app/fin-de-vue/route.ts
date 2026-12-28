import { redirect } from 'next/navigation';
import { oublierVue } from '@/lib/serveur/session';

export const dynamic = 'force-dynamic';

/** Un écran regardé avec « Voir comme » s'est refermé tout seul : retour à son propre compte. */
export async function GET(): Promise<never> {
  await oublierVue();
  redirect('/admin');
}
