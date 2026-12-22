import 'server-only';
import { headers } from 'next/headers';
import { appelApi } from './api';

export interface ReglagesConnexion {
  /** La création de compte publique est-elle ouverte (`COMPTA_INSCRIPTION`) ? */
  inscription: boolean;
  /** La double authentification est-elle proposée (`COMPTA_2FA`) ? */
  doubleAuth: boolean;
}

/** Ce que la page de connexion doit proposer. Si l'API ne répond pas : rien de facultatif. */
export async function reglagesConnexion(): Promise<ReglagesConnexion> {
  try {
    const reponse = await appelApi('/auth/reglages', { entetes: await headers() });
    if (reponse.ok) return (await reponse.json()) as ReglagesConnexion;
  } catch {
    // l'API ne répond pas : la page de connexion s'affiche quand même
  }
  return { inscription: false, doubleAuth: false };
}
