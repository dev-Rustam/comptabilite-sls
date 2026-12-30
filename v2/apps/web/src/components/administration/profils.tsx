'use client';

import { MODES_SITUATION, type ModeSituation, TEXTES_SITUATION } from '@compta/engine';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { FenetreAutorisations, nomAutorisations } from '@/components/autorisations';
import { BoutonBloquer } from '@/components/comptes';
import { TableJournal } from '@/components/ecrans/societe/securite';
import { BoutonSupprimer } from '@/components/outils';
import { Tuiles } from '@/components/phrase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import {
  type ProfilCompte,
  type ProfilSociete,
  adresseCompte,
  adresseProfilSociete,
  jourFr,
} from '@/lib/administration';
import { ErreurApi, appel } from '@/lib/client/api';
import { useDonnees } from '@/lib/client/donnees';
import { type Moi, type NomRole, peutAider } from '@/lib/types';
import { FenetreCompte } from './fenetre-compte';
import { EtiquetteActive, EtiquetteRole, Titre } from './listes';
import { BoutonVoirComme } from './voir-comme';

/** Des informations deux par deux ; celles qui manquent se disent « pas rempli ». */
function Infos({ lignes }: { lignes: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="max-tel:grid-cols-1 max-tel:gap-y-0 grid grid-cols-[max-content_1fr] items-baseline gap-x-6 gap-y-1.5">
      {lignes.map(([titre, valeur]) => (
        <Fragment key={titre}>
          <dt className="text-muted-foreground text-sm">{titre}</dt>
          <dd className="max-tel:mb-2 m-0 break-words">
            {valeur || <span className="text-muted-foreground">pas rempli</span>}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** Le haut d'un profil : retour, nom, étiquettes et boutons. */
function Haut({
  titre,
  etiquettes,
  boutons,
}: {
  titre: string;
  etiquettes: ReactNode;
  boutons: ReactNode;
}) {
  return (
    <>
      <p className="mb-3 text-sm">
        <Link href="/admin">← Tableau de bord</Link>
      </p>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words" data-testid="titre-profil">
            {titre}
          </h2>
          <div className="mt-1.5">{etiquettes}</div>
        </div>
        <div className="flex flex-wrap gap-2">{boutons}</div>
      </div>
    </>
  );
}

/** Tant que le profil n'est pas là : le chargement, ou pourquoi il ne vient pas. */
function EnAttente({ erreur }: { erreur: string }) {
  return erreur ? (
    <Vide titre={erreur}>
      <Link href="/admin">Revenir au tableau de bord</Link>
    </Vide>
  ) : (
    <p className="text-muted-foreground text-sm">Chargement…</p>
  );
}

/** Les comptes dont l'écran se regarde (l'API refuse les autres). */
const SE_REGARDENT: ReadonlySet<NomRole> = new Set(['client', 'comptable', 'collaborateur']);

/** L'onglet Situation d'un comptable : fermé, en plus de ses onglets, ou seul. */
function ChoixSituation({ c, chef, fait }: { c: ProfilCompte; chef: boolean; fait: () => void }) {
  const dire = useMessage();
  const [choisi, setChoisi] = useState(c.situation);
  const [envoi, setEnvoi] = useState(false);
  const choisir = async (mode: ModeSituation | null): Promise<void> => {
    if (mode === choisi) return;
    setChoisi(mode);
    setEnvoi(true);
    try {
      await appel(`/administration/comptes/${c.id}/situation`, {
        methode: 'PUT',
        corps: { mode },
      });
      dire('Onglet Situation : ' + TEXTES_SITUATION[mode ?? 'fermee'].nom.toLowerCase());
      fait();
    } catch (e) {
      setChoisi(c.situation);
      dire(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <Card data-testid="situation">
      <h3 className="mb-1">Onglet Situation</h3>
      <p className="aide">
        Banque bis et Comptabilité bis, pour tous ses dossiers. Ses clients et ses collaborateurs ne
        voient jamais cet onglet.
      </p>
      <fieldset disabled={!chef || envoi} className="m-0 border-0 p-0">
        {([null, ...MODES_SITUATION] as const).map((mode) => {
          const { nom, texte } = TEXTES_SITUATION[mode ?? 'fermee'];
          return (
            <label key={nom} className="mb-2.5 flex items-start gap-2.5">
              <input
                type="radio"
                name="situation"
                className="mt-1 size-[18px] shrink-0 accent-[var(--foreground)]"
                checked={choisi === mode}
                onChange={() => void choisir(mode)}
              />
              <span>
                <b className="block">{nom}</b>
                <span className="text-muted-foreground text-sm">{texte}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
    </Card>
  );
}

/** Le profil d'une personne : son accès, les sociétés qu'elle gère, ses dernières connexions. */
export function EcranProfilCompte({ id, moi }: { id: string; moi: Moi }) {
  const routeur = useRouter();
  const dire = useMessage();
  const {
    donnees: c,
    erreur,
    relire,
  } = useDonnees<ProfilCompte>('/administration/comptes/' + encodeURIComponent(id));
  const [ouverte, setOuverte] = useState(false);
  if (!c || erreur) return <EnAttente erreur={erreur} />;
  const soi = c.login === moi.login;
  const chef = moi.role === 'superadmin';
  const retirerCode = async (): Promise<void> => {
    try {
      await appel(`/administration/comptes/${c.id}/code`, { methode: 'DELETE' });
      dire('Code retiré : la personne en installera un autre');
      relire();
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Retrait impossible');
    }
  };

  return (
    <>
      <Haut
        titre={c.nom || c.login}
        etiquettes={
          <>
            <EtiquetteRole role={c.role} lecture={c.lecture} />{' '}
            {c.bloque && <Badge variant="no">Bloqué</Badge>} {c.inactif && <Badge>Inactif</Badge>}
          </>
        }
        boutons={
          soi ? (
            <Button asChild variant="outline">
              <Link href="/admin/securite">C&apos;est ton compte : le sécuriser</Link>
            </Button>
          ) : (
            <>
              {SE_REGARDENT.has(c.role) && !c.bloque && peutAider(moi, 'voirComme') && (
                <BoutonVoirComme id={c.id} />
              )}
              {chef && (
                <Button variant="outline" onClick={() => setOuverte(true)}>
                  Modifier l&apos;accès
                </Button>
              )}
              {!c.principal && peutAider(moi, 'bloquer') && (
                <BoutonBloquer
                  petit={false}
                  bloque={c.bloque}
                  chemin={`/administration/comptes/${c.id}/blocage`}
                  fait={relire}
                />
              )}
            </>
          )
        }
      />
      <Card data-testid="infos">
        <Infos
          lignes={[
            [c.principal ? 'Identifiant' : 'E-mail ou identifiant', c.login],
            ['Créé le', jourFr(c.cree) + (c.inscrit ? ', par la personne elle-même' : '')],
            ['Dernière connexion', jourFr(c.derniere) || 'jamais'],
            ['Appareils connectés', String(c.appareils)],
            [
              'Code à la connexion',
              c.doubleAuth ? (
                <span key="code" className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  actif
                  {chef && !soi && (
                    <BoutonSupprimer
                      petit
                      texte="Téléphone perdu"
                      confirmer="Retirer son code"
                      supprimer={retirerCode}
                    />
                  )}
                </span>
              ) : (
                'pas installé'
              ),
            ],
            ...(c.principal ? ([['Mot de passe', 'réglé sur le serveur']] as const) : []),
          ]}
        />
      </Card>
      {c.role === 'comptable' && <ChoixSituation c={c} chef={chef} fait={relire} />}
      {c.role !== 'aide' && (
        <Card data-testid="societes">
          <h3 className="mb-2">
            Sociétés qu&apos;il gère{c.role === 'superadmin' ? '' : ` (${c.societes.length})`}
          </h3>
          {c.role === 'superadmin' ? (
            <p>Un super admin ouvre toutes les sociétés.</p>
          ) : c.societes.length ? (
            <Table empile>
              <thead>
                <tr>
                  <Th>Société</Th>
                  <Th>SIRET</Th>
                </tr>
              </thead>
              <tbody>
                {c.societes.map((s) => (
                  <tr key={s.id}>
                    <Td titre="Société">
                      <Link href={adresseProfilSociete(s.id)} className="font-semibold">
                        {s.nom}
                      </Link>
                    </Td>
                    <Td titre="SIRET">{s.siret || 'pas encore rempli'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p>Aucune : ce compte ne peut rien ouvrir pour l&apos;instant.</p>
          )}
        </Card>
      )}
      {c.journal && (
        <Card data-testid="journal">
          <h3 className="mb-2">Derniers événements</h3>
          {c.journal.length ? (
            <TableJournal lignes={c.journal} compte={false} />
          ) : (
            <p>Aucun pour l&apos;instant.</p>
          )}
        </Card>
      )}
      {ouverte && (
        <FenetreCompte
          compte={c}
          fermer={() => setOuverte(false)}
          fait={(message, retire) => {
            setOuverte(false);
            dire(message);
            if (retire) routeur.push('/admin');
            else relire();
          }}
        />
      )}
    </>
  );
}

/** Donne la société à un autre comptable. Seul l'accès change de main : le dossier ne bouge pas. */
function ChoixComptable({
  s,
  fermer,
  fait,
}: {
  s: ProfilSociete;
  fermer: () => void;
  fait: () => void;
}) {
  const dire = useMessage();
  const [choisi, setChoisi] = useState(s.comptable?.id ?? '');
  const [envoi, setEnvoi] = useState(false);
  // des comptes repris de la v1 : plusieurs comptables ouvrent la société, aucun n'est désigné
  const perdent = s.comptes.filter((c) => c.role === 'comptable' && c.id !== choisi);
  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      await appel(`/administration/societes/${encodeURIComponent(s.id)}/comptable`, {
        methode: 'PUT',
        corps: { compte: choisi || null },
      });
      dire(choisi ? 'Comptable enregistré' : 'Cette société n’a plus de comptable');
      fait();
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
      setEnvoi(false);
    }
  };
  return (
    <Fenetre titre={`Comptable de ${s.nom}`} ouverte fermer={fermer}>
      <p className="aide mt-0">
        Une société a un seul comptable à la fois. Le dossier reste tel quel, et le client garde son
        accès.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrer();
        }}
      >
        <Champ libelle="Comptable">
          <Select value={choisi} onChange={(e) => setChoisi(e.target.value)}>
            <option value="">Aucun</option>
            {s.comptables.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom ? `${c.nom} · ${c.login}` : c.login}
              </option>
            ))}
          </Select>
        </Champ>
        {perdent.length > 0 && (
          <p className="alerte" data-testid="perdent-acces">
            {perdent.map((c) => c.nom || c.login).join(', ')} n’ouvrira plus ce dossier.
          </p>
        )}
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi}>
            Enregistrer
          </Button>
          <Button type="button" variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Le profil d'une société : son identité, ce qu'elle contient, et qui la gère. */
export function EcranProfilSociete({ id, moi }: { id: string; moi: Moi }) {
  const dire = useMessage();
  const {
    donnees: s,
    erreur,
    relire,
  } = useDonnees<ProfilSociete>('/administration/societes/' + encodeURIComponent(id));
  const [ouverte, setOuverte] = useState(false);
  const [choix, setChoix] = useState(false);
  const [autorise, setAutorise] = useState('');
  if (!s || erreur) return <EnAttente erreur={erreur} />;
  const limite = s.comptes.find((c) => c.id === autorise);
  const chef = moi.role === 'superadmin';

  return (
    <>
      <Haut
        titre={s.nom}
        etiquettes={<EtiquetteActive active={s.active} />}
        boutons={
          chef && (
            <>
              <Button asChild>
                <Link href={`/s/${s.id}`}>Ouvrir la comptabilité</Link>
              </Button>
              <Button variant="outline" onClick={() => setOuverte(true)}>
                Créer un compte pour elle
              </Button>
            </>
          )
        }
      />
      <div className="border-border mt-5 border-t" data-testid="contenu">
        <Tuiles
          tuiles={[
            { libelle: 'Factures de vente', valeur: s.contenu.ventes },
            { libelle: 'Achats', valeur: s.contenu.achats },
            { libelle: 'Justificatifs', valeur: s.contenu.justificatifs },
            { libelle: 'Salariés', valeur: s.contenu.salaries },
          ]}
        />
      </div>
      <Card data-testid="infos">
        <Infos
          lignes={[
            ['SIRET', s.siret],
            ['Forme juridique', s.forme],
            ['Dirigeant', s.dirigeant],
            ['Adresse', [s.adresse, s.ville].filter(Boolean).join(', ')],
            ['E-mail', s.mail],
            ['N° de TVA', s.tva],
            ['RCS', s.rcs],
            ['Code APE', s.ape],
            ['Entreprise créée le', jourFr(s.creation)],
            ['Dans Ma compta depuis le', jourFr(s.cree)],
            ['Dernière activité', jourFr(s.activite)],
            ['Connexion Qonto', s.qonto ? 'en place' : 'aucune'],
          ]}
        />
      </Card>
      <Card data-testid="comptable">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="mb-1">Comptable</h3>
            <p className="m-0">
              {s.comptable ? (
                <Link href={adresseCompte(s.comptable.id)}>{s.comptable.nom}</Link>
              ) : s.comptes.some((c) => c.role === 'comptable') ? (
                'Plusieurs comptables ouvrent cette société : choisis le sien.'
              ) : (
                'Aucun : la société tient sa comptabilité elle-même.'
              )}
            </p>
          </div>
          {chef && (
            <Button variant="outline" onClick={() => setChoix(true)}>
              {s.comptable ? 'Changer de comptable' : 'Choisir un comptable'}
            </Button>
          )}
        </div>
      </Card>
      <Card data-testid="comptes">
        <h3 className="mb-2">Comptes qui la gèrent ({s.comptes.length})</h3>
        {s.comptes.length ? (
          <Table empile>
            <thead>
              <tr>
                <Th>Compte</Th>
                <Th>Rôle</Th>
                <Th>Autorisations</Th>
              </tr>
            </thead>
            <tbody>
              {s.comptes.map((c) => (
                <tr key={c.id}>
                  <Td titre="Compte">
                    <Titre
                      adresse={adresseCompte(c.id)}
                      nom={c.nom || c.login}
                      sous={c.nom ? c.login : ''}
                    />
                  </Td>
                  <Td titre="Rôle">
                    <EtiquetteRole role={c.role} lecture={c.lecture} />{' '}
                    {c.bloque && <Badge variant="no">Bloqué</Badge>}
                  </Td>
                  <Td titre="Autorisations">
                    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      {c.donnePar ? `Réglées par ${c.donnePar}` : nomAutorisations(c.droits)}
                      {chef && c.role === 'client' && s.comptable && !c.donnePar && (
                        <Button size="sm" variant="outline" onClick={() => setAutorise(c.id)}>
                          Changer
                        </Button>
                      )}
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <p>Aucun : seul un super admin peut l&apos;ouvrir.</p>
        )}
        {chef && (
          <p className="note">
            Pour donner cette société à un compte qui existe déjà, ouvre le profil de ce compte,
            puis clique sur Modifier l&apos;accès.
          </p>
        )}
      </Card>
      {limite && (
        <FenetreAutorisations
          nom={limite.nom || limite.login}
          droits={limite.droits}
          chemin={`/administration/societes/${encodeURIComponent(s.id)}/acces/${limite.id}`}
          toutPossible
          fermer={() => setAutorise('')}
          fait={() => {
            setAutorise('');
            relire();
          }}
        />
      )}
      {choix && (
        <ChoixComptable
          s={s}
          fermer={() => setChoix(false)}
          fait={() => {
            setChoix(false);
            relire();
          }}
        />
      )}
      {ouverte && (
        <FenetreCompte
          compte={null}
          propose={{ societes: [s.id] }}
          fermer={() => setOuverte(false)}
          fait={(message) => {
            setOuverte(false);
            dire(message);
            relire();
          }}
        />
      )}
    </>
  );
}
