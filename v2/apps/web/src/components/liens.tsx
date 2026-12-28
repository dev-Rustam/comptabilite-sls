'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { BoutonSupprimer } from '@/components/outils';
import { QrCode } from '@/components/qr-code';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useMessage } from '@/components/ui/toast';
import type { Invitation } from '@/lib/cabinet';
import { ErreurApi, appel } from '@/lib/client/api';

/** « 4 janvier à 15:30 ». */
export const quand = (iso: string): string =>
  new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** Un lien qu'on vient de créer. Il n'est montré qu'ici : le serveur n'en garde que l'empreinte. */
export function LienPret({
  adresse,
  partage,
  children,
}: {
  adresse: string;
  /** Titre proposé quand on partage le lien depuis un téléphone. */
  partage: string;
  children: ReactNode;
}) {
  const dire = useMessage();
  const partageable = typeof navigator !== 'undefined' && 'share' in navigator;
  return (
    <div className="border-border mb-5 border p-4" data-testid="lien-neuf">
      <p className="mt-0 mb-3">{children}</p>
      <div className="flex flex-wrap items-start gap-4">
        <QrCode texte={adresse} taille={148} libelle="Code à scanner pour ouvrir le lien" />
        <div className="min-w-[220px] flex-1">
          <Input
            readOnly
            aria-label="Adresse du lien"
            value={adresse}
            onFocus={(e) => e.target.select()}
          />
          <div className="mt-2.5 flex flex-wrap gap-2.5">
            <Button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(adresse).then(
                  () => dire('Lien copié'),
                  () => dire('Copie impossible : sélectionne l’adresse et copie-la'),
                );
              }}
            >
              Copier le lien
            </Button>
            {partageable && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  navigator.share({ title: partage, url: adresse }).catch(() => undefined);
                }}
              >
                Partager
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Les liens encore ouverts, chacun avec un bouton pour l'arrêter. */
export function LiensOuverts({
  liens,
  arreter,
}: {
  liens: readonly { id: string; nom: string; detail: string }[];
  arreter: (id: string) => Promise<void>;
}) {
  return (
    <ul className="border-border mt-0 mb-4 list-none border p-0" data-testid="liens-ouverts">
      {liens.map((l) => (
        <li
          key={l.id}
          className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3.5 py-2.5 last:border-b-0"
        >
          <span className="min-w-[180px] flex-1">
            <b className="break-words">{l.nom}</b>
            <span className="text-muted-foreground block text-[13px]">{l.detail}</span>
          </span>
          <BoutonSupprimer
            petit
            texte="Arrêter"
            confirmer="Confirmer"
            supprimer={() => arreter(l.id)}
          />
        </li>
      ))}
    </ul>
  );
}

/** Le jeton est après le « # » : le navigateur ne l'envoie jamais dans l'adresse. */
export const adresseInvitation = (jeton: string): string =>
  `${window.location.origin}/invitation#${jeton}`;

/**
 * Crée un lien d'invitation. La personne invitée choisit elle-même son mot de passe : il n'est
 * montré à personne.
 */
export function FenetreInvitation({
  titre,
  aide,
  qui,
  chemin,
  arret = chemin,
  corps = {},
  nomPropose = '',
  invitations,
  change,
  fermer,
  children,
}: {
  titre: string;
  aide: ReactNode;
  /** Le libellé du champ « à qui ». */
  qui: string;
  /** Route de l'API qui crée l'invitation. */
  chemin: string;
  /** Route qui l'arrête, avec `/<id>` derrière ; la même, sauf mention contraire. */
  arret?: string;
  corps?: Record<string, unknown>;
  nomPropose?: string;
  /** Les invitations pas encore utilisées, avec ce qu'elles ouvriront s'il y a lieu. */
  invitations: readonly (Invitation & { ouvre?: string })[];
  /** Appelé après une création ou un arrêt, pour relire la liste. */
  change: () => void;
  fermer: () => void;
  /** Ce qu'on règle avant de créer le lien : les autorisations du futur compte. */
  children?: ReactNode;
}) {
  const dire = useMessage();
  const [nom, setNom] = useState(nomPropose);
  const [envoi, setEnvoi] = useState(false);
  const [neuve, setNeuve] = useState<(Invitation & { jeton: string }) | null>(null);

  const creer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      setNeuve(await appel(chemin, { corps: { ...corps, nom: nom.trim() } }));
      change();
    } catch (e) {
      dire(e instanceof ErreurApi ? e.message : 'Création impossible');
    } finally {
      setEnvoi(false);
    }
  };
  const arreter = async (id: string): Promise<void> => {
    try {
      await appel(`${arret}/${id}`, { methode: 'DELETE' });
      if (neuve?.id === id) setNeuve(null);
      dire('Invitation arrêtée');
      change();
    } catch (e) {
      dire(e instanceof ErreurApi ? e.message : 'Arrêt impossible');
    }
  };

  return (
    <Fenetre titre={titre} ouverte fermer={fermer}>
      <p className="aide mt-0">{aide}</p>
      {neuve && (
        <LienPret
          key={neuve.id}
          adresse={adresseInvitation(neuve.jeton)}
          partage="Invitation à Ma compta"
        >
          <b>Invitation prête{neuve.nom && ` pour ${neuve.nom}`}.</b> Envoie ce lien : il sert une
          seule fois, jusqu’au {quand(neuve.expireLe)}. Copie-le maintenant, il ne sera plus affiché
          ensuite.
        </LienPret>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void creer();
        }}
      >
        <label className="mb-4 block">
          <span className="mb-1.5 block font-semibold">
            {qui} <small className="font-normal">(facultatif)</small>
          </span>
          <Input
            className="mb-0"
            maxLength={120}
            value={nom}
            onChange={(e) => setNom(e.target.value)}
          />
        </label>
        {children}
        {invitations.length > 0 && (
          <>
            <h3>Invitations pas encore utilisées</h3>
            <LiensOuverts
              liens={invitations.map((i) => ({
                id: i.id,
                nom: i.nom || 'Sans nom',
                detail: `${i.ouvre ? `${i.ouvre} · ` : ''}Créée le ${quand(i.creeLe)} · marche jusqu’au ${quand(i.expireLe)}`,
              }))}
              arreter={arreter}
            />
          </>
        )}
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi} variant={neuve ? 'outline' : 'default'}>
            {neuve ? 'Créer une autre invitation' : 'Créer l’invitation'}
          </Button>
          <Button type="button" variant="outline" onClick={fermer}>
            Fermer
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}
