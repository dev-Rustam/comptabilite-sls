'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import type { AccueilInvitation } from '@/lib/cabinet';
import {
  ErreurApi,
  accepterInvitation,
  appelSession,
  compteInvite,
  lireInvitation,
} from '@/lib/client/api';
import type { Moi } from '@/lib/types';
import { Connexion } from './connexion';
import { Inscription } from './inscription';
import { PageMenthe } from './page-menthe';

const jetonDuLien = (): string => window.location.hash.slice(1);
/** Le lien reste dans l'adresse, après le « # » : la page rechargée le retrouve. */
const recharger = (): void => window.location.reload();

const LIEN = 'text-left underline underline-offset-2';

/** Ce que le comptable verra : dit avant que la personne ne relie sa société. */
const verra = (comptable: string): string =>
  `${comptable} verra tout le dossier de ta société : factures, banque, justificatifs et salaires.`;

/** La personne est déjà connectée : elle se sert de l'invitation avec son compte. */
function AvecMonCompte({ moi, i }: { moi: Moi; i: AccueilInvitation }) {
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const libres = moi.societes.filter((s) => !s.comptable);
  const [choisie, setChoisie] = useState(libres[0]?.id ?? '');
  const possible = i.role === 'client' && moi.role === 'client';

  const accepter = async (): Promise<void> => {
    setEnvoi(true);
    setErreur('');
    try {
      const { societe } = await accepterInvitation(jetonDuLien(), i.societe ? '' : choisie);
      window.location.assign(`/s/${societe}`);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'Invitation impossible');
      setEnvoi(false);
    }
  };
  const changer = (): void => {
    appelSession('deconnexion').then(recharger, () => setErreur('Déconnexion impossible'));
  };

  return (
    <PageMenthe titre="Invitation" large>
      <p className="-mt-2 mb-3 text-sm text-[#444]">Tu es connecté avec {moi.nom || moi.login}.</p>
      {erreur && (
        <p className="mb-3 text-[#c4261d]" role="alert">
          {erreur}
        </p>
      )}
      {!possible ? (
        <p className="mb-4">
          {i.role !== 'client'
            ? `Cette invitation sert à créer un compte ${COMPTES_NEUFS[i.role] ?? ''}. Déconnecte-toi, puis crée-le avec une autre adresse e-mail.`
            : 'Cette invitation est pour un client. Déconnecte-toi, puis crée un compte client ou connecte-toi avec le bon compte.'}
        </p>
      ) : i.societe ? (
        <>
          <p className="mb-4">
            {i.comptable} t’ouvre le dossier <b>{i.societe}</b>. Il s’ajoutera à tes sociétés.
          </p>
          <Button className="mb-4 w-full" disabled={envoi} onClick={() => void accepter()}>
            Ouvrir ce dossier avec mon compte
          </Button>
        </>
      ) : libres.length ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void accepter();
          }}
        >
          <p className="mb-3">
            {i.comptable} veut devenir ton comptable. {verra(i.comptable)}
          </p>
          <Champ libelle="La société à lui confier">
            <Select value={choisie} onChange={(e) => setChoisie(e.target.value)}>
              {libres.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nom}
                </option>
              ))}
            </Select>
          </Champ>
          <Button type="submit" className="mb-4 w-full" disabled={envoi}>
            Confier cette société à {i.comptable}
          </Button>
        </form>
      ) : (
        <p className="mb-4">
          {moi.societes.length
            ? 'Tes sociétés ont déjà un comptable. Pour en changer, demande à l’administrateur du logiciel.'
            : 'Ton compte n’ouvre aucune société pour l’instant.'}
        </p>
      )}
      <button type="button" className={LIEN + ' text-sm'} onClick={changer}>
        Se servir d’un autre compte
      </button>
    </PageMenthe>
  );
}

/** Les invitations qui créent toujours un compte neuf. */
const COMPTES_NEUFS: Partial<Record<AccueilInvitation['role'], string>> = {
  comptable: 'comptable',
  collaborateur: 'de collaborateur',
  aide: 'dans l’équipe du logiciel',
};

/** La page d'un lien d'invitation. */
export function PageInvitation({ moi }: { moi: Moi | null }) {
  const [i, setI] = useState<AccueilInvitation | null>(null);
  const [erreur, setErreur] = useState('');
  const [dejaInscrit, setDejaInscrit] = useState(false);

  useEffect(() => {
    lireInvitation<AccueilInvitation>(jetonDuLien()).then(setI, (e: unknown) =>
      setErreur(e instanceof ErreurApi ? e.message : 'Lecture impossible'),
    );
  }, []);

  if (erreur)
    return (
      <PageMenthe titre="Invitation">
        <p role="alert" className="mb-4">
          {erreur}
        </p>
        <Button className="w-full" onClick={() => window.location.assign('/')}>
          Aller à Ma compta
        </Button>
      </PageMenthe>
    );
  if (!i)
    return (
      <PageMenthe titre="Invitation">
        <p className="text-sm text-[#444]">Chargement…</p>
      </PageMenthe>
    );
  if (moi) return <AvecMonCompte moi={moi} i={i} />;

  if (dejaInscrit)
    return (
      <Connexion
        titre="Connecte-toi"
        suite={recharger}
        pied={
          <p className="mt-4 text-sm">
            <button type="button" className={LIEN} onClick={() => setDejaInscrit(false)}>
              Créer un compte
            </button>
          </p>
        }
      />
    );

  return (
    <Inscription
      titre={i.role === 'comptable' ? 'Ton compte comptable' : 'Ton compte'}
      nom={i.nom}
      avecSociete={i.role === 'client' && !i.societe}
      aide={
        <>
          {i.role === 'comptable'
            ? 'Crée ton compte pour ouvrir les dossiers de tes clients et les inviter. '
            : i.role === 'aide'
              ? 'Tu es invité dans l’équipe qui gère Ma compta. '
              : i.role === 'collaborateur'
                ? `${i.comptable} t’invite dans son équipe. Les clients qu’on te confie apparaîtront dans ta liste. `
                : i.societe
                  ? `${i.comptable} t’invite à ouvrir le dossier «\u00a0${i.societe}\u00a0». `
                  : `${i.comptable} t’invite sur Ma compta. Ton compte et ta société sont créés tout de suite. ${verra(i.comptable)} `}
          Ton mot de passe n’est connu que de toi.
        </>
      }
      creer={(saisie) => compteInvite(jetonDuLien(), saisie)}
      pied={
        i.role === 'client' && (
          <button type="button" className={LIEN} onClick={() => setDejaInscrit(true)}>
            J’ai déjà un compte
          </button>
        )
      }
    />
  );
}
