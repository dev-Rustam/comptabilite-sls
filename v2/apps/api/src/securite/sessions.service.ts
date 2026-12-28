import { type Droits, MAXIMUM_CABINET, lireDroits, plafonner } from '@compta/engine';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { nomDuCompte } from '../cabinet/rattachement';
import { type Compte, estAdministrateur, estSuper } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { empreinte, nouveauJeton } from './secrets';

/** Durée d'une session : 30 jours, comme en v1. */
export const JOURS_SESSION = 30;
const DUREE_SESSION = JOURS_SESSION * 86_400_000;
/** La date « vue le » d'une session n'est réécrite qu'une fois toutes les 5 minutes. */
const PAS_VUE = 5 * 60_000;

export interface SessionOuverte {
  /** Le jeton à garder côté site : il n'est montré qu'une fois, la base n'en garde que l'empreinte. */
  jeton: string;
  expire: string;
}

const ACCES = {
  societeId: true,
  droits: true,
  bloqueLe: true,
  donneParId: true,
  donnePar: {
    select: {
      droits: true,
      bloqueLe: true,
      utilisateur: { select: { nom: true, identifiant: true, role: true, bloqueLe: true } },
    },
  },
} satisfies Prisma.AccesSocieteSelect;

/**
 * Les sociétés qu'un compte ouvre, et avec quelles autorisations. Un accès donné par un autre compte
 * ne vaut que tant que celui-ci ouvre lui-même la société, et ne va jamais plus loin que le sien.
 */
export function accesOuverts(u: {
  role: Compte['role'];
  droits: Prisma.JsonValue;
  acces: Prisma.AccesSocieteGetPayload<{ select: typeof ACCES }>[];
}): Pick<Compte, 'droits' | 'donnePar'> & { societes: string[] } {
  const collaborateur = u.role === 'COLLABORATEUR';
  const droits: Record<string, Droits> = {};
  const donnePar: Record<string, string> = {};
  const societes: string[] = [];
  for (const a of u.acces) {
    if (a.bloqueLe) continue;
    if (a.donneParId || collaborateur) {
      const p = a.donnePar;
      const attendu = collaborateur ? 'COMPTABLE' : 'CLIENT';
      if (!p || p.bloqueLe || p.utilisateur.bloqueLe || p.utilisateur.role !== attendu) continue;
      donnePar[a.societeId] = nomDuCompte(p.utilisateur);
      droits[a.societeId] = collaborateur
        ? lireDroits(u.droits, MAXIMUM_CABINET)
        : plafonner(lireDroits(a.droits), p.droits === null ? null : lireDroits(p.droits));
    } else if (u.role === 'CLIENT' && a.droits !== null) {
      // un comptable et un administrateur ouvrent tout ; un client, ce que son comptable a choisi
      droits[a.societeId] = lireDroits(a.droits);
    }
    societes.push(a.societeId);
  }
  return { societes: societes.sort(), droits, donnePar };
}

/**
 * Sessions ouvertes. Chaque requête relit sa session en base : une session
 * fermée, expirée ou révoquée est refusée tout de suite.
 */
@Injectable()
export class Sessions {
  constructor(private readonly prisma: PrismaService) {}

  async ouvrir(
    utilisateur: { id: string; generation: number },
    origine: { ip: string; agent: string },
  ): Promise<SessionOuverte> {
    const jeton = nouveauJeton();
    const expireLe = new Date(Date.now() + DUREE_SESSION);
    await this.prisma.session.create({
      data: {
        jeton: empreinte(jeton),
        utilisateurId: utilisateur.id,
        generation: utilisateur.generation,
        expireLe,
        ip: origine.ip,
        agent: origine.agent,
      },
    });
    return { jeton, expire: expireLe.toISOString() };
  }

  /** Le compte d'une session valide, ou `null` (jeton inconnu, session expirée ou révoquée, compte bloqué). */
  async lire(jeton: string): Promise<{ compte: Compte; sessionId: string } | null> {
    if (!jeton || jeton.length > 200) return null;
    const s = await this.prisma.session.findUnique({
      where: { jeton: empreinte(jeton) },
      include: {
        utilisateur: { include: { acces: { select: ACCES } } },
      },
    });
    if (!s) return null;
    const maintenant = Date.now();
    if (
      s.expireLe.getTime() <= maintenant ||
      s.generation !== s.utilisateur.generation ||
      s.utilisateur.bloqueLe
    ) {
      await this.prisma.session.deleteMany({ where: { id: s.id } });
      return null;
    }
    if (maintenant - s.vueLe.getTime() > PAS_VUE) {
      await this.prisma.session.updateMany({
        where: { id: s.id },
        data: { vueLe: new Date(maintenant) },
      });
    }
    const u = s.utilisateur;
    const { societes, droits, donnePar } = accesOuverts(u);
    return {
      sessionId: s.id,
      compte: {
        id: u.id,
        identifiant: u.identifiant,
        nom: u.nom,
        role: u.role,
        principal: u.principal,
        lecture: estAdministrateur(u) ? false : u.lecture,
        societes: estSuper(u) ? null : societes,
        droits,
        donnePar,
      },
    };
  }

  async fermer(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  /**
   * Révoque les sessions d'un compte : toutes, ou toutes sauf celle qu'on
   * garde (« déconnecter tous mes autres appareils »).
   *
   * Le compteur de révocation du compte augmente : même une session restée en
   * base par erreur serait refusée.
   */
  async revoquer(utilisateurId: string, garder?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const u = await tx.utilisateur.update({
        where: { id: utilisateurId },
        data: { generation: { increment: 1 } },
        select: { generation: true },
      });
      await tx.session.deleteMany({
        where: { utilisateurId, ...(garder ? { id: { not: garder } } : {}) },
      });
      if (garder) {
        await tx.session.updateMany({
          where: { id: garder, utilisateurId },
          data: { generation: u.generation },
        });
      }
    });
  }

  /** Efface les sessions expirées ; rend le nombre de sessions effacées. */
  async purger(maintenant = new Date()): Promise<number> {
    return (await this.prisma.session.deleteMany({ where: { expireLe: { lt: maintenant } } }))
      .count;
  }
}
