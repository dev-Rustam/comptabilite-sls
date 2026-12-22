import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { configurationAuth } from './auth.config';
import { appelApi } from './lib/serveur/api';

/**
 * Auth.js pour le site.
 *
 * La connexion elle-même (mot de passe, code de double authentification,
 * limites d'essais) est faite par l'API. Une fois la session ouverte par
 * l'API, le site la confie à Auth.js, qui la range dans son cookie chiffré.
 * Le « fournisseur » ci-dessous ne reçoit donc pas un mot de passe mais le
 * jeton de cette session, et il le fait vérifier par l'API avant de l'accepter.
 */
export const { auth, signIn, signOut } = NextAuth({
  ...configurationAuth,
  providers: [
    Credentials({
      credentials: { jeton: {} },
      async authorize(donnees, requete) {
        const jeton = typeof donnees.jeton === 'string' ? donnees.jeton : '';
        if (!/^[A-Za-z0-9_-]{20,200}$/.test(jeton)) return null;
        const reponse = await appelApi('/moi', { jeton, entetes: requete.headers });
        if (!reponse.ok) return null;
        const moi = (await reponse.json()) as { login?: unknown };
        if (typeof moi.login !== 'string') return null;
        return { id: moi.login, jeton };
      },
    }),
  ],
});
