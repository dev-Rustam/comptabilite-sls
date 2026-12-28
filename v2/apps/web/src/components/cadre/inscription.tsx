'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { ErreurApi, appelSession } from '@/lib/client/api';
import { PageMenthe } from './page-menthe';

const VIDE = { nom: '', email: '', motDePasse: '', motDePasse2: '', societe: '', siret: '' };

/** Le compte et sa société, puis la page de la société. */
const creerCompte = (saisie: typeof VIDE): Promise<{ societe?: string }> =>
  appelSession('inscription', saisie);

/** Création de compte de la v1 : le compte et sa société sont créés tout de suite. */
export function Inscription({
  titre = 'Créer un compte',
  aide = 'Ton compte et ta société sont créés tout de suite. Ta comptabilité n’est visible que par toi et par les super administrateurs.',
  nom = '',
  avecSociete = true,
  creer = creerCompte,
  pied = <Link href="/connexion">J&apos;ai déjà un compte</Link>,
}: {
  titre?: string;
  aide?: ReactNode;
  /** Nom déjà connu (invitation). */
  nom?: string;
  /** Faux quand la société existe déjà, ou qu'il n'y en a pas à créer. */
  avecSociete?: boolean;
  creer?: (saisie: typeof VIDE) => Promise<{ societe?: string }>;
  pied?: ReactNode;
}) {
  const [saisie, setSaisie] = useState({ ...VIDE, nom });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const champ = (cle: keyof typeof VIDE) => ({
    value: saisie[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setSaisie((s) => ({ ...s, [cle]: e.target.value })),
  });

  const envoyer = async (): Promise<void> => {
    setEnvoi(true);
    setErreur('');
    try {
      const r = await creer(saisie);
      window.location.assign(r.societe ? `/s/${r.societe}` : '/');
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Création impossible');
      setEnvoi(false);
    }
  };

  return (
    <PageMenthe titre={titre} large>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void envoyer();
        }}
      >
        <div className="-mt-2 mb-3 text-sm text-[#444]">{aide}</div>
        {erreur && (
          <p className="mb-3 text-[#c4261d]" role="alert">
            {erreur}
          </p>
        )}
        <Champ libelle="Ton nom">
          <Input required maxLength={120} autoComplete="name" {...champ('nom')} />
        </Champ>
        <Champ libelle="E-mail (ce sera ton identifiant)">
          <Input
            type="email"
            required
            maxLength={120}
            autoComplete="email"
            autoCapitalize="none"
            {...champ('email')}
          />
        </Champ>
        <Champ
          libelle={
            <>
              Mot de passe <small>(10 caractères au moins)</small>
            </>
          }
        >
          <Input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            {...champ('motDePasse')}
          />
        </Champ>
        <Champ libelle="Confirme le mot de passe">
          <Input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            {...champ('motDePasse2')}
          />
        </Champ>
        {avecSociete && (
          <>
            <Champ libelle="Nom de ta société">
              <Input required maxLength={120} {...champ('societe')} />
            </Champ>
            <Champ
              libelle={
                <>
                  SIRET <small>(facultatif)</small>
                </>
              }
            >
              <Input inputMode="numeric" maxLength={17} {...champ('siret')} />
            </Champ>
          </>
        )}
        <Button type="submit" className="w-full" disabled={envoi}>
          Créer mon compte
        </Button>
        {pied && <p className="mt-4 text-sm">{pied}</p>}
      </form>
    </PageMenthe>
  );
}
