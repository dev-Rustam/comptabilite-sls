import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { auth, signIn, signOut } from '@/auth';
import type { Moi } from '../types';
import { appelApi } from './api';

export class ApiIndisponible extends Error {
  constructor() {
    super('Le serveur de Ma compta ne répond pas.');
  }
}

export interface CompteOuvert {
  jeton: string;
  moi: Moi;
}

async function lireCompte(jeton: string): Promise<CompteOuvert | null> {
  let reponse: Response;
  try {
    reponse = await appelApi('/moi', { jeton, entetes: await headers() });
  } catch {
    throw new ApiIndisponible();
  }
  if (reponse.status === 401) return null;
  if (!reponse.ok) throw new ApiIndisponible();
  return { jeton, moi: (await reponse.json()) as Moi };
}

/**
 * Le compte de la personne connectée, tel que l'API le voit maintenant, même pendant « Voir comme ».
 * `null` si le cookie manque ou si l'API ne reconnaît plus la session
 * (expirée, fermée, ou révoquée par un changement de mot de passe ou de rôle).
 */
export const sonCompte = cache(async (): Promise<CompteOuvert | null> => {
  const session = await auth();
  return session?.jeton ? lireCompte(session.jeton) : null;
});

/** Le compte dont l'écran s'affiche : le sien ou, pendant « Voir comme », celui qu'on regarde. */
export const compteConnecte = cache(async (): Promise<CompteOuvert | null> => {
  const session = await auth();
  if (!session?.jeton) return null;
  const vue = await lireVue();
  if (!vue) return sonCompte();
  // l'écran s'est refermé (une heure, compte bloqué) : retour à son propre compte, jamais en silence
  return (await lireCompte(vue.jeton)) ?? redirect(FIN_DE_VUE);
});

/**
 * Le compte d'une page qui demande une connexion. Sans session, retour à la page de connexion ; sans
 * le code quand il est obligatoire, la page qui l'installe.
 */
export async function exigerCompte(lire: () => Promise<CompteOuvert | null>): Promise<Moi> {
  const compte = await lire();
  if (!compte) redirect('/connexion');
  if (compte.moi.codeAFaire) redirect('/securiser');
  return compte.moi;
}

/** Range dans le cookie chiffré la session que l'API vient d'ouvrir. */
export async function ouvrirSession(jeton: string): Promise<void> {
  await oublierVue();
  await signIn('credentials', { jeton, redirect: false });
}

/** Efface le cookie de session. */
export async function fermerSession(): Promise<void> {
  await oublierVue();
  await signOut({ redirect: false });
}

// ── « Voir comme » ──

/** Page qui range l'écran refermé et ramène à l'espace du super administrateur. */
export const FIN_DE_VUE = '/fin-de-vue';

/**
 * Le compte regardé et le jeton de sa vue, dans un cookie que les scripts ne peuvent pas lire. La
 * session de la personne qui regarde reste dans le sien.
 */
const COOKIE_VUE = '__Host-compta.vue';
const PROTEGE = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const;

export interface Vue {
  /** Identifiant du compte regardé. */
  compte: string;
  jeton: string;
}

export async function garderVue({ compte, jeton }: Vue): Promise<void> {
  (await cookies()).set(COOKIE_VUE, `${compte}:${jeton}`, PROTEGE);
}

export async function lireVue(): Promise<Vue | null> {
  const [compte = '', jeton = ''] = ((await cookies()).get(COOKIE_VUE)?.value ?? '').split(':');
  return compte && jeton ? { compte, jeton } : null;
}

export async function oublierVue(): Promise<void> {
  const pot = await cookies();
  if (pot.has(COOKIE_VUE)) pot.set(COOKIE_VUE, '', { ...PROTEGE, maxAge: 0 });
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
