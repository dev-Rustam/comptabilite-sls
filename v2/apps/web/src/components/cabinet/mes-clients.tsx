'use client';

import { eur } from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { FenetreAutorisations, nomAutorisations } from '@/components/autorisations';
import { FenetreInvitation, quand } from '@/components/liens';
import { Liste } from '@/components/liste';
import { BoutonBloquer, LigneCompte, ListeComptes } from '@/components/comptes';
import { BarreTitre } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { jourFr, nombre } from '@/lib/administration';
import type { Cabinet, ClientCabinet, EtatClient } from '@/lib/cabinet';
import { ErreurApi, appel } from '@/lib/client/api';
import { useDonnees } from '@/lib/client/donnees';
import { type Moi, adresseOnglet } from '@/lib/types';
import { useEtats } from './etats';

const AUCUN: readonly string[] = [];

/** La fenêtre ouverte : un nouveau dossier, une invitation, ou le détail d'un client. */
type Ouverte =
  | { quoi: 'nouveau' }
  | { quoi: 'inviter'; client: string | null }
  | { quoi: 'detail'; client: string }
  | { quoi: 'autoriser'; client: string; compte: string }
  | null;

/** Où en est l'accès du client à son dossier. */
function AccesClient({ c }: { c: ClientCabinet }) {
  // les gens de son entreprise se voient dans le détail
  const siens = c.comptes.filter((x) => !x.donnePar);
  if (siens.length) {
    const derniere = siens
      .map((x) => x.derniere)
      .sort()
      .at(-1);
    return (
      <div className="min-w-0">
        <span className="break-words">{siens.map((x) => x.nom || x.login).join(', ')}</span>
        <span className="text-muted-foreground block text-[13px]">
          {siens.every((x) => x.bloque)
            ? 'accès bloqué'
            : [...new Set(siens.map((x) => nomAutorisations(x.droits)))].join(', ')}{' '}
          · {derniere ? `vu le ${jourFr(derniere)}` : 'jamais connecté'}
        </span>
      </div>
    );
  }
  return (
    <span className="text-muted-foreground">
      {c.invitations.length ? 'invitation envoyée' : 'pas encore invité'}
    </span>
  );
}

const motAcces = (c: ClientCabinet): string =>
  c.comptes.length
    ? c.comptes.map((x) => `${x.nom} ${x.login} ${nomAutorisations(x.droits)}`).join(', ')
    : c.invitations.length
      ? 'invitation envoyée'
      : 'pas encore invité';

/** Les points à voir : en rouge s'il y en a un grave. */
function AVoir({ etat }: { etat: EtatClient | null | undefined }) {
  if (etat === undefined) return <span className="text-muted-foreground">…</span>;
  if (etat === null) return <span className="text-muted-foreground">lecture impossible</span>;
  const n = etat.points.length;
  if (!n) return <Badge variant="ok">Rien à voir</Badge>;
  return (
    <Badge variant={etat.points.some((p) => p.lvl === 'bad') ? 'no' : 'default'}>
      {n} point{n > 1 ? 's' : ''}
    </Badge>
  );
}

/** « Nouveau client » : le dossier est créé vide, et le comptable en est tout de suite chargé. */
function NouveauClient({ fermer, fait }: { fermer: () => void; fait: (id: string) => void }) {
  const dire = useMessage();
  const [nom, setNom] = useState('');
  const [siret, setSiret] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const creer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      const { id } = await appel<{ id: string }>('/cabinet/clients', { corps: { nom, siret } });
      dire('Dossier créé');
      fait(id);
    } catch (e) {
      dire(e instanceof ErreurApi ? e.message : 'Création impossible');
      setEnvoi(false);
    }
  };
  return (
    <Fenetre titre="Nouveau client" ouverte fermer={fermer}>
      <p className="aide mt-0">
        Le dossier est créé vide. Tu pourras ensuite inviter ton client à l’ouvrir, ou le remplir
        toi-même.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void creer();
        }}
      >
        <Champ libelle="Nom de la société">
          <Input required maxLength={120} value={nom} onChange={(e) => setNom(e.target.value)} />
        </Champ>
        <Champ
          libelle={
            <>
              SIRET <small>(facultatif)</small>
            </>
          }
        >
          <Input
            inputMode="numeric"
            maxLength={17}
            value={siret}
            onChange={(e) => setSiret(e.target.value)}
          />
        </Champ>
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi}>
            Créer le dossier
          </Button>
          <Button type="button" variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Un client : ce qui manque dans son dossier, et qui l'ouvre. */
function DetailClient({
  c,
  etat,
  comptable,
  ecrit,
  inviter,
  autoriser,
  change,
  fermer,
}: {
  c: ClientCabinet;
  etat: EtatClient | null | undefined;
  /** Faux pour un collaborateur : les comptes du client restent à son comptable. */
  comptable: boolean;
  /** Faux pour un compte en lecture seule. */
  ecrit: boolean;
  inviter: () => void;
  autoriser: (compteId: string) => void;
  change: () => void;
  fermer: () => void;
}) {
  const gere = ecrit && c.titulaire;
  return (
    <Fenetre titre={c.nom} ouverte fermer={fermer}>
      <h3>À voir{etat ? ` en ${etat.annee}` : ''}</h3>
      {etat === undefined && <p className="text-muted-foreground">Lecture du dossier…</p>}
      {etat === null && <p>Le dossier n’a pas pu être lu : ouvre-le pour voir ce qui manque.</p>}
      {etat && !etat.points.length && <p>Rien à voir : tout est à jour.</p>}
      {etat && etat.points.length > 0 && (
        <ul className="border-border mt-0 mb-5 list-none border p-0" data-testid="points-client">
          {etat.points.map((p) => (
            <li key={p.txt} className="border-border border-b px-3.5 py-2.5 last:border-b-0">
              <Link
                href={adresseOnglet(c.id, p.go)}
                className={p.lvl === 'bad' ? 'text-destructive' : undefined}
              >
                {p.txt}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {comptable && <h3>Qui ouvre ce dossier</h3>}
      {!comptable ? null : c.comptes.length ? (
        <ListeComptes nom="comptes-client">
          {c.comptes.map((x) => (
            <LigneCompte
              key={x.id}
              compte={x}
              actions={
                gere && (
                  <>
                    {!x.donnePar && (
                      <Button size="sm" variant="outline" onClick={() => autoriser(x.id)}>
                        Autorisations
                      </Button>
                    )}
                    <BoutonBloquer
                      bloque={x.bloque}
                      chemin={`/cabinet/clients/${c.id}/acces/${x.id}`}
                      fait={change}
                    />
                  </>
                )
              }
            >
              {x.donnePar ? (
                <>Compte ouvert par {x.donnePar}, qui choisit ses autorisations</>
              ) : (
                <>
                  Autorisations : <b>{nomAutorisations(x.droits)}</b>
                </>
              )}
            </LigneCompte>
          ))}
        </ListeComptes>
      ) : (
        <p>
          Ton client n’a pas encore de compte.
          {c.invitations[0] && ` Invitation envoyée le ${quand(c.invitations[0].creeLe)}.`}
        </p>
      )}
      {comptable && !c.titulaire && (
        <p className="note">
          Tu ouvres ce dossier sans en être le comptable : c’est l’administrateur du logiciel qui
          choisit le comptable d’une société.
        </p>
      )}
      <BoutonsFenetre>
        <Button asChild>
          <Link href={`/s/${c.id}`}>Ouvrir le dossier</Link>
        </Button>
        {gere && (
          <Button variant="outline" onClick={inviter}>
            Inviter
          </Button>
        )}
        <Button variant="outline" onClick={fermer}>
          Fermer
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}

/** « Mes clients » : les dossiers du comptable, ce qui manque chez chacun, et les invitations. */
export function MesClients({ moi }: { moi: Moi }) {
  const { donnees, erreur, relire } = useDonnees<Cabinet>('/cabinet');
  const [ouverte, setOuverte] = useState<Ouverte>(null);
  const ids = useMemo(() => donnees?.clients.map((c) => c.id) ?? AUCUN, [donnees]);
  const etats = useEtats(ids);
  const fermer = (): void => setOuverte(null);
  const comptable = moi.role === 'comptable';
  const ecrit = comptable && !moi.lecture;

  if (erreur)
    return (
      <p className="alerte" role="alert">
        {erreur}
      </p>
    );
  if (!donnees) return <p className="text-muted-foreground text-sm">Chargement…</p>;

  const { clients, invitations } = donnees;
  const client = (id: string): ClientCabinet | undefined => clients.find((c) => c.id === id);
  const vu = ouverte && 'client' in ouverte && ouverte.client ? client(ouverte.client) : undefined;
  const autorise =
    ouverte?.quoi === 'autoriser' ? vu?.comptes.find((x) => x.id === ouverte.compte) : undefined;

  return (
    <>
      <BarreTitre
        titre="Mes clients"
        sousTitre={
          clients.length
            ? `${nombre(clients.length, 'dossier')}. Clique sur un client pour voir ce qui manque${comptable ? ' et qui l’ouvre' : ''}.`
            : undefined
        }
      >
        {ecrit && (
          <>
            <Button onClick={() => setOuverte({ quoi: 'nouveau' })}>Nouveau client</Button>
            <Button variant="outline" onClick={() => setOuverte({ quoi: 'inviter', client: null })}>
              Inviter un client déjà inscrit
            </Button>
          </>
        )}
      </BarreTitre>
      {invitations.length > 0 && (
        <p className="note" data-testid="invitations-libres">
          {nombre(invitations.length, 'invitation')} en attente :{' '}
          {invitations.map((i) => i.nom || 'sans nom').join(', ')}.
        </p>
      )}
      {clients.length ? (
        <Liste
          nom="clients-cabinet"
          colonnes={[
            { titre: 'Client' },
            { titre: 'À voir' },
            { titre: 'TVA du trimestre', droite: true },
            ...(comptable ? [{ titre: 'Accès du client' }] : []),
            { titre: '' },
          ]}
          lignes={clients.map((c) => {
            const etat = etats.get(c.id);
            return {
              cle: c.id,
              cases: [
                `${c.nom} ${c.siret} ${c.ville}`,
                etat ? String(etat.points.length) : '',
                etat?.tva ? eur(etat.tva.montant) : '',
                ...(comptable ? [motAcces(c)] : []),
                '',
              ],
              ouvrir: () => setOuverte({ quoi: 'detail', client: c.id }),
              rendu: [
                <div key="n" className="min-w-0">
                  <button
                    type="button"
                    className="text-left font-semibold break-words underline underline-offset-2"
                    onClick={() => setOuverte({ quoi: 'detail', client: c.id })}
                  >
                    {c.nom}
                  </button>
                  {(c.siret || c.ville) && (
                    <span className="text-muted-foreground block text-[13px]">
                      {[c.siret, c.ville].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>,
                <AVoir key="v" etat={etat} />,
                etat?.tva ? (
                  <div key="t">
                    <span className="num">{eur(etat.tva.montant)}</span>
                    <span className="text-muted-foreground block text-[13px]">
                      {etat.tva.titre.split(' · ')[0]}
                    </span>
                  </div>
                ) : (
                  ''
                ),
                ...(comptable ? [<AccesClient key="a" c={c} />] : []),
                <Button key="o" asChild size="sm" variant="outline">
                  <Link href={`/s/${c.id}`}>Ouvrir le dossier</Link>
                </Button>,
              ],
            };
          })}
        />
      ) : (
        <Vide titre="Pas encore de client">
          {comptable
            ? 'Crée le dossier d’un nouveau client, ou invite une entreprise qui utilise déjà Ma compta.'
            : 'Ton comptable ne t’a pas encore confié de client. Dès qu’il le fait, le dossier apparaît ici.'}
        </Vide>
      )}

      {ouverte?.quoi === 'nouveau' && (
        <NouveauClient
          fermer={fermer}
          fait={(id) => {
            relire();
            setOuverte({ quoi: 'inviter', client: id });
          }}
        />
      )}
      {ouverte?.quoi === 'inviter' && (
        <FenetreInvitation
          key={ouverte.client ?? 'libre'}
          titre={ouverte.client ? `Inviter ${vu?.nom ?? 'ton client'}` : 'Inviter un client'}
          aide={
            ouverte.client
              ? 'Ton client reçoit un lien, choisit son mot de passe et ouvre son dossier. Tu ne connaîtras jamais ce mot de passe.'
              : 'Pour une entreprise qui utilise déjà Ma compta : elle ouvre le lien, se connecte et te confie son dossier. Une entreprise sans compte peut aussi en créer un.'
          }
          qui="Pour qui ?"
          chemin="/cabinet/invitations"
          corps={{ societeId: ouverte.client }}
          invitations={ouverte.client ? (vu?.invitations ?? []) : invitations}
          change={relire}
          fermer={fermer}
        />
      )}
      {ouverte?.quoi === 'autoriser' && vu && autorise && (
        <FenetreAutorisations
          nom={autorise.nom || autorise.login}
          droits={autorise.droits}
          chemin={`/cabinet/clients/${vu.id}/acces/${autorise.id}`}
          fermer={() => setOuverte({ quoi: 'detail', client: vu.id })}
          fait={() => {
            relire();
            setOuverte({ quoi: 'detail', client: vu.id });
          }}
        />
      )}
      {ouverte?.quoi === 'detail' && vu && (
        <DetailClient
          c={vu}
          etat={etats.get(vu.id)}
          comptable={comptable}
          ecrit={ecrit}
          inviter={() => setOuverte({ quoi: 'inviter', client: vu.id })}
          autoriser={(compte) => setOuverte({ quoi: 'autoriser', client: vu.id, compte })}
          change={relire}
          fermer={fermer}
        />
      )}
    </>
  );
}
