'use client';

import { type DroitsAide, GESTES_AIDE, TEXTES_AIDE, lireDroitsAide } from '@compta/engine';
import { useState } from 'react';
import { BoutonBloquer, LigneCompte, ListeComptes } from '@/components/comptes';
import { FenetreInvitation } from '@/components/liens';
import { BarreTitre } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/input';
import { ChampCase } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { type EquipeSuper, nombre } from '@/lib/administration';
import { ErreurApi, appel } from '@/lib/client/api';
import { useDonnees } from '@/lib/client/donnees';

const EQUIPE = '/administration/equipe';
const INVITATIONS = EQUIPE + '/invitations';
/** Au départ, le minimum : le tableau de bord, et rien d'autre. */
const DEPART = lireDroitsAide({});

type Membre = EquipeSuper['membres'][number];

/** « Voir comme, Inviter un comptable » : les gestes confiés, en clair. */
const gestes = (droits: DroitsAide): string =>
  GESTES_AIDE.filter((g) => droits[g])
    .map((g) => TEXTES_AIDE[g].nom)
    .join(', ') || 'Regarde le tableau de bord';

/** Les gestes à confier, un par un. */
function ChoixGestes({
  droits,
  choisir,
}: {
  droits: DroitsAide;
  choisir: (d: DroitsAide) => void;
}) {
  return (
    <div className="border-border mb-5 border px-3.5 py-1.5" data-testid="gestes">
      {GESTES_AIDE.map((g) => (
        <ChampCase key={g} className="my-2 items-start gap-2.5">
          <Checkbox
            className="mt-0.5"
            checked={droits[g]}
            onChange={(e) => choisir({ ...droits, [g]: e.target.checked })}
          />
          <span>
            <b className="block">{TEXTES_AIDE[g].nom}</b>
            <span className="text-muted-foreground text-[13px]">{TEXTES_AIDE[g].aide}</span>
          </span>
        </ChampCase>
      ))}
    </div>
  );
}

function Inviter({
  equipe,
  change,
  fermer,
}: {
  equipe: EquipeSuper;
  change: () => void;
  fermer: () => void;
}) {
  const [droits, setDroits] = useState<DroitsAide>(DEPART);
  return (
    <FenetreInvitation
      titre="Inviter quelqu’un dans ton équipe"
      aide="La personne reçoit un lien et choisit son mot de passe. Elle voit le tableau de bord, les comptes et les sociétés, jamais le contenu d’un dossier, sauf si tu lui confies « Voir comme »."
      qui="Son nom"
      chemin={INVITATIONS}
      corps={{ droits }}
      invitations={equipe.invitations.map((i) => ({ ...i, ouvre: gestes(i.droits) }))}
      change={change}
      fermer={fermer}
    >
      <h3>Ce qu’elle pourra faire en plus</h3>
      <ChoixGestes droits={droits} choisir={setDroits} />
    </FenetreInvitation>
  );
}

function ChangerDroits({
  membre,
  fait,
  fermer,
}: {
  membre: Membre;
  fait: () => void;
  fermer: () => void;
}) {
  const dire = useMessage();
  const [droits, setDroits] = useState(membre.droits);
  const [envoi, setEnvoi] = useState(false);
  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      await appel(`${EQUIPE}/${membre.id}`, { methode: 'PUT', corps: { droits } });
      dire('Droits enregistrés');
      fait();
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
      setEnvoi(false);
    }
  };
  return (
    <Fenetre titre={`Les droits de ${membre.nom || membre.login}`} ouverte fermer={fermer}>
      <p className="aide mt-0">
        Un changement vaut tout de suite, même si la personne est connectée.
      </p>
      <ChoixGestes droits={droits} choisir={setDroits} />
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

/** « Mon équipe » du super administrateur : les personnes qui l'aident, et ce qu'il leur confie. */
export function EquipeSuperAdmin() {
  const { donnees: equipe, erreur, relire } = useDonnees<EquipeSuper>(EQUIPE);
  const [inviter, setInviter] = useState(false);
  const [choisi, setChoisi] = useState('');
  if (erreur)
    return (
      <p className="alerte" role="alert">
        {erreur}
      </p>
    );
  if (!equipe) return <p className="text-muted-foreground text-sm">Chargement…</p>;
  const membre = equipe.membres.find((m) => m.id === choisi);
  return (
    <>
      <BarreTitre
        titre="Mon équipe"
        sousTitre="Des personnes qui t’aident, avec les seuls droits que tu leur donnes. Elles ne voient ni ton compte, ni ceux de ton équipe."
      >
        <Button onClick={() => setInviter(true)}>Inviter quelqu’un</Button>
      </BarreTitre>
      {equipe.invitations.length > 0 && (
        <p className="note" data-testid="invitations-equipe">
          {nombre(equipe.invitations.length, 'invitation')} en attente :{' '}
          {equipe.invitations.map((i) => i.nom || 'sans nom').join(', ')}.
        </p>
      )}
      {equipe.membres.length ? (
        <ListeComptes nom="equipe">
          {equipe.membres.map((m) => (
            <LigneCompte
              key={m.id}
              compte={m}
              actions={
                <>
                  <Button size="sm" variant="outline" onClick={() => setChoisi(m.id)}>
                    Ses droits
                  </Button>
                  <BoutonBloquer
                    bloque={m.bloque}
                    chemin={`/administration/comptes/${m.id}/blocage`}
                    fait={relire}
                  />
                </>
              }
            >
              {gestes(m.droits)}
            </LigneCompte>
          ))}
        </ListeComptes>
      ) : (
        <Vide titre="Tu es seul pour l’instant">
          Invite une personne pour t’aider : répondre aux clients, inviter des comptables, ou
          surveiller les connexions.
        </Vide>
      )}
      {inviter && <Inviter equipe={equipe} change={relire} fermer={() => setInviter(false)} />}
      {membre && (
        <ChangerDroits
          membre={membre}
          fermer={() => setChoisi('')}
          fait={() => {
            setChoisi('');
            relire();
          }}
        />
      )}
    </>
  );
}
