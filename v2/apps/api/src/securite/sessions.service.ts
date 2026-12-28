import { lireDroits } from '@compta/engine';
import { Injectable } from '@nestjs/common';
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

  /** Le compte d'une session valide, ou `null` (jeton inconnu, session expirée ou révoquée). */
  async lire(jeton: string): Promise<{ compte: Compte; sessionId: string } | null> {
    if (!jeton || jeton.length > 200) return null;
    const s = await this.prisma.session.findUnique({
      where: { jeton: empreinte(jeton) },
      include: {
        utilisateur: { include: { acces: { select: { societeId: true, droits: true } } } },
      },
    });
    if (!s) return null;
    const maintenant = Date.now();
    if (s.expireLe.getTime() <= maintenant || s.generation !== s.utilisateur.generation) {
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
    return {
      sessionId: s.id,
      compte: {
        id: u.id,
        identifiant: u.identifiant,
        nom: u.nom,
        role: u.role,
        principal: u.principal,
        lecture: estAdministrateur(u) ? false : u.lecture,
        societes: estSuper(u) ? null : u.acces.map((a) => a.societeId).sort(),
        // seul un client est limité par son comptable
        droits:
          u.role === 'CLIENT'
            ? Object.fromEntries(
                u.acces
                  .filter((a) => a.droits !== null)
                  .map((a) => [a.societeId, lireDroits(a.droits)]),
              )
            : {},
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
