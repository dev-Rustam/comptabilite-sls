import { DROITS_DE_DEPART, type Droits, type DroitsAide } from '@compta/engine';
import { Injectable } from '@nestjs/common';
import type { Invitation, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AuthService, type schemaInscription } from '../auth/auth.service';
import { ErreurApi, MESSAGES, interdit, introuvable, invalide } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import { type Compte, type ContexteRequete, type NomRole, nomRole } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { LIMITES, Limites } from '../securite/limites.service';
import { empreinte, nouveauJeton } from '../securite/secrets';
import type { SessionOuverte } from '../securite/sessions.service';
import { SocietesService } from '../societes/societes.service';
import { nomDuCompte, ouvrirAuClient, rattacher, verrouillerSocietes } from './rattachement';

/** Une invitation marche sept jours, et une seule fois. */
export const INVITATION_JOURS = 7;
const UN_JOUR_MS = 24 * 3600e3;
const FORME_JETON = /^[A-Za-z0-9_-]{43}$/;

export const MESSAGES_INVITATION = {
  finie: 'Ce lien ne marche plus : demande-en un nouveau à la personne qui te l’a envoyé.',
  pourClient: 'Cette invitation est pour un client. Déconnecte-toi, puis crée un compte client.',
  pourComptable:
    'Cette invitation crée un compte comptable. Déconnecte-toi, puis crée-le avec une autre adresse e-mail.',
  pourCollaborateur:
    'Cette invitation crée un compte de collaborateur. Déconnecte-toi, puis crée-le avec une autre adresse e-mail.',
  pourAide:
    'Cette invitation crée un compte de l’équipe du super admin. Déconnecte-toi, puis crée-le avec une autre adresse e-mail.',
  choisir: 'Choisis la société à relier à ton comptable.',
  sousCompte: 'Seul le compte principal de la société peut choisir son comptable.',
  dejaOuverte: 'Tu ouvres déjà cette société avec ce compte.',
  bloque: 'Ton accès à cette société est bloqué. Demande qu’on te le débloque : rien n’est effacé.',
  dejaSuivie: (societe: string, comptable: string) =>
    `${societe} a déjà un comptable : ${comptable}. Pour en changer, demande à l’administrateur du logiciel.`,
} as const;

/** Une invitation en attente, vue par celui qui l'a créée : jamais le jeton, sauf à la création. */
export interface VueInvitation {
  id: string;
  /** À qui elle est destinée. */
  nom: string;
  creeLe: string;
  expireLe: string;
}

/** Ce que voit la personne invitée, avant d'avoir un compte. */
export interface AccueilInvitation {
  role: NomRole;
  /** Le nom écrit par celui qui invite. */
  nom: string;
  /** La personne qui invite ; vide pour l'invitation d'un comptable. */
  comptable: string;
  /** Invitation d'un client pour quelqu'un de son entreprise. */
  sousCompte: boolean;
  /** La société à ouvrir ; vide : la personne indique la sienne. */
  societe: string;
  expireLe: string;
}

type Ouverte = Invitation & {
  comptable: { nom: string; identifiant: string } | null;
  donnePar: { nom: string; identifiant: string } | null;
  societe: { nom: string | null; nomProvisoire: string | null } | null;
};

export const vueInvitation = (i: Invitation): VueInvitation => ({
  id: i.id,
  nom: i.nom,
  creeLe: i.creeLe.toISOString(),
  expireLe: i.expireLe.toISOString(),
});

const finie = (): ErreurApi => new ErreurApi(410, 'lien', MESSAGES_INVITATION.finie);

/**
 * Les liens d'invitation. Un super administrateur invite un comptable ou quelqu'un de son équipe, un comptable invite ses
 * clients et ses collaborateurs, un client invite les gens de son entreprise. La personne choisit
 * elle-même son mot de passe : personne d'autre ne le connaît.
 *
 * Le jeton est tiré au hasard (256 bits), seule son empreinte est gardée. Le lien s'éteint au bout
 * de sept jours, quand on l'arrête, dès qu'il a servi, ou quand la personne qui l'a créé n'ouvre
 * plus elle-même la société.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly societes: SocietesService,
    private readonly limites: Limites,
    private readonly journal: Journal,
    private readonly horloge: Horloge,
  ) {}

  /** Les invitations qui peuvent encore servir. */
  enAttente(): Prisma.InvitationWhereInput {
    return { arreteLe: null, utiliseLe: null, expireLe: { gt: this.horloge.maintenant() } };
  }

  // ───────────── côté comptable ou super administrateur ─────────────

  async creer(
    pour:
      | { role: 'CLIENT'; comptableId: string; societeId: string | null }
      | { role: 'CLIENT'; donneParId: string; societeId: string; droits: Droits }
      | { role: 'COLLABORATEUR'; comptableId: string; droits: Droits }
      | { role: 'COMPTABLE' }
      | { role: 'AIDE'; droits: DroitsAide },
    nom: string,
    acteur: Compte,
    origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const maintenant = this.horloge.maintenant();
    const jeton = nouveauJeton();
    const i = await this.prisma.invitation.create({
      data: {
        ...pour,
        empreinte: empreinte(jeton),
        nom: nom.trim().slice(0, 120),
        creePar: acteur.identifiant,
        creeLe: maintenant,
        expireLe: new Date(maintenant.getTime() + INVITATION_JOURS * UN_JOUR_MS),
      },
    });
    await this.noter(`invitation créée (${nomRole(i.role)})`, i, acteur, origine);
    return { ...vueInvitation(i), jeton };
  }

  /** Les invitations de comptables en attente (super administrateurs). */
  async deComptables(): Promise<VueInvitation[]> {
    const L = await this.prisma.invitation.findMany({
      where: { role: 'COMPTABLE', ...this.enAttente() },
      orderBy: { creeLe: 'desc' },
    });
    return L.map(vueInvitation);
  }

  /** @param parmi les invitations que cette personne a le droit d'arrêter */
  async arreter(
    id: string,
    parmi: Prisma.InvitationWhereInput,
    acteur: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const i = await this.prisma.invitation.findFirst({ where: { AND: [{ id }, parmi] } });
    if (!i) throw introuvable();
    const { count } = await this.prisma.invitation.updateMany({
      where: { id, arreteLe: null, utiliseLe: null },
      data: { arreteLe: this.horloge.maintenant() },
    });
    if (count) await this.noter('invitation arrêtée', i, acteur, origine);
  }

  private noter(
    motif: string,
    i: Invitation,
    par: { id: string; identifiant: string },
    origine: ContexteRequete,
  ): Promise<void> {
    return this.journal.noter(
      {
        type: 'invitation',
        motif,
        identifiant: par.identifiant,
        utilisateurId: par.id,
        ...(i.societeId ? { societeId: i.societeId } : {}),
        details: { invitation: i.id },
      },
      origine,
    );
  }

  // ───────────── côté personne invitée ─────────────

  /**
   * L'invitation d'un jeton, si elle marche encore. Fausse, expirée, arrêtée ou déjà utilisée :
   * même réponse, et l'adresse qui insiste est bloquée un moment.
   */
  private async ouverte(jeton: string, ip: string): Promise<Ouverte> {
    const essais = 'invitation:ip:' + ip;
    if (await this.limites.atteinte(essais, LIMITES.liensRates, LIMITES.fenetreLiensRates))
      throw new ErreurApi(429, 'rate', MESSAGES.tropDEssais, { 'Retry-After': '900' });
    const i = FORME_JETON.test(jeton)
      ? await this.prisma.invitation.findFirst({
          where: { empreinte: empreinte(jeton), ...this.enAttente() },
          include: {
            comptable: { select: { nom: true, identifiant: true } },
            donnePar: { select: { nom: true, identifiant: true } },
            societe: { select: { nom: true, nomProvisoire: true } },
          },
        })
      : null;
    if (!i || !(await this.tientEncore(this.prisma, i))) {
      await this.limites.noter(essais, LIMITES.fenetreLiensRates);
      throw finie();
    }
    return i;
  }

  /** La personne qui a invité peut-elle toujours donner cet accès ? */
  private async tientEncore(
    client: PrismaService | Prisma.TransactionClient,
    i: Invitation,
  ): Promise<boolean> {
    if (i.role === 'COMPTABLE' || i.role === 'AIDE') return true;
    if (i.donneParId && i.societeId) {
      // un sous-compte : par le compte principal de la société, tant qu'il l'ouvre
      return (
        (await client.accesSociete.count({
          where: {
            societeId: i.societeId,
            utilisateurId: i.donneParId,
            donneParId: null,
            bloqueLe: null,
            utilisateur: { role: 'CLIENT', bloqueLe: null },
          },
        })) > 0
      );
    }
    if (!i.comptableId) return false;
    const comptable = await client.utilisateur.count({
      where: { id: i.comptableId, role: 'COMPTABLE', bloqueLe: null },
    });
    if (!comptable || !i.societeId) return comptable > 0;
    return (
      (await client.rattachement.count({
        where: { societeId: i.societeId, comptableId: i.comptableId },
      })) > 0
    );
  }

  async accueil(jeton: string, ip: string): Promise<AccueilInvitation> {
    const i = await this.ouverte(jeton, ip);
    return {
      role: nomRole(i.role),
      nom: i.nom,
      comptable: i.comptable || i.donnePar ? nomDuCompte((i.comptable ?? i.donnePar)!) : '',
      sousCompte: !!i.donneParId,
      societe: this.nomSociete(i),
      expireLe: i.expireLe.toISOString(),
    };
  }

  private nomSociete(i: Ouverte): string {
    return i.societe ? i.societe.nom || i.societe.nomProvisoire || 'Société sans nom' : '';
  }

  /** Une invitation ne sert qu'une fois, même si deux demandes arrivent ensemble. */
  private async consommer(
    tx: Prisma.TransactionClient,
    i: Invitation,
    identifiant: string,
  ): Promise<void> {
    const { count } = await tx.invitation.updateMany({
      where: { id: i.id, ...this.enAttente() },
      data: { utiliseLe: this.horloge.maintenant(), utilisePar: identifiant },
    });
    if (!count) throw finie();
    if (i.societeId) await verrouillerSocietes(tx, [i.societeId]);
    if (!(await this.tientEncore(tx, i))) throw finie();
  }

  /** Crée le compte de la personne invitée et l'ouvre sur sa société. */
  async creerCompte(
    jeton: string,
    saisie: z.infer<typeof schemaInscription>,
    origine: ContexteRequete,
  ): Promise<SessionOuverte & { societe: string }> {
    const i = await this.ouverte(jeton, origine.ip);
    const client = i.role === 'CLIENT';
    const avecSociete = client && !i.societeId;
    const r = await this.auth.creerCompte(
      avecSociete ? saisie : { ...saisie, societe: this.nomSociete(i), siret: '' },
      {
        role: i.role,
        avecSociete,
        relier: async (tx, u, { societe, siret }) => {
          await this.consommer(tx, i, u.identifiant);
          if (i.role === 'COLLABORATEUR' || i.role === 'AIDE') {
            await tx.utilisateur.update({
              where: { id: u.id },
              data: { cabinetId: i.comptableId, droits: i.droits ?? {} },
            });
          }
          if (!client) return '';
          if (i.donneParId && i.societeId) {
            await this.ouvrirSousCompte(tx, u.id, i);
            return i.societeId;
          }
          const societeId =
            i.societeId ?? (await this.societes.creer(societe, { nom: societe, siret }, tx));
          if (!i.societeId)
            await rattacher(tx, i.comptableId ?? '', [societeId], MESSAGES_INVITATION.dejaSuivie);
          await ouvrirAuClient(tx, u.id, [societeId]);
          return societeId;
        },
        motif: (societe) =>
          client
            ? `${i.donneParId ? 'sous-compte' : 'compte'} créé sur invitation de ${i.creePar} (${societe})`
            : `compte ${nomRole(i.role)} créé sur invitation de ${i.creePar}`,
      },
      origine,
    );
    return r;
  }

  /** Ouvre la société à quelqu'un de l'entreprise, avec ce que le client a choisi pour lui. */
  private async ouvrirSousCompte(
    tx: Prisma.TransactionClient,
    utilisateurId: string,
    i: Invitation,
  ): Promise<void> {
    const { count } = await tx.accesSociete.createMany({
      data: [
        {
          utilisateurId,
          societeId: i.societeId ?? '',
          donneParId: i.donneParId,
          droits: i.droits ?? {},
        },
      ],
      skipDuplicates: true,
    });
    if (!count) throw invalide(MESSAGES_INVITATION.dejaOuverte, 'deja');
  }

  /**
   * Se sert de l'invitation avec le compte déjà connecté. Si elle ne vise aucune société, la
   * personne choisit laquelle de ses sociétés elle relie à ce comptable.
   */
  async accepter(
    jeton: string,
    choisie: string,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<{ societe: string }> {
    const i = await this.ouverte(jeton, origine.ip);
    if (i.role === 'COLLABORATEUR') throw invalide(MESSAGES_INVITATION.pourCollaborateur, 'role');
    if (i.role === 'AIDE') throw invalide(MESSAGES_INVITATION.pourAide, 'role');
    if (i.role !== 'CLIENT') throw invalide(MESSAGES_INVITATION.pourComptable, 'role');
    if (compte.role !== 'CLIENT') throw invalide(MESSAGES_INVITATION.pourClient, 'role');
    const societeId = i.societeId ?? choisie;
    if (!i.societeId && !(compte.societes ?? []).includes(societeId))
      throw invalide(MESSAGES_INVITATION.choisir, 'societe');
    if (!i.societeId && compte.donnePar[societeId])
      throw interdit(MESSAGES_INVITATION.sousCompte, 'societe');
    await this.prisma.$transaction(async (tx) => {
      await this.consommer(tx, i, compte.identifiant);
      // une invitation envoyée avant ne sert pas à contourner un blocage
      const bloque = await tx.accesSociete.count({
        where: { utilisateurId: compte.id, societeId, bloqueLe: { not: null } },
      });
      if (bloque) throw interdit(MESSAGES_INVITATION.bloque, 'bloque');
      if (i.donneParId) {
        await this.ouvrirSousCompte(tx, compte.id, i);
      } else if (i.societeId) {
        // invité par le comptable, un sous-compte devient un compte principal de la société
        await tx.accesSociete.updateMany({
          where: { utilisateurId: compte.id, societeId, donneParId: { not: null } },
          data: { donneParId: null, droits: DROITS_DE_DEPART },
        });
        await ouvrirAuClient(tx, compte.id, [societeId]);
      } else {
        await rattacher(tx, i.comptableId ?? '', [societeId], MESSAGES_INVITATION.dejaSuivie);
      }
    });
    await this.noter(
      i.societeId
        ? `invitation de ${i.creePar} acceptée`
        : `société reliée au comptable ${i.creePar}`,
      { ...i, societeId },
      compte,
      origine,
    );
    return { societe: societeId };
  }

  /** Efface les invitations finies depuis un mois ; rend leur nombre. */
  async purger(maintenant: Date): Promise<number> {
    const limite = new Date(maintenant.getTime() - 30 * UN_JOUR_MS);
    return (await this.prisma.invitation.deleteMany({ where: { expireLe: { lt: limite } } })).count;
  }
}
