import {
  type StatutSupport,
  extraitSupport,
  lirePage,
  messageAbsence,
  phraseHoraires,
  supportOuvert,
} from '@compta/engine';
import { Injectable, type MessageEvent } from '@nestjs/common';
import { Prisma, type StatutSupport as StatutEnBase } from '@prisma/client';
import type { Observable } from 'rxjs';
import { nomDuCompte, nomPublic } from '../cabinet/rattachement';
import { ErreurApi, interdit, introuvable, invalide } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import {
  type Compte,
  ID_SOCIETE,
  type NomRole,
  estAide,
  estSuper,
  nomRole,
  peutVoir,
} from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { LIMITES, Limites } from '../securite/limites.service';
import { AvisService } from './avis.service';
import { DirectService } from './direct.service';
import { type JointVu, JointsService } from './joints.service';
import { MESSAGES_SUPPORT } from './messages';
import { ReglagesSupportService } from './reglages.service';

const EN_CLAIR = {
  A_TRAITER: 'a_traiter',
  EN_COURS: 'en_cours',
  REGLEE: 'reglee',
} as const satisfies Record<StatutEnBase, StatutSupport>;
const EN_BASE = {
  a_traiter: 'A_TRAITER',
  en_cours: 'EN_COURS',
  reglee: 'REGLEE',
} as const satisfies Record<StatutSupport, StatutEnBase>;

/** Une conversation n'affiche que ses derniers messages, et une liste ses premières conversations. */
export const MESSAGES_AFFICHES = 300;
export const CONVERSATIONS_AFFICHEES = 100;
/** Une seule réponse automatique par demi-journée d'absence. */
const REPOS_ABSENCE_MS = 12 * 3600e3;

export interface MessageVu {
  id: string;
  duSupport: boolean;
  automatique: boolean;
  /** Qui l'a écrit ; vide quand il n'y a pas de nom à montrer. */
  nom: string;
  texte: string;
  creeLe: string;
  joint: JointVu | null;
}

/** Une conversation telle que la voit celui qui a posé la question. */
export interface ConversationVue {
  id: string;
  statut: StatutSupport;
  messages: MessageVu[];
}

export interface LigneConversation {
  id: string;
  statut: StatutSupport;
  extrait: string;
  dernierLe: string;
  /** Réponses pas encore lues. */
  nonLus: number;
}

/** Ce que montre « Aide » à l'ouverture. */
export interface AccueilSupport {
  ouvert: boolean;
  /** « du lundi au vendredi, de 9 h à 18 h ». */
  horaires: string;
  conversations: LigneConversation[];
}

/** Le petit chiffre à côté de « Aide » ou de « Support », et ce qui vient d'arriver. */
export interface NouveauSupport {
  nombre: number;
  /** Le dernier message pas encore lu ; `null` : tout a été lu. */
  dernier: {
    conversation: string;
    /** Qui l'a écrit ; vide quand il n'y a pas de nom à montrer. */
    nom: string;
    extrait: string;
    creeLe: string;
  } | null;
}

interface Personne {
  id: string;
  nom: string;
}

/** Une ligne de l'onglet « Support ». */
export interface LigneSupport {
  id: string;
  statut: StatutSupport;
  extrait: string;
  dernierLe: string;
  /** Depuis quand la personne attend ; vide : elle n'attend rien. */
  attendLe: string;
  auteur: Personne & { role: NomRole };
  societe: Personne | null;
  prisPar: (Personne & { moi: boolean }) | null;
}

export interface ConversationDuSupport extends ConversationVue, LigneSupport {
  /** L'adresse de la page où était la personne ; vide si on ne la connaît pas. */
  page: string;
  auteur: LigneSupport['auteur'] & { login: string };
}

export interface ListeSupport {
  /** Combien de conversations dans chaque état. */
  nombres: Record<StatutSupport, number>;
  conversations: LigneSupport[];
}

/** Ce qu'on écrit : un texte, une capture, ou les deux. */
export interface Saisie {
  texte: string;
  joint?: string;
}

/** `message` : le dernier message que la personne avait sous les yeux en cliquant. */
export type GesteSupport =
  | { geste: 'prendre'; depuis: string | null }
  | { geste: 'regler'; message: string }
  | { geste: 'rouvrir' };

const PERSONNE = {
  select: { id: true, nom: true, identifiant: true, role: true, principal: true },
} as const;
const SOCIETE = { select: { id: true, nom: true, nomProvisoire: true } } as const;
const JOINT = { select: { id: true, nom: true, taille: true } } as const;
const DERNIER = {
  where: { automatique: false },
  orderBy: { creeLe: 'desc' },
  take: 1,
  select: { texte: true, joint: JOINT },
} as const;
const LIGNE = {
  auteur: PERSONNE,
  prisPar: PERSONNE,
  societe: SOCIETE,
  messages: DERNIER,
} satisfies Prisma.ConversationSupportInclude;

type EnLigne = Prisma.ConversationSupportGetPayload<{ include: typeof LIGNE }>;

const extraitDe = (c: { messages: { texte: string; joint: { nom: string } | null }[] }): string => {
  const dernier = c.messages[0];
  return extraitSupport(dernier?.texte ?? '') || (dernier?.joint?.nom ?? '');
};

function ligne(c: EnLigne, moi: Compte): LigneSupport {
  return {
    id: c.id,
    statut: EN_CLAIR[c.statut],
    extrait: extraitDe(c),
    dernierLe: c.dernierLe.toISOString(),
    attendLe: c.attendLe?.toISOString() ?? '',
    auteur: { id: c.auteur.id, nom: nomDuCompte(c.auteur), role: nomRole(c.auteur.role) },
    societe: c.societe && {
      id: c.societe.id,
      nom: c.societe.nom || c.societe.nomProvisoire || 'Société sans nom',
    },
    prisPar: c.prisPar && {
      id: c.prisPar.id,
      nom: nomDuCompte(c.prisPar),
      moi: c.prisPar.id === moi.id,
    },
  };
}

/** Ce qu'il faut d'un compte pour savoir comment l'appeler. */
interface Nommable {
  nom: string;
  identifiant: string;
  principal: boolean;
}

/** Une conversation verrouillée jusqu'à la fin de la transaction. */
interface Verrouillee {
  id: string;
  auteurId: string;
  prisParId: string | null;
  attendLe: Date | null;
  dernierLe: Date;
}

/**
 * Les conversations du support.
 *
 * Une question n'appartient qu'au compte qui la pose : ni son comptable, ni les autres comptes de sa
 * société ne la voient. En face, le super administrateur et ceux de son équipe à qui il l'a confié.
 */
@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly horloge: Horloge,
    private readonly limites: Limites,
    private readonly joints: JointsService,
    private readonly reglages: ReglagesSupportService,
    private readonly avis: AvisService,
    private readonly direct: DirectService,
  ) {}

  // ── du côté de la personne qui demande ──

  /** Le super administrateur et son équipe répondent : ils ne se posent pas de questions à eux-mêmes. */
  private demandeur(compte: Compte): void {
    if (estSuper(compte) || estAide(compte, 'lire'))
      throw interdit(MESSAGES_SUPPORT.repondsLaBas, 'support');
  }

  async accueil(compte: Compte): Promise<AccueilSupport> {
    this.demandeur(compte);
    const [conversations, attente, reglages] = await Promise.all([
      this.prisma.conversationSupport.findMany({
        where: { auteurId: compte.id },
        include: { messages: DERNIER },
        orderBy: { dernierLe: 'desc' },
        take: CONVERSATIONS_AFFICHEES,
      }),
      this.nonLus(compte.id),
      this.reglages.lire(),
    ]);
    return {
      ouvert: !reglages.absent && supportOuvert(reglages.horaires, this.horloge.maintenant()),
      horaires: phraseHoraires(reglages.horaires),
      conversations: conversations.map((c) => ({
        id: c.id,
        statut: EN_CLAIR[c.statut],
        extrait: extraitDe(c),
        dernierLe: c.dernierLe.toISOString(),
        nonLus: attente.get(c.id) ?? 0,
      })),
    };
  }

  /** Le petit chiffre sur « Aide » : les réponses pas encore lues. */
  async reponses(compte: Compte): Promise<NouveauSupport> {
    this.demandeur(compte);
    const [attente, [dernier]] = await Promise.all([
      this.nonLus(compte.id),
      this.prisma.$queryRaw<{ id: string }[]>`
        SELECT m."id"
        FROM "conversations_support" c
        JOIN "messages_support" m ON m."conversationId" = c."id"
        WHERE c."auteurId" = ${compte.id} AND m."duSupport" AND NOT m."automatique"
          AND (c."luAuteur" IS NULL OR m."creeLe" > c."luAuteur")
        ORDER BY m."creeLe" DESC
        LIMIT 1`,
    ]);
    return {
      nombre: [...attente.values()].reduce((s, n) => s + n, 0),
      dernier: await this.annonce(dernier?.id, nomPublic),
    };
  }

  /** De quoi annoncer un message : qui l'écrit, et ses premiers mots. */
  private async annonce(
    messageId: string | undefined,
    nommer: (u: Nommable) => string,
  ): Promise<NouveauSupport['dernier']> {
    if (!messageId) return null;
    const m = await this.prisma.messageSupport.findUnique({
      where: { id: messageId },
      include: { auteur: PERSONNE, joint: JOINT },
    });
    return (
      m && {
        conversation: m.conversationId,
        nom: m.auteur ? nommer(m.auteur) : '',
        extrait: extraitDe({ messages: [m] }),
        creeLe: m.creeLe.toISOString(),
      }
    );
  }

  /** La page « Aide » reste au courant des conversations de ce compte, et d'elles seules. */
  suivreLesMiennes(compte: Compte): Observable<MessageEvent> {
    this.demandeur(compte);
    return this.direct.suivre(compte.id, (auteurId) => auteurId === compte.id);
  }

  private async nonLus(auteurId: string): Promise<Map<string, number>> {
    const lignes = await this.prisma.$queryRaw<{ id: string; n: number }[]>`
      SELECT c."id", COUNT(*)::int AS n
      FROM "conversations_support" c
      JOIN "messages_support" m ON m."conversationId" = c."id"
      WHERE c."auteurId" = ${auteurId} AND m."duSupport" AND NOT m."automatique"
        AND (c."luAuteur" IS NULL OR m."creeLe" > c."luAuteur")
      GROUP BY c."id"`;
    return new Map(lignes.map((l) => [l.id, l.n]));
  }

  async lireLaMienne(id: string, compte: Compte): Promise<ConversationVue> {
    this.demandeur(compte);
    const c = await this.prisma.conversationSupport.findFirst({
      where: { id, auteurId: compte.id },
    });
    if (!c) throw introuvable(MESSAGES_SUPPORT.introuvable);
    // du support, on ne montre qu'un nom, jamais l'identifiant de connexion
    const messages = await this.messages(id, (u) => nomPublic(u));
    return { id, statut: EN_CLAIR[c.statut], messages };
  }

  private async messages(
    conversationId: string,
    nommer: (u: Nommable) => string,
  ): Promise<MessageVu[]> {
    const derniers = await this.prisma.messageSupport.findMany({
      where: { conversationId },
      include: { auteur: PERSONNE, joint: JOINT },
      orderBy: { creeLe: 'desc' },
      take: MESSAGES_AFFICHES,
    });
    return derniers.reverse().map((m) => ({
      id: m.id,
      duSupport: m.duSupport,
      automatique: m.automatique,
      nom: m.auteur ? nommer(m.auteur) : '',
      texte: m.texte,
      creeLe: m.creeLe.toISOString(),
      joint: m.joint,
    }));
  }

  private async limiter(cle: string, max: number): Promise<void> {
    if (await this.limites.atteinte(cle, max, LIMITES.fenetreSupport))
      throw new ErreurApi(429, 'rate', MESSAGES_SUPPORT.trop);
    await this.limites.noter(cle, LIMITES.fenetreSupport);
  }

  /** Pose une nouvelle question, depuis la page où l'on est. */
  async demander(saisie: Saisie, page: string, compte: Compte): Promise<ConversationVue> {
    this.demandeur(compte);
    verifier(saisie);
    await this.limiter('support:questions:' + compte.id, LIMITES.questionsSupport);
    const lue = lirePage(page);
    // la société ouverte à ce moment-là ; ailleurs, celle du compte s'il n'en a qu'une
    const seule = compte.societes?.length === 1 ? compte.societes[0] : undefined;
    const societeId =
      ID_SOCIETE.test(lue.societeId) && peutVoir(compte, lue.societeId) ? lue.societeId : seule;
    const quand = this.horloge.maintenant();
    const absence = await this.absence();
    const id = await this.prisma.$transaction(async (tx) => {
      const c = await tx.conversationSupport.create({
        data: {
          auteurId: compte.id,
          societeId: societeId ?? null,
          page: lue.page,
          creeLe: quand,
          attendLe: quand,
          dernierLe: quand,
        },
      });
      await this.ajouterDemande(tx, { ...c, prisParId: null }, saisie, compte, absence);
      return c.id;
    });
    this.direct.annoncer(compte.id);
    await this.avis.programmer(id, 'support');
    return this.lireLaMienne(id, compte);
  }

  /** Continue une conversation. Une question réglée se rouvre d'elle-même. */
  async ecrire(id: string, saisie: Saisie, compte: Compte): Promise<ConversationVue> {
    this.demandeur(compte);
    verifier(saisie);
    // sans dire si la conversation d'un autre existe
    const mienne = await this.prisma.conversationSupport.count({
      where: { id, auteurId: compte.id },
    });
    if (!mienne) throw introuvable(MESSAGES_SUPPORT.introuvable);
    await this.limiter('support:messages:' + compte.id, LIMITES.messagesSupport);
    const absence = await this.absence();
    await this.prisma.$transaction(async (tx) => {
      const c = await this.verrouiller(tx, id);
      await this.ajouterDemande(tx, c, saisie, compte, absence);
    });
    this.direct.annoncer(compte.id);
    await this.avis.programmer(id, 'support');
    return this.lireLaMienne(id, compte);
  }

  /** La réponse automatique du moment ; `null` : quelqu'un est là. */
  private async absence(): Promise<string | null> {
    const r = await this.reglages.lire();
    if (!r.absent && supportOuvert(r.horaires, this.horloge.maintenant())) return null;
    return r.message || messageAbsence(r.horaires);
  }

  private async ajouterDemande(
    tx: Prisma.TransactionClient,
    c: Verrouillee,
    saisie: Saisie,
    compte: Compte,
    absence: string | null,
  ): Promise<void> {
    const quand = await this.ajouter(tx, c, saisie, compte, false);
    let dernier = quand;
    if (absence) {
      const recente = await tx.messageSupport.count({
        where: {
          conversationId: c.id,
          automatique: true,
          creeLe: { gt: new Date(quand.getTime() - REPOS_ABSENCE_MS) },
        },
      });
      if (!recente) {
        dernier = new Date(quand.getTime() + 1);
        await tx.messageSupport.create({
          data: {
            conversationId: c.id,
            duSupport: true,
            automatique: true,
            texte: absence,
            creeLe: dernier,
          },
        });
      }
    }
    await tx.conversationSupport.update({
      where: { id: c.id },
      data: {
        statut: 'A_TRAITER',
        attendLe: c.attendLe ?? quand,
        dernierLe: dernier,
        luAuteur: dernier,
      },
    });
  }

  /** Ajoute un message, toujours daté après le précédent, et rend sa date. */
  private async ajouter(
    tx: Prisma.TransactionClient,
    c: Verrouillee,
    saisie: Saisie,
    compte: Compte,
    duSupport: boolean,
  ): Promise<Date> {
    const quand = new Date(
      Math.max(this.horloge.maintenant().getTime(), c.dernierLe.getTime() + 1),
    );
    const m = await tx.messageSupport.create({
      data: {
        conversationId: c.id,
        duSupport,
        auteurId: compte.id,
        texte: saisie.texte.trim(),
        creeLe: quand,
      },
    });
    if (saisie.joint) await this.joints.attacher(tx, saisie.joint, m.id, compte);
    return quand;
  }

  /** Deux gestes au même instant sur une conversation passent l'un après l'autre. */
  private async verrouiller(tx: Prisma.TransactionClient, id: string): Promise<Verrouillee> {
    const [c] = await tx.$queryRaw<Verrouillee[]>`
      SELECT "id", "auteurId", "prisParId", "attendLe", "dernierLe"
      FROM "conversations_support" WHERE "id" = ${id} FOR UPDATE`;
    if (!c) throw introuvable(MESSAGES_SUPPORT.introuvable);
    return c;
  }

  /**
   * Note ce qui a été lu, jusqu'au message affiché : un message arrivé entre-temps reste à lire.
   *
   * @param compte l'auteur de la question ; absent : le support
   */
  async lu(id: string, messageId: string, compte?: Compte): Promise<void> {
    if (compte) this.demandeur(compte);
    const m = await this.prisma.messageSupport.findFirst({
      where: {
        id: messageId,
        conversationId: id,
        ...(compte ? { conversation: { auteurId: compte.id } } : {}),
      },
      select: { creeLe: true },
    });
    if (!m) throw introuvable(MESSAGES_SUPPORT.introuvable);
    const champ = compte ? 'luAuteur' : 'luSupport';
    await this.prisma.conversationSupport.updateMany({
      where: { id, OR: [{ [champ]: null }, { [champ]: { lt: m.creeLe } }] },
      data: { [champ]: m.creeLe },
    });
  }

  // ── du côté du support ──

  /** Le chiffre de l'onglet « Support » : les personnes qui attendent une réponse. */
  async aTraiter(moi: Compte): Promise<NouveauSupport> {
    const [nombre, [dernier]] = await Promise.all([
      this.prisma.conversationSupport.count({ where: { statut: 'A_TRAITER' } }),
      // une question dont quelqu'un d'autre s'occupe est comptée, mais ne dérange que lui
      this.prisma.$queryRaw<{ id: string }[]>`
        SELECT m."id"
        FROM "conversations_support" c
        JOIN "messages_support" m ON m."conversationId" = c."id"
        WHERE c."statut" = 'A_TRAITER' AND NOT m."duSupport"
          AND (c."prisParId" IS NULL OR c."prisParId" = ${moi.id})
          AND (c."luSupport" IS NULL OR m."creeLe" > c."luSupport")
        ORDER BY m."creeLe" DESC
        LIMIT 1`,
    ]);
    return { nombre, dernier: await this.annonce(dernier?.id, nomDuCompte) };
  }

  /** L'onglet « Support » reste au courant de toutes les conversations. */
  suivreToutes(moi: Compte): Observable<MessageEvent> {
    return this.direct.suivre(moi.id, () => true);
  }

  async lister(statut: StatutSupport, moi: Compte): Promise<ListeSupport> {
    const [groupes, conversations] = await Promise.all([
      this.prisma.conversationSupport.groupBy({ by: ['statut'], _count: { _all: true } }),
      this.prisma.conversationSupport.findMany({
        where: { statut: EN_BASE[statut] },
        include: LIGNE,
        // à traiter : la personne qui attend depuis le plus longtemps d'abord
        orderBy: statut === 'a_traiter' ? { attendLe: 'asc' } : { dernierLe: 'desc' },
        take: CONVERSATIONS_AFFICHEES,
      }),
    ]);
    const nombres = { a_traiter: 0, en_cours: 0, reglee: 0 };
    for (const g of groupes) nombres[EN_CLAIR[g.statut]] = g._count._all;
    return { nombres, conversations: conversations.map((c) => ligne(c, moi)) };
  }

  async lirePourLeSupport(id: string, moi: Compte): Promise<ConversationDuSupport> {
    const c = await this.prisma.conversationSupport.findUnique({ where: { id }, include: LIGNE });
    if (!c) throw introuvable(MESSAGES_SUPPORT.introuvable);
    const vue = ligne(c, moi);
    return {
      ...vue,
      page: c.page,
      auteur: { ...vue.auteur, login: c.auteur.identifiant },
      messages: await this.messages(id, nomDuCompte),
    };
  }

  /** Répond. Qui répond le premier s'en occupe ; les autres prennent la main avant de répondre. */
  async repondre(id: string, saisie: Saisie, moi: Compte): Promise<ConversationDuSupport> {
    verifier(saisie);
    const auteurId = await this.prisma.$transaction(async (tx) => {
      const c = await this.verrouiller(tx, id);
      if (c.prisParId && c.prisParId !== moi.id)
        throw new ErreurApi(409, 'prise', MESSAGES_SUPPORT.prise(await nomDe(tx, c.prisParId)));
      const quand = await this.ajouter(tx, c, saisie, moi, true);
      await tx.conversationSupport.update({
        where: { id },
        data: {
          statut: 'EN_COURS',
          prisParId: moi.id,
          attendLe: null,
          dernierLe: quand,
          luSupport: quand,
        },
      });
      return c.auteurId;
    });
    this.direct.annoncer(auteurId);
    await this.avis.programmer(id, 'auteur');
    return this.lirePourLeSupport(id, moi);
  }

  async agir(id: string, g: GesteSupport, moi: Compte): Promise<ConversationDuSupport> {
    const auteurId = await this.prisma.$transaction(async (tx) => {
      const c = await this.verrouiller(tx, id);
      const changer = (data: Prisma.ConversationSupportUncheckedUpdateInput): Promise<unknown> =>
        tx.conversationSupport.update({ where: { id }, data });
      if (g.geste === 'prendre') {
        // quelqu'un d'autre l'a prise pendant que cette personne lisait
        if (c.prisParId && c.prisParId !== moi.id && c.prisParId !== g.depuis)
          throw new ErreurApi(409, 'prise', MESSAGES_SUPPORT.prendre(await nomDe(tx, c.prisParId)));
        await changer({ prisParId: moi.id });
      } else if (g.geste === 'regler') {
        const vu = await tx.messageSupport.findFirst({
          where: { id: g.message, conversationId: id },
          select: { creeLe: true },
        });
        const arrive = await tx.messageSupport.count({
          where: {
            conversationId: id,
            duSupport: false,
            creeLe: { gt: vu?.creeLe ?? new Date(0) },
          },
        });
        if (arrive) throw new ErreurApi(409, 'nouveau', MESSAGES_SUPPORT.nouveau);
        await changer({ statut: 'REGLEE', attendLe: null });
      } else {
        await changer({ statut: 'EN_COURS', attendLe: null });
      }
      return c.auteurId;
    });
    this.direct.annoncer(auteurId);
    return this.lirePourLeSupport(id, moi);
  }
}

function verifier(saisie: Saisie): void {
  if (!saisie.texte.trim() && !saisie.joint) throw invalide(MESSAGES_SUPPORT.vide, 'vide');
}

async function nomDe(tx: Prisma.TransactionClient, id: string): Promise<string> {
  return nomDuCompte(await tx.utilisateur.findUniqueOrThrow({ where: { id } }));
}
