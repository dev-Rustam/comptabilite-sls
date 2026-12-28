import { MAXIMUM_CABINET, type Droits, lireDroits } from '@compta/engine';
import { Injectable } from '@nestjs/common';
import { invalide, introuvable } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { InvitationsService, type VueInvitation, vueInvitation } from './invitations.service';

/** Garde-fou contre un cabinet qui créerait des comptes sans fin. */
export const EQUIPE_MAX = 50;

export const MESSAGES_EQUIPE = {
  trop: `${EQUIPE_MAX} collaborateurs au maximum, invitations comprises.`,
  membre: 'Ce compte ne fait pas partie de ton équipe.',
  client: 'Tu ne peux confier que tes propres clients.',
} as const;

/** Un collaborateur, vu par son comptable. */
export interface Collaborateur {
  id: string;
  login: string;
  nom: string;
  derniere: string;
  bloque: boolean;
  /** Ce qu'il peut faire, le même chez tous les clients qui lui sont confiés. */
  droits: Droits;
  /** Les clients qui lui sont confiés. */
  clients: string[];
}

export interface Equipe {
  membres: Collaborateur[];
  /** Les invitations pas encore utilisées, avec ce qu'elles ouvriront. */
  invitations: (VueInvitation & { droits: Droits })[];
}

/** Ce que le comptable change chez un collaborateur ; ce qui manque ne change pas. */
export interface ChangementMembre {
  droits?: Droits | undefined;
  clients?: string[] | undefined;
  bloque?: boolean | undefined;
}

/**
 * Les collaborateurs d'un comptable. Un nouveau ne voit aucun client : le comptable les lui confie
 * un par un. L'accès confié finit avec celui du comptable (clé étrangère de la base).
 */
@Injectable()
export class EquipeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly invitations: InvitationsService,
    private readonly journal: Journal,
  ) {}

  private readonly dansLEquipe = (compte: Compte) =>
    ({ cabinetId: compte.id, role: 'COLLABORATEUR' }) as const;
  private readonly enAttente = (compte: Compte) => ({
    comptableId: compte.id,
    role: 'COLLABORATEUR' as const,
    ...this.invitations.enAttente(),
  });

  async lire(compte: Compte): Promise<Equipe> {
    const [membres, attente] = await Promise.all([
      this.prisma.utilisateur.findMany({
        where: this.dansLEquipe(compte),
        select: {
          id: true,
          identifiant: true,
          nom: true,
          derniereConnexion: true,
          bloqueLe: true,
          droits: true,
          acces: { where: { donneParId: compte.id }, select: { societeId: true } },
        },
      }),
      this.prisma.invitation.findMany({
        where: this.enAttente(compte),
        orderBy: { creeLe: 'desc' },
      }),
    ]);
    return {
      membres: membres
        .map((u) => ({
          id: u.id,
          login: u.identifiant,
          nom: u.nom,
          derniere: u.derniereConnexion?.toISOString() ?? '',
          bloque: !!u.bloqueLe,
          droits: lireDroits(u.droits, MAXIMUM_CABINET),
          clients: u.acces.map((a) => a.societeId).sort(),
        }))
        .sort(
          (a, b) =>
            (a.nom || a.login).localeCompare(b.nom || b.login, 'fr') || a.id.localeCompare(b.id),
        ),
      invitations: attente.map((i) => ({
        ...vueInvitation(i),
        droits: lireDroits(i.droits, MAXIMUM_CABINET),
      })),
    };
  }

  async inviter(
    nom: string,
    droits: Droits,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const [membres, attente] = await Promise.all([
      this.prisma.utilisateur.count({ where: this.dansLEquipe(compte) }),
      this.prisma.invitation.count({ where: this.enAttente(compte) }),
    ]);
    if (membres + attente >= EQUIPE_MAX) throw invalide(MESSAGES_EQUIPE.trop, 'limit');
    return this.invitations.creer(
      { role: 'COLLABORATEUR', comptableId: compte.id, droits },
      nom,
      compte,
      origine,
    );
  }

  /** Change ce qu'un collaborateur peut faire, les clients qui lui sont confiés, ou le bloque. */
  async changer(
    id: string,
    { droits, clients, bloque }: ChangementMembre,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const membre = await this.prisma.utilisateur.findFirst({
      where: { id, ...this.dansLEquipe(compte) },
      select: {
        identifiant: true,
        bloqueLe: true,
        droits: true,
        acces: { select: { societeId: true } },
      },
    });
    if (!membre) throw introuvable(MESSAGES_EQUIPE.membre);
    if (clients?.some((s) => !(compte.societes ?? []).includes(s)))
      throw invalide(MESSAGES_EQUIPE.client, 'client');
    const avant = membre.acces.map((a) => a.societeId);
    const confies = clients?.filter((s) => !avant.includes(s)) ?? [];
    const repris = clients ? avant.filter((s) => !clients.includes(s)) : [];
    const change = bloque !== undefined && bloque !== !!membre.bloqueLe;
    await this.prisma.$transaction([
      this.prisma.utilisateur.update({
        where: { id },
        data: {
          ...(droits ? { droits } : {}),
          ...(change ? { bloqueLe: bloque ? new Date() : null } : {}),
        },
      }),
      this.prisma.accesSociete.deleteMany({
        where: { utilisateurId: id, societeId: { in: repris } },
      }),
      this.prisma.accesSociete.createMany({
        data: confies.map((societeId) => ({
          utilisateurId: id,
          societeId,
          donneParId: compte.id,
        })),
        skipDuplicates: true,
      }),
    ]);
    const noter = (motif: string, plus: { societeId?: string; details?: object } = {}) =>
      this.journal.noter(
        {
          type: 'compte',
          motif,
          identifiant: membre.identifiant,
          utilisateurId: id,
          ...(plus.societeId ? { societeId: plus.societeId } : {}),
          details: { par: compte.identifiant, ...plus.details },
        },
        origine,
      );
    if (change) await noter(bloque ? 'collaborateur bloqué' : 'collaborateur débloqué');
    if (droits)
      await noter('autorisations du collaborateur changées', {
        details: { avant: lireDroits(membre.droits, MAXIMUM_CABINET), apres: droits },
      });
    for (const societeId of confies) await noter('client confié au collaborateur', { societeId });
    for (const societeId of repris) await noter('client repris au collaborateur', { societeId });
  }
}
