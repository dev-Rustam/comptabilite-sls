import type { NextAuthConfig } from 'next-auth';

/** Durée d'une session : 30 jours, comme l'API (et comme la v1). */
export const DUREE_SESSION = 30 * 86_400;

/**
 * Nom du cookie de session. Le préfixe `__Host-` oblige le navigateur à ne
 * l'accepter que s'il est `Secure`, sans domaine et pour tout le site : un
 * sous-domaine ne peut pas l'écraser.
 */
export const COOKIE_SESSION = '__Host-compta.session';

/** `HttpOnly` (illisible par les scripts), `Secure` (HTTPS seulement), `SameSite=Strict` (jamais envoyé depuis un autre site). */
export const COOKIE_PROTEGE = {
  httpOnly: true,
  sameSite: 'strict',
  secure: true,
  path: '/',
} as const;

declare module 'next-auth' {
  interface Session {
    /** Jeton de la session ouverte par l'API. Il ne quitte jamais le serveur du site. */
    jeton?: string;
  }
  interface User {
    jeton?: string;
  }
}

/**
 * Réglages d'Auth.js communs au site et à son garde d'entrée (`middleware.ts`).
 *
 * Auth.js garde la session dans un cookie chiffré : `HttpOnly` (illisible par
 * les scripts de la page), `Secure`, `SameSite=Strict`. Ce cookie ne contient
 * que le jeton de la session ouverte par l'API ; c'est l'API qui décide, à
 * chaque requête, si cette session est encore valable.
 */
export const configurationAuth = {
  trustHost: true,
  session: { strategy: 'jwt', maxAge: DUREE_SESSION },
  pages: { signIn: '/connexion' },
  // tous les cookies d'Auth.js ont les mêmes protections que celui de la session
  cookies: {
    sessionToken: { name: COOKIE_SESSION, options: COOKIE_PROTEGE },
    callbackUrl: { name: '__Host-compta.retour', options: COOKIE_PROTEGE },
    csrfToken: { name: '__Host-compta.csrf', options: COOKIE_PROTEGE },
  },
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user?.jeton) token.jeton = user.jeton;
      return token;
    },
    session({ session, token }) {
      session.jeton = typeof token.jeton === 'string' ? token.jeton : undefined;
      return session;
    },
  },
} satisfies NextAuthConfig;
