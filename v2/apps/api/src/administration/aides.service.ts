import { type DroitsAide, lireDroitsAide } from '@compta/engine';
import { Injectable } from '@nestjs/common';
import {
  InvitationsService,
  type VueInvitation,
  vueInvitation,
} from '../cabinet/invitations.service';
import { introuvable, invalide } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';

/** Garde-fou, invitations comprises. */
export const AIDES_MAX = 50;

export const MESSAGES_AIDES = {
  trop: `${AIDES_MAX} personnes au maximum, invitations comprises.`,
  personne: 'Ce compte ne fait pas partie de ton équipe.',
} as const;

/** Une personne de l'équipe du super administrateur. */
export interface Aide {
  id: string;
  login: string;
  nom: string;
  derniere: string;
  bloque: boolean;
  droits: DroitsAide;
}

export interface EquipeSuper {
  membres: Aide[];
  /** Les invitations pas encore utilisées, avec ce qu'elles permettront. */
  invitations: (VueInvitation & { droits: DroitsAide })[];
}

/** L'équipe du super administrateur : elle l'aide, avec les seuls gestes qu'il lui confie. */
@Injectable()
export class AidesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly invitations: InvitationsService,
    private readonly journal: Journal,
  ) {}

  async lire(): Promise<EquipeSuper> {
    const [membres, attente] = await Promise.all([
      this.prisma.utilisateur.findMany({
        where: { role: 'AIDE' },
        select: {
          id: true,
          identifiant: true,
          nom: true,
          derniereConnexion: true,
          bloqueLe: true,
          droits: true,
        },
        orderBy: [{ nom: 'asc' }, { identifiant: 'asc' }],
      }),
      this.prisma.invitation.findMany({
        where: { role: 'AIDE', ...this.invitations.enAttente() },
        orderBy: { creeLe: 'desc' },
      }),
    ]);
    return {
      membres: membres.map((u) => ({
        id: u.id,
        login: u.identifiant,
        nom: u.nom,
        derniere: u.derniereConnexion?.toISOString() ?? '',
        bloque: !!u.bloqueLe,
        droits: lireDroitsAide(u.droits),
      })),
      invitations: attente.map((i) => ({ ...vueInvitation(i), droits: lireDroitsAide(i.droits) })),
    };
  }

  async inviter(
    nom: string,
    droits: DroitsAide,
    acteur: Compte,
    origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const [membres, attente] = await Promise.all([
      this.prisma.utilisateur.count({ where: { role: 'AIDE' } }),
      this.prisma.invitation.count({ where: { role: 'AIDE', ...this.invitations.enAttente() } }),
    ]);
    if (membres + attente >= AIDES_MAX) throw invalide(MESSAGES_AIDES.trop, 'limit');
    return this.invitations.creer({ role: 'AIDE', droits }, nom, acteur, origine);
  }

  /** Change les gestes confiés à une personne. Ses écrans ouverts suivent tout de suite. */
  async changer(
    id: string,
    droits: DroitsAide,
    acteur: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const u = await this.prisma.utilisateur.findFirst({
      where: { id, role: 'AIDE' },
      select: { identifiant: true, droits: true },
    });
    if (!u) throw introuvable(MESSAGES_AIDES.personne);
    await this.prisma.utilisateur.update({ where: { id }, data: { droits } });
    await this.journal.noter(
      {
        type: 'compte',
        motif: 'droits changés dans l’équipe du super admin',
        identifiant: u.identifiant,
        utilisateurId: id,
        details: { par: acteur.identifiant, avant: lireDroitsAide(u.droits), apres: droits },
      },
      origine,
    );
  }
}
