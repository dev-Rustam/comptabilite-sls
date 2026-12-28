'use client';

import { type Droits, PROFILS_CABINET, normTxt } from '@compta/engine';
import { useState } from 'react';
import {
  ChoixDroits,
  FenetreAutorisations,
  POUR_CABINET,
  nomAutorisations,
} from '@/components/autorisations';
import { BoutonBloquer, LigneCompte, ListeComptes } from '@/components/comptes';
import { FenetreInvitation } from '@/components/liens';
import { BarreTitre } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input } from '@/components/ui/input';
import { ChampCase } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { nombre } from '@/lib/administration';
import type { Cabinet, ClientCabinet, Equipe } from '@/lib/cabinet';
import { ErreurApi, appel } from '@/lib/client/api';
import { useDonnees } from '@/lib/client/donnees';
import type { Moi } from '@/lib/types';

type Membre = Equipe['membres'][number];
type Ouverte =
  { quoi: 'inviter' } | { quoi: 'droits'; id: string } | { quoi: 'clients'; id: string } | null;

/** À partir de ce nombre de clients, on peut chercher dans la liste. */
const FILTRE_DES = 8;

const cheminMembre = (id: string): string => `/cabinet/equipe/${id}`;

/** Invite un collaborateur : ce qu'il pourra faire est choisi avant d'envoyer le lien. */
function Inviter({
  equipe,
  change,
  fermer,
}: {
  equipe: Equipe;
  change: () => void;
  fermer: () => void;
}) {
  const [droits, setDroits] = useState<Droits>(PROFILS_CABINET.saisie.droits);
  return (
    <FenetreInvitation
      titre="Inviter un collaborateur"
      aide="La personne reçoit un lien et choisit son mot de passe : tu ne le connaîtras jamais. Au départ, elle ne voit aucun client : tu les lui confies ensuite."
      qui="Son nom"
      chemin="/cabinet/equipe/invitations"
      arret="/cabinet/invitations"
      corps={{ droits }}
      invitations={equipe.invitations.map((i) => ({
        ...i,
        ouvre: nomAutorisations(i.droits, POUR_CABINET),
      }))}
      change={change}
      fermer={fermer}
    >
      <h3>Ce qu’il pourra faire</h3>
      <ChoixDroits
        regle={POUR_CABINET}
        choix={droits}
        choisir={(d) => setDroits(d ?? PROFILS_CABINET.saisie.droits)}
      />
    </FenetreInvitation>
  );
}

/** Les clients confiés à un collaborateur, un par un. */
function ConfierClients({
  membre,
  clients,
  fait,
  fermer,
}: {
  membre: Membre;
  clients: readonly ClientCabinet[];
  fait: () => void;
  fermer: () => void;
}) {
  const dire = useMessage();
  const [choisis, setChoisis] = useState<ReadonlySet<string>>(() => new Set(membre.clients));
  const [filtre, setFiltre] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      await appel(cheminMembre(membre.id), {
        methode: 'PUT',
        corps: { clients: clients.flatMap((c) => (choisis.has(c.id) ? [c.id] : [])) },
      });
      dire('Clients enregistrés');
      fait();
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
      setEnvoi(false);
    }
  };
  return (
    <Fenetre titre={`Les clients de ${membre.nom || membre.login}`} ouverte fermer={fermer}>
      <p className="aide mt-0">
        Coche les dossiers que cette personne peut ouvrir. Elle ne voit pas les autres.
      </p>
      {clients.length > FILTRE_DES && (
        <Input
          type="search"
          aria-label="Chercher un client à cocher"
          placeholder="Chercher (nom, SIRET)"
          value={filtre}
          onChange={(e) => setFiltre(e.target.value)}
        />
      )}
      <div
        className="border-border mb-5 max-h-[320px] overflow-y-auto border px-3.5 py-2"
        data-testid="clients-a-confier"
      >
        {clients.length
          ? clients
              .filter((c) => normTxt(`${c.nom} ${c.siret}`).includes(normTxt(filtre)))
              .map((c) => (
                <ChampCase key={c.id} className="my-1.5">
                  <Checkbox
                    checked={choisis.has(c.id)}
                    onChange={(e) =>
                      setChoisis((avant) => {
                        const S = new Set(avant);
                        if (e.target.checked) S.add(c.id);
                        else S.delete(c.id);
                        return S;
                      })
                    }
                  />
                  {c.nom}
                </ChampCase>
              ))
          : 'Tu n’as pas encore de client.'}
      </div>
      <BoutonsFenetre>
        <Button disabled={envoi} onClick={() => void enregistrer()}>
          Enregistrer
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}

/** « Mon équipe » : les collaborateurs du comptable, leurs clients et ce qu'ils peuvent faire. */
export function MonEquipe({ moi }: { moi: Moi }) {
  const equipe = useDonnees<Equipe>('/cabinet/equipe');
  const cabinet = useDonnees<Cabinet>('/cabinet');
  const [ouverte, setOuverte] = useState<Ouverte>(null);
  const fermer = (): void => setOuverte(null);
  const erreur = equipe.erreur || cabinet.erreur;
  if (erreur)
    return (
      <p className="alerte" role="alert">
        {erreur}
      </p>
    );
  if (!equipe.donnees || !cabinet.donnees)
    return <p className="text-muted-foreground text-sm">Chargement…</p>;

  const { membres, invitations } = equipe.donnees;
  const { clients } = cabinet.donnees;
  const ecrit = !moi.lecture;
  const membre = ouverte && 'id' in ouverte ? membres.find((m) => m.id === ouverte.id) : undefined;
  const fait = (): void => {
    equipe.relire();
    fermer();
  };
  const siens = (m: Membre): string => {
    const noms = clients.filter((c) => m.clients.includes(c.id)).map((c) => c.nom);
    if (!noms.length) return 'aucun client pour l’instant';
    return noms.length > 3 ? nombre(noms.length, 'client') : noms.join(', ');
  };

  return (
    <>
      <BarreTitre
        titre="Mon équipe"
        sousTitre="Chaque collaborateur a son compte. Il voit seulement les clients que tu lui confies."
      >
        {ecrit && (
          <Button onClick={() => setOuverte({ quoi: 'inviter' })}>Inviter un collaborateur</Button>
        )}
      </BarreTitre>
      {invitations.length > 0 && (
        <p className="note" data-testid="invitations-equipe">
          {nombre(invitations.length, 'invitation')} en attente :{' '}
          {invitations.map((i) => i.nom || 'sans nom').join(', ')}.
        </p>
      )}
      {membres.length ? (
        <ListeComptes nom="equipe">
          {membres.map((m) => (
            <LigneCompte
              key={m.id}
              compte={m}
              actions={
                ecrit && (
                  <>
                    <Button size="sm" onClick={() => setOuverte({ quoi: 'clients', id: m.id })}>
                      Ses clients
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setOuverte({ quoi: 'droits', id: m.id })}
                    >
                      Autorisations
                    </Button>
                    <BoutonBloquer
                      bloque={m.bloque}
                      chemin={cheminMembre(m.id)}
                      fait={equipe.relire}
                    />
                  </>
                )
              }
            >
              <b>{nomAutorisations(m.droits, POUR_CABINET)}</b> · {siens(m)}
            </LigneCompte>
          ))}
        </ListeComptes>
      ) : (
        <Vide titre="Pas encore de collaborateur">
          Invite les personnes de ton cabinet : saisie, paie ou révision. Tu choisis ce que chacune
          peut faire, et chez quels clients.
        </Vide>
      )}
      {ouverte?.quoi === 'inviter' && (
        <Inviter equipe={equipe.donnees} change={equipe.relire} fermer={fermer} />
      )}
      {ouverte?.quoi === 'droits' && membre && (
        <FenetreAutorisations
          nom={membre.nom || membre.login}
          droits={membre.droits}
          chemin={cheminMembre(membre.id)}
          regle={POUR_CABINET}
          fermer={fermer}
          fait={fait}
        />
      )}
      {ouverte?.quoi === 'clients' && membre && (
        <ConfierClients membre={membre} clients={clients} fait={fait} fermer={fermer} />
      )}
    </>
  );
}
