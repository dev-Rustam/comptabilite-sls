'use client';

import { type Droits, lireDroits } from '@compta/engine';
import { useState } from 'react';
import {
  ChoixDroits,
  FenetreAutorisations,
  type Regle,
  nomAutorisations,
  pourSousCompte,
} from '@/components/autorisations';
import { BoutonBloquer, LigneCompte, ListeComptes } from '@/components/comptes';
import { FenetreInvitation } from '@/components/liens';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { SousComptes } from '@/lib/cabinet';
import { cheminSociete } from '@/lib/client/api';
import { useDonnees } from '@/lib/client/donnees';
import { useDossier } from '@/lib/client/dossier';

/** Invite quelqu'un de l'entreprise : ce qu'il ouvrira est choisi avant d'envoyer le lien. */
function Inviter({
  chemin,
  regle,
  invitations,
  change,
  fermer,
}: {
  chemin: string;
  regle: Regle;
  invitations: SousComptes['invitations'];
  change: () => void;
  fermer: () => void;
}) {
  // le minimum au départ : l'assistante fait les factures et dépose les tickets
  const [droits, setDroits] = useState<Droits>(regle.profils.assistante?.droits ?? lireDroits({}));
  return (
    <FenetreInvitation
      titre="Donner un accès à ton équipe"
      aide="La personne reçoit un lien et choisit son mot de passe. Elle n’ouvre jamais plus que toi."
      qui="Son nom"
      chemin={`${chemin}/invitations`}
      corps={{ droits }}
      invitations={invitations.map((i) => ({ ...i, ouvre: nomAutorisations(i.droits, regle) }))}
      change={change}
      fermer={fermer}
    >
      <h3>Ce que cette personne pourra ouvrir</h3>
      <ChoixDroits regle={regle} choix={droits} choisir={(d) => d && setDroits(d)} />
    </FenetreInvitation>
  );
}

function Equipe({ chemin }: { chemin: string }) {
  const { donnees, erreur, relire } = useDonnees<SousComptes>(chemin);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const fermer = (): void => setOuverte(null);
  if (erreur) return <p role="alert">{erreur}</p>;
  if (!donnees) return <p className="text-muted-foreground text-sm">Chargement…</p>;
  const { comptes, invitations, plafond } = donnees;
  const regle = pourSousCompte(plafond);
  const choisi = comptes.find((c) => c.id === ouverte);
  return (
    <>
      {comptes.length > 0 && (
        <ListeComptes nom="sous-comptes">
          {comptes.map((c) => (
            <LigneCompte
              key={c.id}
              compte={c}
              actions={
                <>
                  <Button size="sm" variant="outline" onClick={() => setOuverte(c.id)}>
                    Autorisations
                  </Button>
                  <BoutonBloquer bloque={c.bloque} chemin={`${chemin}/${c.id}`} fait={relire} />
                </>
              }
            >
              Autorisations : <b>{nomAutorisations(c.droits, regle)}</b>
            </LigneCompte>
          ))}
        </ListeComptes>
      )}
      {invitations.length > 0 && (
        <p className="note" data-testid="invitations-sous-comptes">
          En attente : {invitations.map((i) => i.nom || 'sans nom').join(', ')}.
        </p>
      )}
      <Button onClick={() => setOuverte(INVITER)}>Inviter quelqu’un</Button>
      {ouverte === INVITER && (
        <Inviter
          chemin={chemin}
          regle={regle}
          invitations={invitations}
          change={relire}
          fermer={fermer}
        />
      )}
      {choisi && (
        <FenetreAutorisations
          nom={choisi.nom || choisi.login}
          droits={choisi.droits}
          chemin={`${chemin}/${choisi.id}`}
          regle={regle}
          fermer={fermer}
          fait={() => {
            relire();
            fermer();
          }}
        />
      )}
    </>
  );
}
/** La fenêtre d'invitation, à la place de l'identifiant d'un compte. */
const INVITER = 'inviter';

/**
 * « Ton équipe » : les comptes que le client ouvre aux gens de son entreprise. Seul le compte
 * principal de la société la voit (l'API le vérifie).
 */
export function MonEquipeClient() {
  const { moi, societeId } = useDossier();
  const principal =
    moi.role === 'client' &&
    !moi.lecture &&
    !moi.societes.find((s) => s.id === societeId)?.donnePar;
  if (!principal) return null;
  return (
    <Card className="max-w-[760px]" data-testid="equipe-client">
      <h3 className="mb-1">Ton équipe</h3>
      <p className="aide">
        Ouvre le logiciel à un associé, une assistante ou un vendeur, avec son propre compte. Tu
        choisis ce que chacun voit, et ton comptable voit la liste. Un salarié en déplacement n’a
        pas besoin de compte : envoie-lui un lien de 24 h depuis Justificatifs.
      </p>
      <Equipe chemin={cheminSociete(societeId, '/sous-comptes')} />
    </Card>
  );
}
