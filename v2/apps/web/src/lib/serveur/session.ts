import 'server-only';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { auth, signIn, signOut } from '@/auth';
import type { Moi } from '../types';
import { appelApi } from './api';

export class ApiIndisponible extends Error {
  constructor() {
    super('Le serveur de Ma compta ne répond pas.');
  }
}

/**
 * Le compte connecté, tel que l'API le voit maintenant.
 * `null` si le cookie manque ou si l'API ne reconnaît plus la session
 * (expirée, fermée, ou révoquée par un changement de mot de passe ou de rôle).
 */
export const compteConnecte = cache(async (): Promise<{ jeton: string; moi: Moi } | null> => {
  const session = await auth();
  if (!session?.jeton) return null;
  let reponse: Response;
  try {
    reponse = await appelApi('/moi', { jeton: session.jeton, entetes: await headers() });
  } catch {
    throw new ApiIndisponible();
  }
  if (reponse.status === 401) return null;
  if (!reponse.ok) throw new ApiIndisponible();
  return { jeton: session.jeton, moi: (await reponse.json()) as Moi };
});

/** Range dans le cookie chiffré la session que l'API vient d'ouvrir. */
export async function ouvrirSession(jeton: string): Promise<void> {
  await signIn('credentials', { jeton, redirect: false });
}

/** Efface le cookie de session. */
export async function fermerSession(): Promise<void> {
  await signOut({ redirect: false });
}

/**
 * Entre le mot de passe et le code de double authentification, l'API donne un
 * jeton d'attente (valable 5 minutes). Il reste dans un cookie que les scripts
 * de la page ne peuvent pas lire.
 */
const COOKIE_CODE = '__Host-compta.code';

export async function garderEtapeCode(jeton: string): Promise<void> {
  (await cookies()).set(COOKIE_CODE, jeton, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: 300,
  });
}

export async function lireEtapeCode(): Promise<string | null> {
  return (await cookies()).get(COOKIE_CODE)?.value ?? null;
}

export async function oublierEtapeCode(): Promise<void> {
  (await cookies()).set(COOKIE_CODE, '', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
}
