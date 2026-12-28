'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Liste } from '@/components/liste';
import { Badge } from '@/components/ui/badge';
import {
  type FicheCompte,
  type FicheSociete,
  ROLES,
  adresseCompte,
  adresseProfilSociete,
  jourFr,
} from '@/lib/administration';
import type { NomRole } from '@/lib/types';

/** Au-delà, les liens d'une ligne se résument à « et 4 autres ». */
const LIENS_MAX = 3;

/** Le rôle d'un compte ; « lecture seule » se lit à côté. */
export function EtiquetteRole({ role, lecture = false }: { role: NomRole; lecture?: boolean }) {
  return (
    <span>
      <Badge variant={role === 'superadmin' || role === 'admintest' ? 'ok' : 'default'}>
        {ROLES[role]}
      </Badge>
      {lecture && <span className="text-muted-foreground ml-1.5 text-xs">lecture seule</span>}
    </span>
  );
}

export function EtiquetteActive({ active }: { active: boolean }) {
  return active ? <Badge variant="ok">Active</Badge> : <Badge>Endormie</Badge>;
}

// Sur téléphone, une case écarte ses éléments : chaque bloc ci-dessous n'en forme qu'un.

/** Quelques liens sur une ligne, puis le nombre de ceux qui restent. */
function Liens({
  liens,
  vide,
}: {
  liens: readonly { cle: string; adresse: string; nom: string }[];
  vide: string;
}) {
  if (!liens.length) return <span className="text-muted-foreground">{vide}</span>;
  const reste = liens.length - LIENS_MAX;
  return (
    <div className="min-w-0">
      {liens.slice(0, LIENS_MAX).map((l, i) => (
        <span key={l.cle}>
          {i > 0 && ', '}
          <Link href={l.adresse}>{l.nom}</Link>
        </span>
      ))}
      {reste > 0 && ` et ${reste} autre${reste > 1 ? 's' : ''}`}
    </div>
  );
}

/** Le nom, cliquable, et ce qui l'identifie dessous. */
export function Titre({ adresse, nom, sous }: { adresse: string; nom: string; sous: ReactNode }) {
  return (
    <div className="min-w-0">
      <Link href={adresse} className="font-semibold break-words">
        {nom}
      </Link>
      {sous && <div className="text-muted-foreground text-[13px] break-words">{sous}</div>}
    </div>
  );
}

/** Des comptes, chacun avec les sociétés qu'il gère. Un clic ouvre son profil. */
export function ListeComptes({ comptes }: { comptes: readonly FicheCompte[] }) {
  const routeur = useRouter();
  return (
    <Liste
      nom="comptes-admin"
      nue
      colonnes={[
        { titre: 'Compte' },
        { titre: 'Rôle' },
        { titre: 'Sociétés qu’il gère' },
        { titre: 'Dernière connexion' },
      ]}
      lignes={comptes.map((c) => {
        const nom = c.nom || c.login;
        return {
          cle: c.id,
          cases: [nom, ROLES[c.role], '', jourFr(c.derniere) || 'jamais'],
          ouvrir: () => routeur.push(adresseCompte(c.id)),
          rendu: [
            <Titre
              key="n"
              adresse={adresseCompte(c.id)}
              nom={nom}
              sous={[nom !== c.login && c.login, c.inscrit && 'inscrit lui-même']
                .filter(Boolean)
                .join(' · ')}
            />,
            <span key="r" className="inline-flex flex-wrap gap-1.5">
              <EtiquetteRole role={c.role} lecture={c.lecture} />
              {c.bloque && <Badge variant="no">Bloqué</Badge>}
              {c.inactif && !c.bloque && <Badge>Inactif</Badge>}
            </span>,
            c.role === 'superadmin' ? (
              <span key="s" className="text-muted-foreground">
                toutes
              </span>
            ) : (
              <Liens
                key="s"
                vide="aucune"
                liens={c.societes.map((s) => ({
                  cle: s.id,
                  adresse: adresseProfilSociete(s.id),
                  nom: s.nom,
                }))}
              />
            ),
            jourFr(c.derniere) || 'jamais',
          ],
        };
      })}
    />
  );
}

/** Des sociétés, chacune avec les comptes qui la gèrent. Un clic ouvre son profil. */
export function ListeSocietes({ societes }: { societes: readonly FicheSociete[] }) {
  const routeur = useRouter();
  return (
    <Liste
      nom="societes-admin"
      nue
      colonnes={[
        { titre: 'Société' },
        { titre: 'SIRET' },
        { titre: 'Comptes qui la gèrent' },
        { titre: 'Dernière activité' },
      ]}
      lignes={societes.map((s) => ({
        cle: s.id,
        cases: [s.nom, s.siret, '', jourFr(s.activite)],
        ouvrir: () => routeur.push(adresseProfilSociete(s.id)),
        rendu: [
          <Titre key="n" adresse={adresseProfilSociete(s.id)} nom={s.nom} sous={s.ville} />,
          s.siret ? (
            <span key="s" className="whitespace-nowrap">
              {s.siret}
            </span>
          ) : (
            <span key="s" className="text-muted-foreground">
              pas encore rempli
            </span>
          ),
          <Liens
            key="c"
            vide="aucun"
            liens={s.comptes.map((c) => ({
              cle: c.id,
              adresse: adresseCompte(c.id),
              nom: c.nom || c.login,
            }))}
          />,
          <span key="a" className="whitespace-nowrap">
            {jourFr(s.activite)} <EtiquetteActive active={s.active} />
          </span>,
        ],
      }))}
    />
  );
}
