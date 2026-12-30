import { Injectable } from '@nestjs/common';
import { type Droits, type ModeSituation, TEXTES_SITUATION } from '@compta/engine';
import type { ModeSituation as ModeEnBase, Prisma, Role } from '@prisma/client';
import { droitsEnBase } from '../cabinet/autorisations.service';
import {
  nomDuCompte,
  rattacher,
  rouvrirSansComptable,
  verrouillerSocietes,
} from '../cabinet/rattachement';
import { introuvable, invalide } from '../commun/erreurs';
import {
  type Compte,
  type ContexteRequete,
  type NomRole,
  estAide,
  estComptable,
  modeSituation,
  nomRole,
} from '../commun/requete';
import { Configuration } from '../config/configuration';
import { garderUnSuper } from '../comptes/comptes.service';
import { PrismaService } from '../prisma/prisma.service';
import { type LigneJournal, Journal, ROLES_DU_SUPER } from '../securite/journal.service';
import { Sessions } from '../securite/sessions.service';
import { SOCIETE_PRINCIPALE } from '../societes/societes.service';
import { chercheur } from './recherche';

const JOUR = 86_400_000;
/** Une société est « active » si elle a servi dans les 90 derniers jours. */
export const JOURS_ACTIVE = 90;
/** Ce qui est « nouveau » ou « récent » sur le tableau de bord. */
export const JOURS_RECENT = 30;
/** Nombre de comptes, et de sociétés, rendus par une recherche. */
export const RESULTATS_MAX = 100;

/** Ce que la liste des comptes peut trier : tous, ceux qu'on ne voit plus, ou les bloqués. */
export const FILTRES = ['tous', 'inactifs', 'bloques'] as const;
export type Filtre = (typeof FILTRES)[number];

export const MESSAGES_ADMINISTRATION = {
  compte: 'Compte introuvable',
  societe: 'Société introuvable',
  comptable: 'Choisis un compte comptable.',
  soiMeme: 'Tu ne peux pas bloquer ton propre compte.',
  principal: 'Le compte de l’administrateur principal ne se bloque pas.',
  pasComptable: 'L’onglet Situation s’ouvre seulement à un comptable.',
  sansCode: 'Ce compte n’a pas de code à la connexion.',
  sonCode: 'Pour ton propre compte, passe par « Sécurité de mon compte ».',
} as const;

/** Une société, en bref. */
export interface SocieteLiee {
  id: string;
  nom: string;
  siret: string;
}

/** Un compte dans les listes du super administrateur. */
export interface FicheCompte {
  id: string;
  login: string;
  nom: string;
  role: NomRole;
  /** Le compte `admin`, dont le mot de passe est réglé sur le serveur. */
  principal: boolean;
  lecture: boolean;
  /** Compte créé par la personne elle-même. */
  inscrit: boolean;
  cree: string;
  derniere: string;
  /** Bloqué : il ne se connecte plus, ce qu'il a fait reste. */
  bloque: boolean;
  /** Personne ne s'y est connecté depuis 90 jours. */
  inactif: boolean;
  /** Comptable : l'onglet Situation lui est ouvert en plus, seul, ou pas (`null`). */
  situation: ModeSituation | null;
  /** Les sociétés qu'il gère. Un super administrateur les voit toutes : la liste est vide. */
  societes: SocieteLiee[];
}

/** Une société dans les listes du super administrateur. */
export interface FicheSociete extends SocieteLiee {
  ville: string;
  cree: string;
  /** Dernier enregistrement dans la société, ou dernière connexion d'un de ses comptes. */
  activite: string;
  active: boolean;
  /** Les comptes qui la gèrent (les super administrateurs, qui voient tout, n'y sont pas). */
  comptes: {
    id: string;
    login: string;
    nom: string;
    role: NomRole;
    lecture: boolean;
    /** Ce qu'un client peut ouvrir ; `null` : tout. */
    droits: Droits | null;
    /** Sous-compte ou collaborateur : qui lui a donné l'accès. */
    donnePar?: string;
    /** Compte bloqué, ou accès à cette société suspendu. */
    bloque: boolean;
  }[];
  /** Son comptable : un seul à la fois. */
  comptable: { id: string; nom: string } | null;
}

export interface TableauDeBord {
  societes: { total: number; actives: number; nouvelles: number; sansCompte: number };
  comptes: {
    total: number;
    parRole: Record<NomRole, number>;
    connectes: number;
    nouveaux: number;
    inactifs: number;
    bloques: number;
  };
  /** Les durées qui définissent « active » et « récent », en jours. */
  jours: { active: number; recent: number };
  /** De quoi séparer le super administrateur du compte `admin`. */
  acces: {
    /** Le compte `admin`, et s'il a encore tous les droits. */
    principal: { id: string; superAdmin: boolean } | null;
    /** Les autres super administrateurs. */
    autres: { id: string; login: string; dejaVenu: boolean }[];
    /** La double authentification du compte connecté est-elle active ? (`null` : pas proposée sur ce serveur) */
    doubleAuth: boolean | null;
  };
}

export interface ResultatRecherche {
  comptes: FicheCompte[];
  societes: FicheSociete[];
  /** Nombre trouvé en tout, même au-delà de ce qui est rendu. */
  total: { comptes: number; societes: number };
}

export interface ProfilCompte extends FicheCompte {
  doubleAuth: boolean;
  /** Appareils connectés en ce moment. */
  appareils: number;
  /** Ses derniers événements, du plus récent au plus ancien ; `null` : pas confiés à cette personne. */
  journal: LigneJournal[] | null;
}

export interface ProfilSociete extends FicheSociete {
  forme: string;
  adresse: string;
  tva: string;
  rcs: string;
  ape: string;
  mail: string;
  dirigeant: string;
  creation: string;
  qonto: boolean;
  /** Les comptes comptables du logiciel, pour en choisir un autre. */
  comptables: { id: string; nom: string; login: string }[];
  contenu: { ventes: number; achats: number; justificatifs: number; salaries: number };
}

const CHAMPS_COMPTE = {
  id: true,
  identifiant: true,
  nom: true,
  role: true,
  principal: true,
  lecture: true,
  inscrit: true,
  creeLe: true,
  derniereConnexion: true,
  bloqueLe: true,
  situation: true,
  acces: {
    select: {
      societeId: true,
      droits: true,
      bloqueLe: true,
      donnePar: { select: { utilisateur: { select: { nom: true, identifiant: true } } } },
    },
  },
} as const;

const CHAMPS_SOCIETE = {
  id: true,
  nom: true,
  nomProvisoire: true,
  siret: true,
  tvai: true,
  rcs: true,
  adr: true,
  ville: true,
  mail: true,
  dirigeant: true,
  creeLe: true,
  modifieLe: true,
  rattachement: { select: { comptableId: true } },
} as const;

interface LigneUtilisateur {
  id: string;
  identifiant: string;
  nom: string;
  role: Role;
  principal: boolean;
  lecture: boolean;
  inscrit: boolean;
  creeLe: Date;
  derniereConnexion: Date | null;
  bloqueLe: Date | null;
  situation: ModeEnBase | null;
  acces: {
    societeId: string;
    droits: Prisma.JsonValue;
    bloqueLe: Date | null;
    donnePar: { utilisateur: { nom: string; identifiant: string } } | null;
  }[];
}

/** Une société lue dans la base, sa fiche, et les champs où on la cherche. */
interface SocieteLue {
  fiche: FicheSociete;
  creeLe: Date;
  champs: (string | null)[];
}

const recents = <T extends { cree: string }>(L: T[]): T[] =>
  [...L].sort((a, b) => b.cree.localeCompare(a.cree));

/**
 * L'espace du super administrateur : combien de sociétés et de comptes, qui
 * gère quoi, et la recherche. Tout est lu au moment de la demande.
 *
 * Aucune donnée comptable ne passe par ici : pour voir les comptes d'une
 * société, il faut l'ouvrir.
 */
@Injectable()
export class AdministrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: Journal,
    private readonly configuration: Configuration,
    private readonly sessions: Sessions,
  ) {}

  /**
   * Tous les comptes et toutes les sociétés, reliés entre eux. L'équipe du super administrateur voit
   * vers le bas seulement : ni lui, ni ses propres comptes.
   */
  private async tout(acteur: Compte): Promise<{
    utilisateurs: LigneUtilisateur[];
    comptes: FicheCompte[];
    societes: SocieteLue[];
  }> {
    const [utilisateurs, lignes] = await Promise.all([
      this.prisma.utilisateur.findMany({
        ...(acteur.role === 'AIDE' ? { where: { role: { notIn: [...ROLES_DU_SUPER] } } } : {}),
        select: CHAMPS_COMPTE,
      }),
      this.prisma.societe.findMany({ select: CHAMPS_SOCIETE }),
    ]);
    const limite = Date.now() - JOURS_ACTIVE * JOUR;
    // les comptes de chaque société, sauf les super administrateurs (ils les ouvrent toutes)
    const parSociete = new Map<string, LigneUtilisateur[]>();
    for (const u of utilisateurs) {
      if (u.role === 'SUPERADMIN') continue;
      for (const { societeId } of u.acces) {
        const L = parSociete.get(societeId);
        if (L) L.push(u);
        else parSociete.set(societeId, [u]);
      }
    }
    const parCompte = new Map(utilisateurs.map((u) => [u.id, u]));
    const societes = lignes.map((s): SocieteLue => {
      const comptable = parCompte.get(s.rattachement?.comptableId ?? '');
      const gerants = parSociete.get(s.id) ?? [];
      // l'administrateur test essaie le logiciel : ses connexions ne disent rien de l'activité
      const connexions = gerants
        .filter((u) => u.role !== 'ADMIN_TEST')
        .map((u) => u.derniereConnexion?.getTime() ?? 0);
      const activite = Math.max(s.modifieLe.getTime(), ...connexions);
      return {
        creeLe: s.creeLe,
        champs: [
          s.nom,
          s.nomProvisoire,
          s.siret,
          s.tvai,
          s.rcs,
          s.adr,
          s.ville,
          s.mail,
          s.dirigeant,
        ],
        fiche: {
          id: s.id,
          nom: s.nom || s.nomProvisoire || 'Société sans nom',
          siret: s.siret ?? '',
          ville: s.ville ?? '',
          cree: s.creeLe.toISOString(),
          activite: new Date(activite).toISOString(),
          active: activite >= limite,
          comptes: gerants
            .map((u) => {
              const acces = u.acces.find((a) => a.societeId === s.id);
              return {
                id: u.id,
                login: u.identifiant,
                nom: u.nom,
                role: nomRole(u.role),
                lecture: u.lecture,
                droits: u.role === 'CLIENT' ? droitsEnBase(acces?.droits ?? null) : null,
                ...(acces?.donnePar ? { donnePar: nomDuCompte(acces.donnePar.utilisateur) } : {}),
                bloque: !!(u.bloqueLe ?? acces?.bloqueLe),
              };
            })
            .sort((a, b) => a.login.localeCompare(b.login)),
          comptable: comptable ? { id: comptable.id, nom: nomDuCompte(comptable) } : null,
        },
      };
    });
    const parId = new Map(societes.map((s) => [s.fiche.id, s.fiche]));
    const comptes = utilisateurs.map((u): FicheCompte => ({
      id: u.id,
      login: u.identifiant,
      nom: u.nom,
      role: nomRole(u.role),
      principal: u.principal,
      lecture: u.lecture,
      inscrit: u.inscrit,
      cree: u.creeLe.toISOString(),
      derniere: u.derniereConnexion?.toISOString() ?? '',
      bloque: !!u.bloqueLe,
      inactif: Math.max(u.creeLe.getTime(), u.derniereConnexion?.getTime() ?? 0) < limite,
      situation: estComptable(u) ? modeSituation(u.situation) : null,
      societes:
        u.role === 'SUPERADMIN'
          ? []
          : u.acces
              .map((a) => parId.get(a.societeId))
              .filter((s) => s !== undefined)
              .map(({ id, nom, siret }) => ({ id, nom, siret }))
              .sort(
                (a, b) =>
                  Number(b.id === SOCIETE_PRINCIPALE) - Number(a.id === SOCIETE_PRINCIPALE) ||
                  a.nom.localeCompare(b.nom, 'fr'),
              ),
    }));
    return { utilisateurs, comptes, societes };
  }

  async tableau(acteur: Compte): Promise<TableauDeBord> {
    const [{ utilisateurs, comptes, societes }, moi] = await Promise.all([
      this.tout(acteur),
      this.prisma.utilisateur.findUnique({
        where: { id: acteur.id },
        select: { totpActif: true },
      }),
    ]);
    const recent = Date.now() - JOURS_RECENT * JOUR;
    const parRole: Record<NomRole, number> = {
      superadmin: 0,
      admintest: 0,
      client: 0,
      comptable: 0,
      collaborateur: 0,
      aide: 0,
    };
    for (const u of utilisateurs) parRole[nomRole(u.role)]++;
    const principal = utilisateurs.find((u) => u.principal);
    return {
      societes: {
        total: societes.length,
        actives: societes.filter((s) => s.fiche.active).length,
        nouvelles: societes.filter((s) => s.creeLe.getTime() >= recent).length,
        sansCompte: societes.filter((s) => !s.fiche.comptes.length).length,
      },
      comptes: {
        total: utilisateurs.length,
        parRole,
        connectes: utilisateurs.filter((u) => (u.derniereConnexion?.getTime() ?? 0) >= recent)
          .length,
        nouveaux: utilisateurs.filter((u) => u.creeLe.getTime() >= recent).length,
        inactifs: comptes.filter((c) => c.inactif).length,
        bloques: comptes.filter((c) => c.bloque).length,
      },
      jours: { active: JOURS_ACTIVE, recent: JOURS_RECENT },
      acces: {
        principal: principal
          ? { id: principal.id, superAdmin: principal.role === 'SUPERADMIN' }
          : null,
        autres: utilisateurs
          .filter((u) => u.role === 'SUPERADMIN' && !u.principal)
          .map((u) => ({ id: u.id, login: u.identifiant, dejaVenu: !!u.derniereConnexion })),
        doubleAuth: this.configuration.doubleAuth ? (moi?.totpActif ?? false) : null,
      },
    };
  }

  /**
   * Cherche dans les comptes (nom, e-mail) et les sociétés (nom, SIREN, SIRET,
   * TVA, adresse, dirigeant). Une société trouvée fait aussi apparaître les
   * comptes qui la gèrent, et un compte trouvé ses sociétés ; ce qui correspond
   * directement vient en premier.
   */
  async rechercher(q: string, filtre: Filtre, acteur: Compte): Promise<ResultatRecherche> {
    const { comptes: tous, societes } = await this.tout(acteur);
    const comptes = tous.filter(
      (c) => filtre === 'tous' || (filtre === 'bloques' ? c.bloque : c.inactif),
    );
    const correspond = chercheur(q);
    const directs = new Set<string>();
    for (const c of comptes) if (correspond([c.nom, c.login])) directs.add(c.id);
    for (const s of societes) if (correspond(s.champs)) directs.add(s.fiche.id);
    const ranger = <T extends { id: string; cree: string }>(
      L: T[],
      lies: (x: T) => { id: string }[],
    ) => {
      const trouves = recents(L.filter((x) => directs.has(x.id)));
      const parLien = recents(
        L.filter((x) => !directs.has(x.id) && lies(x).some((l) => directs.has(l.id))),
      );
      return [...trouves, ...parLien];
    };
    const C = ranger(comptes, (c) => c.societes);
    const S = ranger(
      societes.map((s) => s.fiche),
      (s) => s.comptes,
    );
    return {
      comptes: C.slice(0, RESULTATS_MAX),
      societes: S.slice(0, RESULTATS_MAX),
      total: { comptes: C.length, societes: S.length },
    };
  }

  async compte(id: string, acteur: Compte): Promise<ProfilCompte> {
    const [{ comptes }, plus] = await Promise.all([
      this.tout(acteur),
      this.prisma.utilisateur.findUnique({
        where: { id },
        select: {
          totpActif: true,
          // (« Voir comme » n'est pas un de ses appareils)
          _count: {
            select: { sessions: { where: { expireLe: { gt: new Date() }, parentId: null } } },
          },
        },
      }),
    ]);
    const fiche = comptes.find((c) => c.id === id);
    if (!fiche || !plus) throw introuvable(MESSAGES_ADMINISTRATION.compte);
    return {
      ...fiche,
      doubleAuth: plus.totpActif,
      appareils: plus._count.sessions,
      journal:
        acteur.role === 'AIDE' && !estAide(acteur, 'journal')
          ? null
          : await this.journal.derniers({ nombre: 20, identifiant: fiche.login }),
    };
  }

  async societe(id: string, acteur: Compte): Promise<ProfilSociete> {
    const [{ societes, comptes }, s] = await Promise.all([
      this.tout(acteur),
      this.prisma.societe.findUnique({
        where: { id },
        select: {
          forme: true,
          adr: true,
          tvai: true,
          rcs: true,
          naf: true,
          mail: true,
          dirigeant: true,
          creation: true,
          qontoCle: { select: { societeId: true } },
          _count: { select: { factures: true, achats: true, pieces: true, salaries: true } },
        },
      }),
    ]);
    const fiche = societes.find((x) => x.fiche.id === id)?.fiche;
    if (!fiche || !s) throw introuvable(MESSAGES_ADMINISTRATION.societe);
    return {
      ...fiche,
      forme: s.forme ?? '',
      adresse: s.adr ?? '',
      tva: s.tvai ?? '',
      rcs: s.rcs ?? '',
      ape: s.naf ?? '',
      mail: s.mail ?? '',
      dirigeant: s.dirigeant ?? '',
      creation: s.creation ?? '',
      qonto: !!s.qontoCle,
      comptables: comptes
        .filter((c) => c.role === 'comptable')
        .map(({ id, nom, login }) => ({ id, nom, login }))
        .sort((a, b) => (a.nom || a.login).localeCompare(b.nom || b.login, 'fr')),
      contenu: {
        ventes: s._count.factures,
        achats: s._count.achats,
        justificatifs: s._count.pieces,
        salaries: s._count.salaries,
      },
    };
  }
  /**
   * Donne une société à un autre comptable, ou à aucun. Le dossier ne bouge pas : seul l'accès
   * change de main. L'ancien comptable ne l'ouvre plus, les comptes du client si.
   */
  async confier(
    societeId: string,
    comptableId: string | null,
    acteur: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const { avant, apres } = await this.prisma.$transaction(async (tx) => {
      await verrouillerSocietes(tx, [societeId]);
      const societe = await tx.societe.findUnique({
        where: { id: societeId },
        select: {
          acces: {
            where: { utilisateur: { role: 'COMPTABLE' } },
            select: { utilisateur: { select: { id: true, identifiant: true } } },
          },
        },
      });
      if (!societe) throw introuvable(MESSAGES_ADMINISTRATION.societe);
      const nouveau = comptableId
        ? await tx.utilisateur.findFirst({ where: { id: comptableId, role: 'COMPTABLE' } })
        : null;
      if (comptableId && !nouveau) throw invalide(MESSAGES_ADMINISTRATION.comptable);
      await tx.accesSociete.deleteMany({
        where: {
          societeId,
          utilisateur: { role: 'COMPTABLE', ...(nouveau ? { id: { not: nouveau.id } } : {}) },
        },
      });
      if (nouveau)
        await rattacher(tx, nouveau.id, [societeId], () => MESSAGES_ADMINISTRATION.comptable);
      else await rouvrirSansComptable(tx);
      return {
        avant: societe.acces.map((a) => a.utilisateur.identifiant).sort(),
        apres: nouveau?.identifiant ?? '',
      };
    });
    await this.journal.noter(
      {
        type: 'societe',
        motif: `comptable : ${avant.join(', ') || 'aucun'} → ${apres || 'aucun'}`,
        identifiant: acteur.identifiant,
        utilisateurId: acteur.id,
        societeId,
        details: { avant, apres },
      },
      origine,
    );
  }

  /**
   * Bloque un compte, ou le débloque : il ne se connecte plus, et ses appareils sont déconnectés tout
   * de suite. Rien n'est effacé. Les comptes qu'il a lui-même ouverts suivent le sien.
   */
  async bloquer(
    id: string,
    bloque: boolean,
    acteur: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    if (id === acteur.id) throw invalide(MESSAGES_ADMINISTRATION.soiMeme, 'self');
    const cible = await this.prisma.utilisateur.findUnique({ where: { id } });
    // son équipe ne touche ni au super administrateur, ni à ses autres comptes
    if (!cible || (acteur.role === 'AIDE' && ROLES_DU_SUPER.some((role) => role === cible.role)))
      throw introuvable(MESSAGES_ADMINISTRATION.compte);
    if (cible.principal) throw invalide(MESSAGES_ADMINISTRATION.principal, 'principal');
    if (!!cible.bloqueLe === bloque) return;
    await this.prisma.$transaction(async (tx) => {
      if (bloque && cible.role === 'SUPERADMIN') await garderUnSuper(tx, id);
      await tx.utilisateur.update({
        where: { id },
        data: { bloqueLe: bloque ? new Date() : null },
      });
    });
    await this.journal.noter(
      {
        type: 'compte',
        motif: bloque ? 'compte bloqué' : 'compte débloqué',
        identifiant: cible.identifiant,
        utilisateurId: id,
        details: { par: acteur.identifiant },
      },
      origine,
    );
  }

  /**
   * Ouvre l'onglet Situation à un comptable, change son mode, ou le ferme. Fermé, ses lignes de Banque
   * bis restent dans les dossiers : elles reviennent si on le rouvre.
   */
  async ouvrirSituation(
    id: string,
    mode: ModeSituation | null,
    acteur: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const cible = await this.prisma.utilisateur.findUnique({ where: { id } });
    if (!cible) throw introuvable(MESSAGES_ADMINISTRATION.compte);
    if (!estComptable(cible)) throw invalide(MESSAGES_ADMINISTRATION.pasComptable, 'role');
    if (modeSituation(cible.situation) === mode) return;
    await this.prisma.utilisateur.update({
      where: { id },
      data: { situation: mode && ({ plus: 'PLUS', seule: 'SEULE' } as const)[mode] },
    });
    await this.journal.noter(
      {
        type: 'compte',
        motif: `onglet Situation : ${TEXTES_SITUATION[mode ?? 'fermee'].nom.toLowerCase()}`,
        identifiant: cible.identifiant,
        utilisateurId: id,
        details: { par: acteur.identifiant },
      },
      origine,
    );
  }

  /**
   * Téléphone perdu, sans code de secours : retire le code à la connexion d'un compte. Ses appareils
   * sont déconnectés ; s'il est obligatoire, il en installe un nouveau à sa prochaine connexion.
   */
  async retirerCode(id: string, acteur: Compte, origine: ContexteRequete): Promise<void> {
    if (id === acteur.id) throw invalide(MESSAGES_ADMINISTRATION.sonCode, 'self');
    const cible = await this.prisma.utilisateur.findUnique({ where: { id } });
    if (!cible) throw introuvable(MESSAGES_ADMINISTRATION.compte);
    if (!cible.totpActif) throw invalide(MESSAGES_ADMINISTRATION.sansCode, 'code');
    await this.prisma.$transaction([
      this.prisma.codeSecours.deleteMany({ where: { utilisateurId: id } }),
      this.prisma.utilisateur.update({
        where: { id },
        data: { totpActif: false, totpSecret: null, totpEnAttente: null, totpDernierPas: 0 },
      }),
    ]);
    await this.sessions.revoquer(id);
    await this.journal.noter(
      {
        type: 'double_auth',
        motif: 'code à la connexion retiré par un administrateur',
        identifiant: cible.identifiant,
        utilisateurId: id,
        details: { par: acteur.identifiant },
      },
      origine,
    );
  }
}
