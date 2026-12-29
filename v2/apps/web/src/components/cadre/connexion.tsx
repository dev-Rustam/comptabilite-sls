'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { ErreurApi, appelSession } from '@/lib/client/api';
import { suiteDeConnexion } from '@/lib/client/ouvrir';
import { PageMenthe } from './page-menthe';

const message = (e: unknown): string =>
  e instanceof ErreurApi ? e.message : 'Connexion impossible';

/** Page de connexion de la v1 : identifiant et mot de passe, puis le code si la double authentification est active. */
export function Connexion({
  inscription = false,
  titre = 'Ma compta',
  suite = () => window.location.assign(suiteDeConnexion()),
  pied,
}: {
  /** Proposer de créer un compte. */
  inscription?: boolean;
  titre?: string;
  /** Une fois connecté. Rechargement complet : la page est servie avec la nouvelle session. */
  suite?: () => void;
  pied?: ReactNode;
}) {
  const [etape, setEtape] = useState<'motDePasse' | 'code'>('motDePasse');
  const [identifiant, setIdentifiant] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [code, setCode] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const envoyer = async (nom: 'connexion' | 'code', corps: unknown): Promise<void> => {
    setEnvoi(true);
    setErreur('');
    try {
      const r = await appelSession<{ etape: 'ok' | 'code' }>(nom, corps);
      if (r.etape === 'code') {
        setEtape('code');
        setEnvoi(false);
        return;
      }
      suite();
    } catch (e) {
      setErreur(message(e));
      setEnvoi(false);
    }
  };

  if (etape === 'code') {
    return (
      <PageMenthe titre="Code de sécurité">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void envoyer('code', { code });
          }}
        >
          <p className="mb-3 text-sm text-[#444]">
            Ouvre ton application d&apos;authentification (Google Authenticator, Microsoft
            Authenticator…) et tape le code à 6 chiffres. Tu peux aussi utiliser un code de secours.
          </p>
          {erreur && (
            <p className="mb-3 text-[#c4261d]" role="alert">
              {erreur}
            </p>
          )}
          <Input
            aria-label="Code de sécurité"
            className="mb-4 text-center text-[22px] tracking-[4px]"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            required
            maxLength={14}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" className="w-full" disabled={envoi}>
            Valider
          </Button>
          <p className="mt-4 text-sm">
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => {
                setEtape('motDePasse');
                setCode('');
                setErreur('');
              }}
            >
              Recommencer
            </button>
          </p>
        </form>
      </PageMenthe>
    );
  }

  return (
    <PageMenthe titre={titre}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void envoyer('connexion', { identifiant, motDePasse });
        }}
      >
        {erreur && (
          <p className="mb-3 text-[#c4261d]" role="alert">
            {erreur}
          </p>
        )}
        <Champ
          libelle={
            <>
              E-mail ou identifiant <small>(vide pour l&apos;administrateur principal)</small>
            </>
          }
        >
          <Input
            name="identifiant"
            autoComplete="username"
            autoCapitalize="none"
            value={identifiant}
            onChange={(e) => setIdentifiant(e.target.value)}
          />
        </Champ>
        <Champ libelle="Mot de passe">
          <Input
            name="motDePasse"
            type="password"
            required
            autoComplete="current-password"
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
          />
        </Champ>
        <Button type="submit" className="w-full" disabled={envoi}>
          Se connecter
        </Button>
        {inscription && (
          <p className="mt-4 text-center">
            <Link href="/inscription">Créer un compte</Link>
          </p>
        )}
        {pied}
      </form>
    </PageMenthe>
  );
}
