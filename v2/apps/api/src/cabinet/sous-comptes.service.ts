import { MAXIMUM_CLIENT, type Droits, lireDroits, plafonner } from '@compta/engine';
import { Injectable } from '@nestjs/common';
import { interdit, introuvable, invalide } from '../commun/erreurs';
import { type Compte, type ContexteRequete, droitsSur } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { AutorisationsService, nomDroits } from './autorisations.service';
import { InvitationsService, type VueInvitation, vueInvitation } from './invitations.service';

/** Garde-fou contre un client qui créerait des comptes sans fin. */
export const SOUS_COMPTES_MAX = 20;

export const MESSAGES_SOUS_COMPTES = {
  principal: 'Seul le compte principal de la société gère les comptes de son équipe.',
  trop: `${SOUS_COMPTES_MAX} comptes au maximum par société, invitations comprises.`,
  compte: 'Ce compte ne fait pas partie de ton équipe.',
} as const;

export interface SousCompte {
  id: string;
  login: string;
  nom: string;
  derniere: string;
  bloque: boolean;
  droits: Droits;
}

export interface SousComptes {
  comptes: SousCompte[];
  invitations: (VueInvitation & { droits: Droits })[];
  /** Le plus que la personne connectée peut donner : ce qu'elle ouvre elle-même. */
  plafond: Droits;
}

/**
 * Les gens de l'entreprise d'un client : associé, assistante, vendeur. Le client les invite et
 * choisit ce qu'ils ouvrent, sans dépasser ce qu'il ouvre lui-même. Si son comptable lui retire un
 * onglet, ils le perdent aussi (voir `accesOuverts`).
 */
@Injectable()
export class SousComptesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly invitations: InvitationsService,
    private readonly autorisations: AutorisationsService,
    private readonly journal: Journal,
  ) {}

  /** Le plafond du compte, s'il est bien un compte principal de la société. */
  plafond(societeId: string, compte: Compte): Droits {
    if (compte.role !== 'CLIENT' || compte.donnePar[societeId])
      throw interdit(MESSAGES_SOUS_COMPTES.principal);
    return plafonner(MAXIMUM_CLIENT, droitsSur(compte, societeId));
  }

  private readonly enAttente = (societeId: string, compte: Compte) => ({
    societeId,
    donneParId: compte.id,
    ...this.invitations.enAttente(),
  });

  async lire(societeId: string, compte: Compte): Promise<SousComptes> {
    const plafond = this.plafond(societeId, compte);
    const [acces, attente] = await Promise.all([
      this.prisma.accesSociete.findMany({
        where: { societeId, donneParId: compte.id },
        select: {
          droits: true,
          bloqueLe: true,
          utilisateur: {
            select: { id: true, identifiant: true, nom: true, derniereConnexion: true },
          },
        },
      }),
      this.prisma.invitation.findMany({
        where: this.enAttente(societeId, compte),
        orderBy: { creeLe: 'desc' },
      }),
    ]);
    return {
      comptes: acces
        .map(({ utilisateur: u, droits, bloqueLe }) => ({
          id: u.id,
          login: u.identifiant,
          nom: u.nom,
          derniere: u.derniereConnexion?.toISOString() ?? '',
          bloque: !!bloqueLe,
          droits: plafonner(lireDroits(droits), plafond),
        }))
        .sort((a, b) => a.login.localeCompare(b.login)),
      invitations: attente.map((i) => ({
        ...vueInvitation(i),
        droits: plafonner(lireDroits(i.droits), plafond),
      })),
      plafond,
    };
  }

  async inviter(
    societeId: string,
    nom: string,
    droits: Droits,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const plafond = this.plafond(societeId, compte);
    const [comptes, attente] = await Promise.all([
      this.prisma.accesSociete.count({ where: { societeId, donneParId: compte.id } }),
      this.prisma.invitation.count({ where: this.enAttente(societeId, compte) }),
    ]);
    if (comptes + attente >= SOUS_COMPTES_MAX) throw invalide(MESSAGES_SOUS_COMPTES.trop, 'limit');
    return this.invitations.creer(
      { role: 'CLIENT', donneParId: compte.id, societeId, droits: plafonner(droits, plafond) },
      nom,
      compte,
      origine,
    );
  }

  arreter(societeId: string, id: string, compte: Compte, origine: ContexteRequete): Promise<void> {
    this.plafond(societeId, compte);
    return this.invitations.arreter(id, { societeId, donneParId: compte.id }, compte, origine);
  }

  /** Change ce qu'un sous-compte ouvre, ou le bloque. Ce qui manque ne change pas. */
  async changer(
    societeId: string,
    utilisateurId: string,
    { droits, bloque }: { droits?: Droits | undefined; bloque?: boolean | undefined },
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const plafond = this.plafond(societeId, compte);
    const acces = await this.prisma.accesSociete.findFirst({
      where: { societeId, utilisateurId, donneParId: compte.id },
      select: { droits: true, utilisateur: { select: { identifiant: true } } },
    });
    if (!acces) throw introuvable(MESSAGES_SOUS_COMPTES.compte);
    if (droits) {
      const avant = lireDroits(acces.droits);
      const apres = plafonner(droits, plafond);
      await this.prisma.accesSociete.updateMany({
        where: { societeId, utilisateurId, donneParId: compte.id },
        data: { droits: apres },
      });
      await this.journal.noter(
        {
          type: 'compte',
          motif: `autorisations du sous-compte : ${nomDroits(avant)} → ${nomDroits(apres)}`,
          identifiant: acces.utilisateur.identifiant,
          utilisateurId,
          societeId,
          details: { par: compte.identifiant, avant, apres },
        },
        origine,
      );
    }
    if (bloque !== undefined) {
      await this.autorisations.bloquer(
        societeId,
        utilisateurId,
        bloque,
        { donneParId: compte.id },
        compte,
        origine,
      );
    }
  }
}
