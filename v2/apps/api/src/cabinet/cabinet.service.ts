import {
  type Controle,
  type Droits,
  type ModeSituation,
  type Rubrique,
  accueil,
  checks,
  dossierSituation,
  permet,
  pointsBis,
} from '@compta/engine';
import { Injectable } from '@nestjs/common';
import { interdit, invalide } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import { type Compte, type ContexteRequete, estComptable } from '../commun/requete';
import { DossierService } from '../dossier/dossier.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { Journal } from '../securite/journal.service';
import { SocietesService } from '../societes/societes.service';
import { AutorisationsService, droitsEnBase } from './autorisations.service';
import { InvitationsService, type VueInvitation, vueInvitation } from './invitations.service';
import { nomDuCompte, rattacher } from './rattachement';

/** Garde-fou contre un compte qui créerait des dossiers sans fin. */
export const CLIENTS_MAX = 200;

export const MESSAGES_CABINET = {
  nom: 'Indique le nom de la société.',
  siret: 'Un SIRET a 14 chiffres. Laisse vide si tu ne l’as pas.',
  deja: (nom: string) => `Tu as déjà un client avec ce SIRET : ${nom}.`,
  trop: `${CLIENTS_MAX} clients au maximum par comptable.`,
  titulaire: 'Tu n’es pas le comptable de cette société : demande à l’administrateur du logiciel.',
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
    /** Son accès est suspendu. */
    bloque: boolean;
    /** Sous-compte : le nom du client qui l'a ouvert, et qui choisit ce qu'il ouvre. */
    donnePar?: string;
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
  /** La TVA du trimestre en cours, comme sur l'accueil du dossier ; `null` : pas pour ce compte. */
  tva: { titre: string; montant: number; echeance: string } | null;
  /** Les contrôles du dossier, les plus graves d'abord, avec l'onglet où les régler. */
  points: (Pick<Controle, 'lvl' | 'txt' | 'n'> & { go: Controle['go'] | 'situation' })[];
}

/** La rubrique où se règle chaque point. */
const RUBRIQUE_POINT: Readonly<Partial<Record<EtatClient['points'][number]['go'], Rubrique>>> = {
  pieces: 'justificatifs',
  banque: 'banque',
  achats: 'achats',
  ventes: 'ventes',
  paie: 'bulletins',
};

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

  /** Les clients du comptable. Un collaborateur lit les siens, sans les comptes ni les invitations. */
  async lire(compte: Compte): Promise<Cabinet> {
    const gere = estComptable(compte);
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
              bloqueLe: true,
              donnePar: { select: { utilisateur: { select: { nom: true, identifiant: true } } } },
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
          comptes: (gere ? s.acces : [])
            .map(({ utilisateur: u, droits, bloqueLe, donnePar }) => ({
              id: u.id,
              login: u.identifiant,
              nom: u.nom,
              derniere: u.derniereConnexion?.toISOString() ?? '',
              droits: droitsEnBase(droits),
              bloque: !!bloqueLe,
              ...(donnePar ? { donnePar: nomDuCompte(donnePar.utilisateur) } : {}),
            }))
            .sort((a, b) => a.login.localeCompare(b.login)),
          invitations: s.invitations.map(vueInvitation),
        }))
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)),
      invitations: libres.map(vueInvitation),
    };
  }

  /** Ce qui manque chez un client, dans les seules rubriques ouvertes à ce compte. */
  async etat(
    societeId: string,
    droits: Droits | null,
    situation: ModeSituation | null,
  ): Promise<EtatClient> {
    const etat = await this.etatComplet(societeId, situation === 'seule');
    if (!droits) return etat;
    return {
      ...etat,
      tva: permet(droits, 'accueil', 'voir') ? etat.tva : null,
      points: etat.points.filter((p) => {
        const rubrique = RUBRIQUE_POINT[p.go];
        return !!rubrique && permet(droits, rubrique, 'voir');
      }),
    };
  }

  /**
   * Gardé sous le numéro de version du dossier, pour la journée.
   *
   * @param seule pour un comptable en « Situation seule » : la TVA et ce qui reste à faire de Banque bis
   */
  private async etatComplet(societeId: string, seule: boolean): Promise<EtatClient> {
    const jour = this.horloge.aujourdhui();
    const version = await this.dossiers.version(societeId);
    const cle = `compta:etat-client:${seule ? 'bis:' : ''}${societeId}:${version}:${jour}`;
    try {
      const garde = await this.redis.client.get(cle);
      if (garde) return JSON.parse(garde) as EtatClient;
    } catch {
      // Redis indisponible : on recalcule
    }
    const lu = await this.dossiers.lire(societeId);
    const dossier = seule ? dossierSituation(lu.dossier) : lu.dossier;
    const annee = Number(jour.slice(0, 4));
    const trimestre = Math.ceil(Number(jour.slice(5, 7)) / 3);
    const A = accueil(dossier, annee, trimestre, jour);
    const C = seule ? pointsBis(lu.dossier, annee) : checks(dossier, annee, jour).C;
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

  /** Choisit ce qu'un client peut ouvrir, ou bloque son accès. Réservé au comptable de la société. */
  async reglerAcces(
    societeId: string,
    utilisateurId: string,
    { droits, bloque }: { droits?: Droits | undefined; bloque?: boolean | undefined },
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    await this.exigerTitulaire(societeId, compte);
    if (droits) await this.autorisations.changer(societeId, utilisateurId, droits, compte, origine);
    if (bloque !== undefined)
      await this.autorisations.bloquer(societeId, utilisateurId, bloque, {}, compte, origine);
  }

  private async exigerTitulaire(societeId: string, compte: Compte): Promise<void> {
    const r = await this.prisma.rattachement.findUnique({ where: { societeId } });
    if (r?.comptableId !== compte.id) throw interdit(MESSAGES_CABINET.titulaire);
  }
}
