'use client';

import {
  AUCUN_CLIENT,
  type Client,
  GENRES_CLIENT,
  type GenreClient,
  enregistrerClient,
  eur,
  ficheDepuisAnnuaire,
  listeClients,
  supprimer,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonSupprimer, Grille, RechercheEntreprise } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { LienCompte } from '../comptes-tiers';

/** Fiche d'un client (`cliForm` de la v1). */
function FormulaireClient({ client, fermer }: { client: Client | null; fermer: () => void }) {
  const { valider, enregistrer } = useDossier();
  const dire = useMessage();
  const [s, setS] = useState({
    nom: client?.nom ?? '',
    siret: client?.siret ?? '',
    tva: client?.tva ?? '',
    email: client?.email ?? '',
    tel: client?.tel ?? '',
    adresse: client?.adresse ?? '',
  });
  const [genre, setGenre] = useState<GenreClient | undefined>(client?.genre);
  const champ = (cle: keyof typeof s) => ({
    value: s[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setS((x) => ({ ...x, [cle]: e.target.value })),
  });

  return (
    <Fenetre titre={client ? (client.nom ?? '') : 'Nouveau client'} ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void valider(enregistrerClient(client, { ...s, genre })).then((ok) => ok && fermer());
        }}
      >
        <RechercheEntreprise
          id="client-siret"
          libelle="SIRET ou SIREN"
          valeur={s.siret}
          changer={(v) => setS((x) => ({ ...x, siret: v }))}
          trouver={(e) => {
            setS((x) => ({ ...x, ...ficheDepuisAnnuaire(e) }));
            // l'annuaire ne connaît que des entreprises
            setGenre('pro');
          }}
        />
        <Segments
          libelle="Genre de client"
          choix={GENRES_CLIENT}
          valeur={genre ?? 'pro'}
          choisir={setGenre}
        />
        <Grille>
          <Champ libelle="Nom">
            <Input required {...champ('nom')} />
          </Champ>
          <Champ libelle="N° TVA">
            <Input {...champ('tva')} />
          </Champ>
          <Champ libelle="Email">
            <Input type="email" {...champ('email')} />
          </Champ>
          <Champ libelle="Téléphone">
            <Input {...champ('tel')} />
          </Champ>
        </Grille>
        <Champ libelle="Adresse">
          <Textarea rows={2} {...champ('adresse')} />
        </Champ>
        <BoutonsFenetre
          droite={
            client && (
              <BoutonSupprimer
                supprimer={async () => {
                  if (await enregistrer([supprimer('clients', client.id)])) {
                    dire('Client supprimé');
                    fermer();
                  }
                }}
              />
            )
          }
        >
          <Button type="submit">{client ? 'Enregistrer' : 'Créer'}</Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Le carnet de clients, avec le chiffre d'affaires et le reste dû de chacun. */
export function Clients() {
  const { moi, simple, d, y } = useDossier();
  const [ouvert, setOuvert] = useState<{ client: Client | null } | null>(null);
  const L = useMemo(() => listeClients(d, y), [d, y]);

  return (
    <div>
      <BarreTitre titre="Clients">
        {!moi.lecture && (
          <Button onClick={() => setOuvert({ client: null })}>Nouveau client</Button>
        )}
      </BarreTitre>
      {L.length === 0 ? (
        <Vide titre={AUCUN_CLIENT.titre}>{AUCUN_CLIENT.texte}</Vide>
      ) : (
        <Liste
          nom="clients"
          colonnes={[
            { titre: 'Client' },
            { titre: 'SIRET' },
            { titre: 'Contact' },
            { titre: `CA HT ${y}`, droite: true },
            { titre: 'Reste dû', droite: true },
            { titre: '' },
          ]}
          lignes={L.map(({ c, s }) => {
            const adresse = (c.adresse ?? '').split('\n').join(', ');
            return {
              cle: c.id,
              cases: [
                `${c.nom ?? ''} ${adresse}`,
                c.siret || '—',
                [c.email, c.tel].filter(Boolean).join(' · ') || '—',
                eur(s.ca),
                s.du ? eur(s.du) : '—',
                '',
              ],
              rendu: [
                <>
                  {simple ? <b>{c.nom}</b> : <LienCompte sens="clients" nom={c.nom ?? ''} />}
                  <div className="text-muted-foreground text-[13px]">{adresse}</div>
                </>,
                undefined,
                undefined,
                undefined,
                s.du ? <b>{eur(s.du)}</b> : '—',
                <Actions key="a">
                  {!moi.lecture && (
                    <Button variant="outline" size="sm" onClick={() => setOuvert({ client: c })}>
                      Modifier
                    </Button>
                  )}
                </Actions>,
              ],
            };
          })}
        />
      )}
      {ouvert && (
        <FormulaireClient
          key={ouvert.client?.id ?? 'nouveau'}
          client={ouvert.client}
          fermer={() => setOuvert(null)}
        />
      )}
    </div>
  );
}
