import { Injectable } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import { z } from 'zod';
import { ouvrirAuClient, rattacher, rouvrirSansComptable } from '../cabinet/rattachement';
import { invalide } from '../commun/erreurs';
import {
  type Compte,
  type ContexteRequete,
  type NomRole,
  estAdministrateur,
  nomRole,
} from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { MESSAGES_MOT_DE_PASSE, hacher, robustesse } from '../securite/mots-de-passe';
import { Sessions } from '../securite/sessions.service';

/** Identifiant de connexion accepté (règle de la v1). */
export const IDENTIFIANT = /^[a-z0-9][a-z0-9._@-]{2,60}$/;
/** Identifiant de l'administrateur principal. */
export const ADMIN = 'admin';

export const MESSAGES_COMPTES = {
  identifiant:
    'Identifiant : 3 caractères au moins, lettres minuscules, chiffres, point, tiret ou @',
  motDePasse: 'Mot de passe : 10 caractères au moins',
  soiMeme: 'Tu ne peux pas supprimer ton propre compte.',
  principal: "Le compte de l'administrateur principal ne se supprime pas.",
  sonRole: 'Tu ne peux pas changer ton propre rôle : demande à un autre super administrateur.',
  dernier: 'Il doit toujours rester au moins un super administrateur.',
  rolePrincipal: 'Le compte « admin » est super admin ou administrateur test, rien d’autre.',
  motDePassePrincipal:
    'Le mot de passe du compte « admin » se change sur le serveur, avec COMPTA_PASSWORD.',
  comptable: (societe: string, comptable: string) =>
    `${societe} a déjà un comptable : ${comptable}. Pour en changer, ouvre le profil de la société.`,
} as const;

/** Un compte dans l'écran « Comptes et sociétés » (mêmes noms qu'en v1). */
export interface LigneCompte {
  login: string;
  nom: string;
  role: NomRole;
  societes: string[];
  lecture: boolean;
  cree: string;
  derniere: string;
  inscrit: boolean;
}

/** Ce que l'écran envoie pour donner ou modifier un accès. Tout est toléré, comme en v1. */
export const schemaCompte = z
  .object({
    login: z.unknown(),
    nom: z.unknown(),
    password: z.unknown(),
    role: z.unknown(),
    lecture: z.unknown(),
    societes: z.unknown(),
  })
  .partial();
export type SaisieCompte = z.infer<typeof schemaCompte>;

const texte = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';

const ROLES: Record<string, Role> = {
  comptable: 'COMPTABLE',
  superadmin: 'SUPERADMIN',
  admintest: 'ADMIN_TEST',
};

/**
 * Refuse d'enlever (ou de bloquer) le dernier super administrateur : plus personne ne pourrait
 * gérer les comptes. Les lignes sont verrouillées : deux super administrateurs
 * qui se retirent l'un l'autre au même instant ne passent pas tous les deux.
 */
export async function garderUnSuper(tx: Prisma.TransactionClient, sauf: string): Promise<void> {
  const supers = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "utilisateurs" WHERE "role" = 'SUPERADMIN' AND "bloqueLe" IS NULL ORDER BY "id" FOR UPDATE`;
  if (!supers.some((s) => s.id !== sauf)) throw invalide(MESSAGES_COMPTES.dernier, 'dernier');
}

/** Les comptes, vus par les super administrateurs. */
@Injectable()
export class ComptesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: Sessions,
    private readonly journal: Journal,
  ) {}

  /** Tous les comptes, sauf l'administrateur principal (il n'a pas de fiche, comme en v1). */
  async liste(): Promise<LigneCompte[]> {
    const comptes = await this.prisma.utilisateur.findMany({
      where: { principal: false },
      include: { acces: { select: { societeId: true } } },
      orderBy: [{ creeLe: 'asc' }, { identifiant: 'asc' }],
    });
    return comptes.map((u) => ({
      login: u.identifiant,
      nom: u.nom,
      role: nomRole(u.role),
      societes: u.acces.map((a) => a.societeId).sort(),
      lecture: u.lecture,
      cree: u.creeLe.toISOString(),
      derniere: u.derniereConnexion?.toISOString() ?? '',
      inscrit: u.inscrit,
    }));
  }

  /**
   * Donne un accès ou modifie un compte (même règle qu'en v1 : l'envoi décrit
   * le compte en entier).
   *
   * Un changement de rôle ou de mot de passe ferme toutes les sessions du compte.
   * Pour le compte `admin`, seuls le rôle (super admin ou administrateur test)
   * et les sociétés changent : son mot de passe est réglé sur le serveur.
   */
  async enregistrer(b: SaisieCompte, acteur: Compte, origine: ContexteRequete): Promise<void> {
    const login = texte(b.login).trim().toLowerCase();
    if (!IDENTIFIANT.test(login)) throw invalide(MESSAGES_COMPTES.identifiant);
    const ancien = await this.prisma.utilisateur.findUnique({
      where: { identifiant: login },
      include: { acces: { select: { societeId: true } } },
    });
    // `admin` naît au démarrage de l'API, et ne se change pas lui-même (même refus qu'en v1)
    if (login === ADMIN && (!ancien || ancien.id === acteur.id))
      throw invalide(MESSAGES_COMPTES.identifiant);

    const motDePasse = texte(b.password);
    // un collaborateur le reste : c'est son comptable qui règle ce qu'il ouvre ; l'équipe du super
    // administrateur se règle dans « Mon équipe »
    const fige =
      ancien?.role === 'COLLABORATEUR' || ancien?.role === 'AIDE' ? ancien.role : undefined;
    const role: Role = fige ?? ROLES[texte(b.role)] ?? 'CLIENT';
    if (ancien?.id === acteur.id && ancien.role !== role)
      throw invalide(MESSAGES_COMPTES.sonRole, 'self');
    if (ancien?.principal) {
      if (!estAdministrateur({ role })) throw invalide(MESSAGES_COMPTES.rolePrincipal, 'principal');
      if (motDePasse) throw invalide(MESSAGES_COMPTES.motDePassePrincipal, 'principal');
    }
    const nom = (b.nom == null ? (ancien?.nom ?? '') : texte(b.nom)).slice(0, 120);
    if ((!ancien || motDePasse) && motDePasse.length < 10)
      throw invalide(MESSAGES_COMPTES.motDePasse);
    if (motDePasse) {
      const refus = robustesse(motDePasse, { identifiant: login, nom });
      if (refus)
        throw invalide(refus === MESSAGES_MOT_DE_PASSE.court ? MESSAGES_COMPTES.motDePasse : refus);
    }
    const demandees = fige
      ? (ancien?.acces.map((a) => a.societeId) ?? [])
      : Array.isArray(b.societes)
        ? b.societes.filter((s) => typeof s === 'string')
        : [];
    const societes = (
      await this.prisma.societe.findMany({ where: { id: { in: demandees } }, select: { id: true } })
    ).map((s) => s.id);
    const lecture = estAdministrateur({ role }) ? false : b.lecture === true;
    const hachage = motDePasse ? await hacher(motDePasse) : undefined;

    const donnees = { nom, role, lecture, ...(hachage ? { motDePasse: hachage } : {}) };
    let utilisateurId: string;
    try {
      utilisateurId = await this.prisma.$transaction(async (tx) => {
        if (ancien?.role === 'SUPERADMIN' && role !== 'SUPERADMIN')
          await garderUnSuper(tx, ancien.id);
        const u = ancien
          ? await tx.utilisateur.update({ where: { id: ancien.id }, data: donnees })
          : await tx.utilisateur.create({
              data: { ...donnees, identifiant: login, motDePasse: hachage ?? '' },
            });
        await tx.accesSociete.deleteMany({
          where: { utilisateurId: u.id, societeId: { notIn: societes } },
        });
        if (role === 'CLIENT') await ouvrirAuClient(tx, u.id, societes);
        else {
          // sorti de l'équipe d'un client : ses accès ne dépendent plus de lui
          if (!fige)
            await tx.accesSociete.updateMany({
              where: { utilisateurId: u.id, donneParId: { not: null } },
              data: { donneParId: null, bloqueLe: null },
            });
          await tx.accesSociete.createMany({
            data: societes.map((societeId) => ({ utilisateurId: u.id, societeId })),
            skipDuplicates: true,
          });
        }
        // une société n'a qu'un comptable à la fois ; les accès qu'il avait déjà ne changent pas
        if (role === 'COMPTABLE') {
          const avant = ancien?.role === 'COMPTABLE' ? ancien.acces.map((a) => a.societeId) : [];
          await rattacher(
            tx,
            u.id,
            societes.filter((s) => !avant.includes(s)),
            MESSAGES_COMPTES.comptable,
          );
        } else if (ancien?.role === 'COMPTABLE') {
          await tx.rattachement.deleteMany({ where: { comptableId: u.id } });
        }
        if (ancien?.role === 'COMPTABLE') await rouvrirSansComptable(tx);
        return u.id;
      });
    } catch (erreur) {
      // deux créations du même compte en même temps
      if (erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === 'P2002') {
        throw invalide(MESSAGES_COMPTES.identifiant);
      }
      throw erreur;
    }

    const roleChange = !!ancien && ancien.role !== role;
    if (ancien && (roleChange || hachage)) await this.sessions.revoquer(utilisateurId);

    const avant = ancien?.acces.map((a) => a.societeId).sort() ?? [];
    const changements = !ancien
      ? ['compte créé par un administrateur']
      : [
          roleChange ? `rôle : ${nomRole(ancien.role)} → ${nomRole(role)}` : '',
          hachage ? 'mot de passe changé par un administrateur' : '',
          ancien.lecture !== lecture ? (lecture ? 'lecture seule' : 'lecture seule retirée') : '',
          avant.join() !== [...societes].sort().join() ? 'sociétés autorisées modifiées' : '',
        ].filter(Boolean);
    if (changements.length) {
      await this.journal.noter(
        {
          type: 'compte',
          motif: changements.join(' ; '),
          identifiant: login,
          utilisateurId,
          details: { par: acteur.identifiant, role: nomRole(role), lecture, societes },
        },
        origine,
      );
    }
  }

  /** Retire un accès. On ne supprime ni son propre compte ni l'administrateur principal. */
  async supprimer(login: string, acteur: Compte, origine: ContexteRequete): Promise<void> {
    if (login === acteur.identifiant) throw invalide(MESSAGES_COMPTES.soiMeme, 'self');
    const cible = await this.prisma.utilisateur.findUnique({ where: { identifiant: login } });
    // un compte inconnu : rien à faire, et pas d'erreur (comme en v1)
    if (!cible) return;
    if (cible.principal) throw invalide(MESSAGES_COMPTES.principal, 'principal');
    await this.prisma.$transaction(async (tx) => {
      if (cible.role === 'SUPERADMIN') await garderUnSuper(tx, cible.id);
      // (déjà retiré par quelqu'un d'autre au même instant : rien de plus à faire)
      await tx.utilisateur.deleteMany({ where: { id: cible.id } });
      if (cible.role === 'COMPTABLE') await rouvrirSansComptable(tx);
    });
    await this.journal.noter(
      {
        type: 'compte',
        motif: 'accès retiré',
        identifiant: login,
        utilisateurId: cible.id,
        details: { par: acteur.identifiant },
      },
      origine,
    );
  }
}
