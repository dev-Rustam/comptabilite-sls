import { Injectable } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import { z } from 'zod';
import { invalide } from '../commun/erreurs';
import { type Compte, type ContexteRequete, roleV1 } from '../commun/requete';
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
} as const;

/** Un compte dans l'écran « Comptes et sociétés » (mêmes noms qu'en v1). */
export interface LigneCompte {
  login: string;
  nom: string;
  role: 'superadmin' | 'client' | 'comptable';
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

const ROLES: Record<string, Role> = { comptable: 'COMPTABLE', superadmin: 'SUPERADMIN' };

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
      role: roleV1(u.role),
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
   */
  async enregistrer(b: SaisieCompte, acteur: Compte, origine: ContexteRequete): Promise<void> {
    const login = texte(b.login).trim().toLowerCase();
    if (!IDENTIFIANT.test(login) || login === ADMIN) throw invalide(MESSAGES_COMPTES.identifiant);
    const ancien = await this.prisma.utilisateur.findUnique({
      where: { identifiant: login },
      include: { acces: { select: { societeId: true } } },
    });
    if (ancien?.principal) throw invalide(MESSAGES_COMPTES.identifiant);

    const motDePasse = texte(b.password);
    const role: Role = ROLES[texte(b.role)] ?? 'CLIENT';
    const nom = (b.nom == null ? (ancien?.nom ?? '') : texte(b.nom)).slice(0, 120);
    if ((!ancien || motDePasse) && motDePasse.length < 10)
      throw invalide(MESSAGES_COMPTES.motDePasse);
    if (motDePasse) {
      const refus = robustesse(motDePasse, { identifiant: login, nom });
      if (refus)
        throw invalide(refus === MESSAGES_MOT_DE_PASSE.court ? MESSAGES_COMPTES.motDePasse : refus);
    }
    const demandees = Array.isArray(b.societes)
      ? b.societes.filter((s) => typeof s === 'string')
      : [];
    const societes = (
      await this.prisma.societe.findMany({ where: { id: { in: demandees } }, select: { id: true } })
    ).map((s) => s.id);
    const lecture = role === 'SUPERADMIN' ? false : b.lecture === true;
    const hachage = motDePasse ? await hacher(motDePasse) : undefined;

    const donnees = { nom, role, lecture, ...(hachage ? { motDePasse: hachage } : {}) };
    let utilisateurId: string;
    try {
      utilisateurId = await this.prisma.$transaction(async (tx) => {
        const u = ancien
          ? await tx.utilisateur.update({ where: { id: ancien.id }, data: donnees })
          : await tx.utilisateur.create({
              data: { ...donnees, identifiant: login, motDePasse: hachage ?? '' },
            });
        await tx.accesSociete.deleteMany({
          where: { utilisateurId: u.id, societeId: { notIn: societes } },
        });
        await tx.accesSociete.createMany({
          data: societes.map((societeId) => ({ utilisateurId: u.id, societeId })),
          skipDuplicates: true,
        });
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
          roleChange ? `rôle : ${roleV1(ancien.role)} → ${roleV1(role)}` : '',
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
          details: { par: acteur.identifiant, role: roleV1(role), lecture, societes },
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
    await this.prisma.utilisateur.delete({ where: { id: cible.id } });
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
