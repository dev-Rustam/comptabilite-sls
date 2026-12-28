'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { NouvelleSociete } from '@/components/cadre/nouvelle-societe';
import { FenetreInvitation } from '@/components/liens';
import { Tuiles } from '@/components/phrase';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Segments } from '@/components/ui/segments';
import { useMessage } from '@/components/ui/toast';
import {
  type FiltreComptes,
  type ProfilCompte,
  type ResultatRecherche,
  type TableauDeBord,
  detailRoles,
  nombre,
  societesSansClient,
} from '@/lib/administration';
import type { Invitation } from '@/lib/cabinet';
import { ErreurApi, appel } from '@/lib/client/api';
import { useDonnees } from '@/lib/client/donnees';
import { type Moi, type NomRole, peutAider } from '@/lib/types';
import { type AccesCompte, FenetreCompte } from './fenetre-compte';
import { ListeComptes, ListeSocietes } from './listes';

/** On cherche une fois la frappe terminée, pas à chaque lettre. */
const ATTENTE = 250;

interface FenetreOuverte {
  compte: AccesCompte | null;
  propose?: { role?: NomRole; societes?: readonly string[] };
}

/**
 * Ce qu'il reste à faire pour séparer le super administrateur du compte
 * `admin` : créer le compte séparé, s'y connecter, puis faire de `admin`
 * l'administrateur test. Chaque étape ne se montre que quand elle est possible.
 */
function Etapes({
  acces,
  moi,
  creer,
  convertir,
}: {
  acces: TableauDeBord['acces'];
  moi: Moi;
  creer: () => void;
  convertir: () => void;
}) {
  const autre = acces.autres[0];
  return (
    <>
      {moi.principal && !autre && (
        <Card className="bg-accent text-accent-foreground mt-0 mb-5 border-0" data-testid="etape">
          <h3 className="mb-1">Crée ton compte super admin</h3>
          <p className="mb-3">
            Un compte à toi, avec ton adresse mail et ton mot de passe. Le compte « {moi.login} »
            deviendra ensuite l&apos;administrateur test.
          </p>
          <Button onClick={creer}>Créer mon compte super admin</Button>
        </Card>
      )}
      {moi.principal && autre && (
        <Card className="bg-accent text-accent-foreground mt-0 mb-5 border-0" data-testid="etape">
          <h3 className="mb-1">Connecte-toi avec ton compte super admin</h3>
          <p>
            Le compte {autre.login} est prêt. Déconnecte-toi, puis reconnecte-toi avec lui :
            c&apos;est de là que tu feras de « {moi.login} » l&apos;administrateur test.
          </p>
        </Card>
      )}
      {!moi.principal && acces.principal?.superAdmin && (
        <Card className="bg-accent text-accent-foreground mt-0 mb-5 border-0" data-testid="etape">
          <h3 className="mb-1">Le compte « admin » a encore tous les droits</h3>
          <p className="mb-3">
            Fais-en l&apos;administrateur test : il gardera toutes les fonctions, mais seulement
            dans les sociétés que tu lui laisses.
          </p>
          <Button onClick={convertir}>En faire l&apos;administrateur test</Button>
        </Card>
      )}
      {acces.doubleAuth === null && moi.role === 'superadmin' && (
        <p className="mb-5" data-testid="conseil-double-auth">
          Le code à la connexion est éteint sur ce serveur : un mot de passe volé suffit pour
          entrer. Pour l’allumer, mets COMPTA_2FA à 1 dans les variables du serveur.
        </p>
      )}
    </>
  );
}

const VIDES: Readonly<Record<FiltreComptes, string>> = {
  tous: 'Aucun compte trouvé',
  inactifs: 'Aucun compte inactif',
  bloques: 'Aucun compte bloqué',
};

const INVITATIONS = '/administration/invitations';

/** « Inviter un comptable » : il crée son compte lui-même, avec son mot de passe. */
function InviterComptable({ fermer }: { fermer: () => void }) {
  const { donnees, relire } = useDonnees<Invitation[]>(INVITATIONS);
  return (
    <FenetreInvitation
      titre="Inviter un comptable"
      aide="Il reçoit un lien, crée son compte et choisit son mot de passe. Il pourra ensuite créer les dossiers de ses clients et les inviter."
      qui="Nom du comptable ou du cabinet"
      chemin={INVITATIONS}
      invitations={donnees ?? []}
      change={relire}
      fermer={fermer}
    />
  );
}

/** Une liste trouvée, avec son nombre. */
function Resultats({
  titre,
  total,
  rendus,
  vide,
  nom,
  avant,
  children,
}: {
  titre: string;
  total: number;
  rendus: number;
  vide: string;
  nom: string;
  /** Ce qui trie la liste. */
  avant?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-7" data-testid={nom} aria-label={titre}>
      <h3 className="mb-2">
        {titre} <span className="text-muted-foreground font-normal">({total})</span>
      </h3>
      {avant}
      {total ? children : <Vide titre={vide} />}
      {total > rendus && (
        <p className="note">
          Les {rendus} premiers sur {total}. Précise ta recherche pour voir les autres.
        </p>
      )}
    </section>
  );
}

/** Tableau de bord du super administrateur : les chiffres, la recherche, les comptes et les sociétés. */
export function EcranTableau({ moi }: { moi: Moi }) {
  const dire = useMessage();
  const { donnees: t, erreur, relire } = useDonnees<TableauDeBord>('/administration');
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<FiltreComptes>('tous');
  const [trouve, setTrouve] = useState<ResultatRecherche | null>(null);
  const [tour, setTour] = useState(0);
  const [fenetre, setFenetre] = useState<FenetreOuverte | null>(null);
  const [societe, setSociete] = useState(false);
  const [invitation, setInvitation] = useState(false);

  useEffect(() => {
    let actif = true;
    const minuteur = setTimeout(
      () => {
        appel<ResultatRecherche>('/administration/recherche', { corps: { q, filtre } })
          .then((r) => {
            if (actif) setTrouve(r);
          })
          .catch((e: unknown) => {
            if (actif)
              dire(e instanceof ErreurApi && e.message ? e.message : 'Recherche impossible');
          });
      },
      q ? ATTENTE : 0,
    );
    return () => {
      actif = false;
      clearTimeout(minuteur);
    };
  }, [q, filtre, tour, dire]);

  const convertir = async (): Promise<void> => {
    const principal = t?.acces.principal;
    if (!principal) return;
    try {
      const [compte, tout] = await Promise.all([
        appel<ProfilCompte>('/administration/comptes/' + principal.id),
        appel<ResultatRecherche>('/administration/recherche', { corps: { q: '' } }),
      ]);
      setFenetre({
        compte,
        propose: { role: 'admintest', societes: societesSansClient(tout.societes) },
      });
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Lecture impossible');
    }
  };

  if (erreur)
    return (
      <p className="alerte" role="alert">
        {erreur}
      </p>
    );
  const chef = moi.role === 'superadmin';
  if (!t || !trouve) return <p className="text-muted-foreground text-sm">Chargement…</p>;

  return (
    <>
      <Etapes
        acces={t.acces}
        moi={moi}
        creer={() => setFenetre({ compte: null, propose: { role: 'superadmin' } })}
        convertir={() => void convertir()}
      />
      <div className="border-border border-t" data-testid="chiffres">
        <Tuiles
          tuiles={[
            {
              libelle: 'Sociétés actives',
              valeur: t.societes.actives,
              note: `sur ${t.societes.total}, utilisées ces ${t.jours.active} derniers jours`,
            },
            {
              libelle: 'Comptes',
              valeur: t.comptes.total,
              note: detailRoles(t.comptes.parRole),
            },
            {
              libelle: `Connectés en ${t.jours.recent} jours`,
              valeur: t.comptes.connectes,
              note: `sur ${nombre(t.comptes.total, 'compte')}`,
            },
            {
              libelle: `Nouveaux en ${t.jours.recent} jours`,
              valeur: t.comptes.nouveaux,
              note: `et ${nombre(t.societes.nouvelles, 'société', 'aucune')}`,
            },
            {
              libelle: 'Sociétés sans compte',
              valeur: t.societes.sansCompte,
              note: 'aucun compte ne les gère',
            },
          ]}
        />
      </div>

      <div className="mt-7 flex flex-wrap items-end gap-3">
        <label className="m-0 min-w-[min(100%,280px)] flex-1">
          <span className="mb-1.5 block font-semibold">Chercher un compte ou une société</span>
          <Input
            type="search"
            className="mb-0"
            autoComplete="off"
            maxLength={200}
            placeholder="E-mail, nom, SIREN, ville, dirigeant…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        {chef && <Button onClick={() => setFenetre({ compte: null })}>Créer un compte</Button>}
        {peutAider(moi, 'inviter') && (
          <Button variant="outline" onClick={() => setInvitation(true)}>
            Inviter un comptable
          </Button>
        )}
        {chef && (
          <Button variant="outline" onClick={() => setSociete(true)}>
            Ajouter une société
          </Button>
        )}
      </div>

      <Resultats
        nom="comptes"
        titre="Comptes"
        total={trouve.total.comptes}
        rendus={trouve.comptes.length}
        vide={VIDES[filtre]}
        avant={
          <Segments
            libelle="Comptes à montrer"
            choix={[
              ['tous', 'Tous'],
              ['inactifs', `Inactifs (${t.comptes.inactifs})`],
              ['bloques', `Bloqués (${t.comptes.bloques})`],
            ]}
            valeur={filtre}
            choisir={setFiltre}
          />
        }
      >
        <ListeComptes comptes={trouve.comptes} />
      </Resultats>
      {filtre === 'inactifs' && (
        <p className="note">
          Personne ne s’est connecté avec ces comptes depuis {t.jours.active} jours.
        </p>
      )}
      {filtre === 'tous' && (
        <Resultats
          nom="societes"
          titre="Sociétés"
          total={trouve.total.societes}
          rendus={trouve.societes.length}
          vide="Aucune société trouvée"
        >
          <ListeSocietes societes={trouve.societes} />
        </Resultats>
      )}

      {fenetre && (
        <FenetreCompte
          compte={fenetre.compte}
          propose={fenetre.propose}
          fermer={() => setFenetre(null)}
          fait={(message) => {
            setFenetre(null);
            dire(message);
            relire();
            setTour((n) => n + 1);
          }}
        />
      )}
      {invitation && <InviterComptable fermer={() => setInvitation(false)} />}
      <NouvelleSociete ouverte={societe} fermer={() => setSociete(false)} />
    </>
  );
}
