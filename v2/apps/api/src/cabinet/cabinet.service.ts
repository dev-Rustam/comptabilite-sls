import { type Controle, type Droits, accueil, checks } from '@compta/engine';
import { Injectable } from '@nestjs/common';
import { interdit, invalide, introuvable } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import type { Compte, ContexteRequete } from '../commun/requete';
import { DossierService } from '../dossier/dossier.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { Journal } from '../securite/journal.service';
import { SocietesService } from '../societes/societes.service';
import { AutorisationsService, droitsEnBase } from './autorisations.service';
import { InvitationsService, type VueInvitation, vueInvitation } from './invitations.service';
import { rattacher } from './rattachement';

/** Garde-fou contre un compte qui créerait des dossiers sans fin. */
export const CLIENTS_MAX = 200;

export const MESSAGES_CABINET = {
  nom: 'Indique le nom de la société.',
  siret: 'Un SIRET a 14 chiffres. Laisse vide si tu ne l’as pas.',
  deja: (nom: string) => `Tu as déjà un client avec ce SIRET : ${nom}.`,
  trop: `${CLIENTS_MAX} clients au maximum par comptable.`,
  titulaire: 'Tu n’es pas le comptable de cette société : demande à l’administrateur du logiciel.',
  acces: 'Ce compte n’ouvre pas cette société.',
} as const;

/** Un client dans la liste de son comptable. */
export interface ClientCabinet {
  id: string;
  nom: string;
  siret: string;
  ville: string;
  /** Faux : il ouvre le dossier sans en être le comptable. Il ne peut alors inviter personne. */
  titulaire: boolean;
  /** Les comptes clients qui ouvrent ce dossier. */
  comptes: {
    id: string;
    login: string;
    nom: string;
    derniere: string;
    /** Ce qu'il peut ouvrir ; `null` : tout. */
    droits: Droits | null;
  }[];
  /** Les invitations envoyées pour ce dossier, pas encore utilisées. */
  invitations: VueInvitation[];
}

export interface Cabinet {
  clients: ClientCabinet[];
  /** Les invitations sans dossier : le client reliera le sien. */
  invitations: VueInvitation[];
}

/** Ce qui demande un geste chez un client. */
export interface EtatClient {
  annee: number;
  /** La TVA du trimestre en cours, comme sur l'accueil du dossier. */
  tva: { titre: string; montant: number; echeance: string };
  /** Les contrôles du dossier, les plus graves d'abord, avec l'onglet où les régler. */
  points: Pick<Controle, 'lvl' | 'txt' | 'go' | 'n'>[];
}

const nomSociete = (s: { nom: string | null; nomProvisoire: string | null }): string =>
  s.nom || s.nomProvisoire || 'Société sans nom';

/** L'espace du comptable : ses clients, ce qui manque chez chacun, et ses invitations. */
@Injectable()
export class CabinetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly dossiers: DossierService,
    private readonly societes: SocietesService,
    private readonly invitations: InvitationsService,
    private readonly autorisations: AutorisationsService,
    private readonly journal: Journal,
    private readonly horloge: Horloge,
  ) {}

  async lire(compte: Compte): Promise<Cabinet> {
    const attente = {
      where: { comptableId: compte.id, role: 'CLIENT' as const, ...this.invitations.enAttente() },
      orderBy: { creeLe: 'desc' as const },
    };
    const [societes, libres] = await Promise.all([
      this.prisma.societe.findMany({
        where: { id: { in: compte.societes ?? [] } },
        select: {
          id: true,
          nom: true,
          nomProvisoire: true,
          siret: true,
          ville: true,
          rattachement: { select: { comptableId: true } },
          acces: {
            where: { utilisateur: { role: 'CLIENT' } },
            select: {
              droits: true,
              utilisateur: {
                select: { id: true, identifiant: true, nom: true, derniereConnexion: true },
              },
            },
          },
          invitations: attente,
        },
      }),
      this.prisma.invitation.findMany({
        ...attente,
        where: { ...attente.where, societeId: null },
      }),
    ]);
    return {
      clients: societes
        .map((s): ClientCabinet => ({
          id: s.id,
          nom: nomSociete(s),
          siret: s.siret ?? '',
          ville: s.ville ?? '',
          titulaire: s.rattachement?.comptableId === compte.id,
          comptes: s.acces
            .map(({ utilisateur: u, droits }) => ({
              id: u.id,
              login: u.identifiant,
              nom: u.nom,
              derniere: u.derniereConnexion?.toISOString() ?? '',
              droits: droitsEnBase(droits),
            }))
            .sort((a, b) => a.login.localeCompare(b.login)),
          invitations: s.invitations.map(vueInvitation),
        }))
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)),
      invitations: libres.map(vueInvitation),
    };
  }

  /** Ce qui manque chez un client. Gardé sous le numéro de version du dossier, pour la journée. */
  async etat(societeId: string): Promise<EtatClient> {
    const jour = this.horloge.aujourdhui();
    const version = await this.dossiers.version(societeId);
    const cle = `compta:etat-client:${societeId}:${version}:${jour}`;
    try {
      const garde = await this.redis.client.get(cle);
      if (garde) return JSON.parse(garde) as EtatClient;
    } catch {
      // Redis indisponible : on recalcule
    }
    const { dossier } = await this.dossiers.lire(societeId);
    const annee = Number(jour.slice(0, 4));
    const trimestre = Math.ceil(Number(jour.slice(5, 7)) / 3);
    const A = accueil(dossier, annee, trimestre, jour);
    const { C } = checks(dossier, annee, jour);
    const etat: EtatClient = {
      annee,
      tva: { titre: A.titre, montant: A.tva, echeance: A.echeance },
      points: C.map(({ lvl, txt, go, n }) => ({ lvl, txt, go, n })).sort(
        (a, b) => Number(b.lvl === 'bad') - Number(a.lvl === 'bad'),
      ),
    };
    await this.redis.client.set(cle, JSON.stringify(etat), 'EX', 24 * 3600).catch(() => undefined);
    return etat;
  }

  /** Crée le dossier d'un nouveau client. Le comptable en est tout de suite le titulaire. */
  async ajouter(
    saisie: { nom: string; siret: string },
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<{ id: string }> {
    const nom = saisie.nom.trim().slice(0, 120);
    const siret = saisie.siret.replace(/\D/g, '');
    if (!nom) throw invalide(MESSAGES_CABINET.nom);
    if (siret && siret.length !== 14) throw invalide(MESSAGES_CABINET.siret);
    const miennes = await this.prisma.societe.findMany({
      where: { id: { in: compte.societes ?? [] } },
      select: { nom: true, nomProvisoire: true, siret: true },
    });
    if (miennes.length >= CLIENTS_MAX) throw invalide(MESSAGES_CABINET.trop, 'limit');
    const deja = siret && miennes.find((s) => (s.siret ?? '').replace(/\D/g, '') === siret);
    if (deja) throw invalide(MESSAGES_CABINET.deja(nomSociete(deja)), 'deja');
    const id = await this.prisma.$transaction(async (tx) => {
      const societeId = await this.societes.creer(nom, { nom, siret }, tx);
      await rattacher(tx, compte.id, [societeId], () => MESSAGES_CABINET.titulaire);
      return societeId;
    });
    await this.journal.noter(
      {
        type: 'societe',
        motif: 'dossier client créé par son comptable',
        identifiant: compte.identifiant,
        utilisateurId: compte.id,
        societeId: id,
      },
      origine,
    );
    return { id };
  }

  /** @param societeId le dossier à ouvrir ; `null` : le client reliera le sien */
  async inviter(
    societeId: string | null,
    nom: string,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    if (societeId !== null) await this.exigerTitulaire(societeId, compte);
    return this.invitations.creer(
      { role: 'CLIENT', comptableId: compte.id, societeId },
      nom,
      compte,
      origine,
    );
  }

  arreter(id: string, compte: Compte, origine: ContexteRequete): Promise<void> {
    return this.invitations.arreter(id, { comptableId: compte.id }, compte, origine);
  }

  /** Choisit ce qu'un client peut ouvrir. Réservé au comptable de la société. */
  async autoriser(
    societeId: string,
    utilisateurId: string,
    droits: Droits,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    await this.exigerTitulaire(societeId, compte);
    await this.autorisations.changer(societeId, utilisateurId, droits, compte, origine);
  }

  private async exigerTitulaire(societeId: string, compte: Compte): Promise<void> {
    const r = await this.prisma.rattachement.findUnique({ where: { societeId } });
    if (r?.comptableId !== compte.id) throw interdit(MESSAGES_CABINET.titulaire);
  }

  /** Retire à un compte client l'accès à un dossier. Le compte et le dossier restent. */
  async retirerAcces(
    societeId: string,
    utilisateurId: string,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    await this.exigerTitulaire(societeId, compte);
    const acces = await this.prisma.accesSociete.findFirst({
      where: { societeId, utilisateurId, utilisateur: { role: 'CLIENT' } },
      select: { utilisateur: { select: { identifiant: true } } },
    });
    if (!acces) throw introuvable(MESSAGES_CABINET.acces);
    await this.prisma.accesSociete.deleteMany({ where: { societeId, utilisateurId } });
    await this.journal.noter(
      {
        type: 'compte',
        motif: 'accès à une société retiré par son comptable',
        identifiant: acces.utilisateur.identifiant,
        utilisateurId,
        societeId,
        details: { par: compte.identifiant },
      },
      origine,
    );
  }
}
