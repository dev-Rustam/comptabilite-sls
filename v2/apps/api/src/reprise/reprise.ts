import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Prisma, Role } from '@prisma/client';
import { ADMIN } from '../comptes/comptes.service';
import { rattacherLesSeuls } from '../cabinet/rattachement';
import { nomRole } from '../commun/requete';
import {
  type Fiche,
  type Json,
  decomposer,
  egal,
  pourCreation,
  relations,
} from '../dossier/champs';
import { type Client, type DossierService, table } from '../dossier/dossier.service';
import { COLLECTIONS_V1, LISTES, REGLAGES } from '../dossier/tables';
import { ID_FICHIER } from '../fichiers/signatures';
import { versDecimal } from '../prisma/decimal';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import { GARDE_JOURNAL_MOIS } from '../securite/journal.service';
import { PREFIXE_V1 } from '../securite/mots-de-passe';
import type { Secrets } from '../securite/secrets';
import { USAGE_TOTP } from '../securite/totp';
import {
  type AdminV1,
  type CompteV1,
  type DoubleAuthV1,
  SANS_MOT_DE_PASSE,
  adminDeV1,
  compteDeV1,
  empreinteCompte,
} from './comptes';
import { type Comptage, type Totaux, compter, dossierDeV1, totaux } from './controle';
import { type BilanCopie, type FichierRepris, copierFichiers } from './fichiers';
import {
  type DonneesV1,
  ErreurReprise,
  type LigneJournalV1,
  SOCIETE_PRINCIPALE_V1,
  type SocieteV1,
  estFiche,
  lireV1,
} from './lecture-v1';

/**
 * Reprise des données de la v1 dans la base de la v2.
 *
 * Principes :
 * - tant que la bascule n'est pas faite, la v1 fait foi : après une reprise
 *   réussie, tout ce qui vient de la v1 est dans la v2, à l'identique ;
 * - la reprise est rejouable : elle remplace ce qu'elle avait repris, sans
 *   jamais créer de doublon (les identifiants de la v1 sont gardés) ;
 * - elle ne détruit rien sans accord : si une société ou un compte a été
 *   modifié dans la v2 depuis la dernière reprise, rien n'est écrit tant que
 *   `remplacer` n'est pas demandé ;
 * - tout est écrit d'un seul coup (une transaction), et relu avant d'être
 *   validé : à la moindre différence avec la v1, rien n'est gardé ;
 * - ce qui n'existe que dans la v2 (autres sociétés, autres comptes) n'est
 *   jamais touché, et les fichiers de la v1 sont seulement lus.
 */

export interface OptionsReprise {
  /** Dossier des données de la v1 (celui qui contient `db.json`). */
  source: string;
  /** Essai à blanc : rien n'est écrit, la reprise dit seulement ce qu'elle ferait. */
  essai?: boolean;
  /** Remplace par les données de la v1 ce qui a été modifié dans la v2. */
  remplacer?: boolean;
  /** L'heure qu'il est (pour les tests). */
  maintenant?: Date;
}

export interface ServicesReprise {
  prisma: PrismaService;
  redis: RedisService;
  dossiers: DossierService;
  secrets: Secrets;
  /** Dossier des fichiers déposés de la v2. */
  dossierFichiers: string;
}

export type ActionSociete = 'creee' | 'mise-a-jour' | 'inchangee' | 'remplacee' | 'bloquee';

/** Ce que contient une société, d'un côté ou de l'autre. */
export interface EtatSociete {
  comptage: Comptage;
  fichiers: number;
  totaux: Totaux;
}

export interface RapportSociete {
  id: string;
  nom: string;
  action: ActionSociete;
  /** Ce que disent les fichiers de la v1. */
  avant: EtatSociete;
  /** Ce qui est relu de la base une fois la reprise écrite. Absent si rien n'a été écrit. */
  apres?: EtatSociete & {
    /** Fiches et réglages comparés un par un, et nombre de ceux qui sont identiques. */
    fiches: number;
    identiques: number;
    ecarts: string[];
  };
  /** Fiches où un caractère que la base ne sait pas garder a été retiré. */
  nettoyees: number;
}

export interface RapportComptes {
  /** Comptes de la v1 (sans l'administrateur principal). */
  v1: number;
  parRole: Record<'superadmin' | 'client' | 'comptable', number>;
  crees: string[];
  misAJour: string[];
  inchanges: number;
  /** Comptes repris auparavant et retirés de la v1 depuis : retirés aussi de la v2. */
  retires: string[];
  /** La double authentification de l'administrateur principal a-t-elle été reprise ? */
  admin: 'repris' | 'inchange' | 'bloque';
  /** L'administrateur principal a-t-il la double authentification dans la v1 ? */
  adminDoubleAuth: boolean;
  /** Comptes avec la double authentification, codes de secours, droits d'accès. */
  doubleAuth: number;
  codesSecours: number;
  acces: number;
  ecarts: string[];
}

export interface RapportFichiers {
  v1: number;
  octets: number;
  copies: number;
  dejaEnPlace: number;
  /** Fichiers attendus (cités par une fiche, ou notés par la v1) et absents du dossier. */
  manquants: string[];
  ecarts: string[];
}

export interface RapportJournal {
  v1: number;
  repris: number;
  dejaLa: number;
  tropAnciennes: number;
}

export interface Rapport {
  date: Date;
  source: string;
  essai: boolean;
  remplacer: boolean;
  /**
   * - `reussie` : tout est écrit, et relu à l'identique ;
   * - `ecarts` : le contrôle a trouvé une différence, rien n'a été gardé ;
   * - `refusee` : rien n'est écrit, la v2 contient des choses qui seraient écrasées ;
   * - `essai` : essai à blanc, rien n'est écrit.
   */
  etat: 'reussie' | 'ecarts' | 'refusee' | 'essai';
  societes: RapportSociete[];
  comptes: RapportComptes;
  fichiers: RapportFichiers;
  journal: RapportJournal;
  /** Ce qui n'existe que dans la v2 : laissé tel quel. */
  seulementV2: { societes: string[]; comptes: string[] };
  blocages: string[];
  remarques: string[];
  nonRepris: string[];
}

const SORTE_SOCIETE = 'societe';
const SORTE_COMPTE = 'compte';

/** Verrou de la base : une seule reprise à la fois. */
const VERROU = 520_170_122;

type ActionCompte = 'cree' | 'mis-a-jour' | 'inchange' | 'bloque';

/** Un compte de la v2, avec ce qui compte pour la reprise. */
interface CompteV2 {
  id: string;
  identifiant: string;
  principal: boolean;
  nom: string;
  role: Role;
  lecture: boolean;
  inscrit: boolean;
  motDePasse: string;
  generation: number;
  totpActif: boolean;
  totpSecret: string | null;
  totpDernierPas: number;
  derniereConnexion: Date | null;
  acces: { societeId: string }[];
  codesSecours: { hachage: string; utiliseLe: Date | null }[];
}

interface PlanSociete {
  v1: SocieteV1;
  nom: string;
  action: ActionSociete;
  /** Compteur de la société dans la v2 ; `null` si elle n'y est pas encore. */
  versionV2: number | null;
  /** Compteur qu'elle aura après la reprise. */
  version: number;
}

interface PlanCompte {
  v1: CompteV1;
  action: ActionCompte;
  existant: CompteV2 | null;
  /** Sociétés autorisées qui existent vraiment. */
  societes: string[];
}

interface Plan {
  societes: PlanSociete[];
  comptes: PlanCompte[];
  admin: { v1: AdminV1; existant: CompteV2 | null; action: 'repris' | 'inchange' | 'bloque' };
  /** Comptes à retirer de la v2 : identifiant, et le compte s'il existe encore. */
  retires: { identifiant: string; existant: { id: string } | null }[];
  seulementV2: { societes: string[]; comptes: string[] };
  blocages: string[];
}

/** Le contrôle a trouvé une différence : la transaction est abandonnée. */
class ControleRate extends Error {}

const DATE_FR = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});

const pluriel = (n: number, mot: string): string => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** « 1 fiche absente », « 3 fiches absentes ». */
const nombreDeFiches = (n: number, adjectif: string): string =>
  n > 1 ? `${n} fiches ${adjectif}s` : `1 fiche ${adjectif}`;

const sha256 = (texte: string): string => createHash('sha256').update(texte).digest('hex');

const message = (erreur: unknown): string =>
  erreur instanceof Error ? erreur.message : String(erreur);

function* parPaquets<T>(liste: readonly T[], taille: number): Generator<T[]> {
  for (let i = 0; i < liste.length; i += taille) yield liste.slice(i, i + taille);
}

const memeEnsemble = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

const quelques = (ids: readonly string[]): string =>
  ids.slice(0, 5).join(', ') + (ids.length > 5 ? '…' : '');

/** Le nom d'une société tel que la v1 l'affiche dans sa liste. */
/**
 * Le compteur de modifications d'une société après son écriture : celui de la
 * v1 tant que la v2 ne l'a jamais utilisé ; sinon le suivant de la v2. Il ne
 * recule jamais et ne ressert jamais : aucune ancienne lecture gardée en
 * mémoire par l'API ne peut être prise pour la nouvelle.
 */
const versionSuivante = (versionV2: number | null, v1: SocieteV1): number =>
  versionV2 == null ? v1.version : Math.max(versionV2 + 1, v1.version);

function nomSociete(s: SocieteV1): string {
  const nom = s.reglages.societe?.nom;
  return (typeof nom === 'string' && nom) || s.nomProvisoire || 'Société sans nom';
}

/** Les fichiers cités par les fiches d'une société. */
function fichiersCites(s: SocieteV1): string[] {
  const cites: string[] = [];
  const ajouter = (v: Json | undefined): void => {
    if (typeof v === 'string' && ID_FICHIER.test(v)) cites.push(v);
  };
  const dans = (v: Json | undefined): void => {
    if (estFiche(v)) ajouter(v.id);
  };
  for (const p of Object.values(s.listes.pieces)) ajouter(p.fileId);
  for (const b of Object.values(s.listes.banque)) dans(b.justif);
  for (const a of Object.values(s.listes.achats)) dans(a.justif);
  for (const f of Object.values(s.listes.factures)) dans(f.fichier);
  for (const d of Object.values(s.listes.documents)) dans(d.fichier);
  return cites;
}

/** Famille d'un événement du journal de la v1, d'après son motif (voir `logLogin` dans `server.js`). */
function typeJournal(motif: string | null): string {
  if (!motif) return 'connexion';
  if (motif.startsWith('compte créé')) return 'inscription';
  if (motif.startsWith('double authentification')) return 'double_auth';
  if (motif === 'tous les appareils déconnectés') return 'sessions';
  return 'connexion';
}

/**
 * Les lignes du journal de la v1, prêtes pour la base. L'identifiant d'une
 * ligne vient de son contenu : une ligne déjà reprise ne l'est pas deux fois.
 */
function lignesJournal(
  journal: readonly LigneJournalV1[],
  limite: Date,
): { lignes: Prisma.JournalSecuriteCreateManyInput[]; tropAnciennes: number } {
  const vues = new Map<string, number>();
  const lignes: Prisma.JournalSecuriteCreateManyInput[] = [];
  let tropAnciennes = 0;
  for (const l of journal) {
    const date = new Date(l.t);
    const contenu = JSON.stringify([l.t, l.ip, l.login, l.ok, l.motif, l.ua]);
    // deux lignes strictement identiques : la deuxième est numérotée, pour rester une ligne à part
    const rang = (vues.get(contenu) ?? 0) + 1;
    vues.set(contenu, rang);
    if (date < limite) {
      tropAnciennes++;
      continue;
    }
    lignes.push({
      id: 'v1' + sha256(`${rang}|${contenu}`).slice(0, 28),
      date,
      type: typeJournal(l.motif),
      succes: l.ok,
      motif: l.motif,
      identifiant: l.login,
      ip: l.ip,
      agent: l.ua,
    });
  }
  return { lignes, tropAnciennes };
}

const INCLURE_COMPTE = {
  acces: { select: { societeId: true } },
  codesSecours: { select: { hachage: true, utiliseLe: true } },
} as const;

/** Les codes de secours d'un compte qui n'ont pas encore servi. */
const codesRestants = (u: Pick<CompteV2, 'codesSecours'>): string[] =>
  u.codesSecours.filter((c) => c.utiliseLe == null).map((c) => c.hachage);

/** La double authentification d'un compte de la v2, telle qu'elle est en base. */
const etatDoubleAuth = (u: CompteV2): unknown[] => [
  u.totpActif,
  u.totpActif ? u.totpSecret : null,
  codesRestants(u).sort(),
];

/**
 * Empreinte de ce qu'une personne peut changer dans un compte de la v2 : si
 * elle n'est plus celle notée à la reprise, le compte a été modifié depuis.
 *
 * Le mot de passe n'en fait pas partie (la v2 le hache à nouveau, en argon2id,
 * à la première connexion) ; mais un changement de mot de passe ferme les
 * sessions, donc fait avancer le compteur de révocation, qui en fait partie.
 */
const etatCompte = (u: CompteV2): string =>
  sha256(
    JSON.stringify([
      u.nom,
      u.role,
      u.lecture,
      u.inscrit,
      u.generation,
      etatDoubleAuth(u),
      u.acces.map((a) => a.societeId).sort(),
    ]),
  );

/** Pour l'administrateur principal, seule la double authentification vient de la v1. */
const etatAdmin = (u: CompteV2): string => sha256(JSON.stringify(etatDoubleAuth(u)));

/** L'empreinte de l'état de l'administrateur quand `securite.json` n'existe pas. */
const EMPREINTE_ADMIN_SANS_FICHIER = empreinteCompte({ gen: 1 });

export class Reprise {
  constructor(private readonly services: ServicesReprise) {}

  /**
   * Lance la reprise.
   *
   * @throws ErreurReprise si le dossier de la v1 est illisible ou incomplet (rien n'est alors écrit)
   */
  async lancer(options: OptionsReprise): Promise<Rapport> {
    const { prisma, dossierFichiers } = this.services;
    const maintenant = options.maintenant ?? new Date();
    const essai = options.essai === true;
    const remplacer = options.remplacer === true;
    const donnees = lireV1(options.source);
    const remarques = [...donnees.remarques];
    const nonRepris = [...donnees.nonRepris];

    // ── ce que dit la v1 ──
    const comptes: CompteV1[] = [];
    for (const [identifiant, fiche] of Object.entries(donnees.comptes ?? {})) {
      const compte = compteDeV1(identifiant, fiche, remarques, nonRepris);
      if (compte) comptes.push(compte);
    }
    const admin = adminDeV1(donnees.admin, nonRepris);
    const parSociete = new Map<string, number>();
    for (const f of donnees.fichiers) {
      parSociete.set(f.societeId, (parSociete.get(f.societeId) ?? 0) + 1);
    }
    const avant = new Map<string, EtatSociete>();
    for (const s of donnees.societes) {
      const d = dossierDeV1(s);
      avant.set(s.id, {
        comptage: compter(d),
        fichiers: parSociete.get(s.id) ?? 0,
        totaux: totaux(d),
      });
      if (s.qonto && s.id !== SOCIETE_PRINCIPALE_V1) {
        remarques.push(
          `${s.fichier} : un état Qonto existe pour cette société, mais la v1 ne synchronise que la société principale. Il n'est pas repris.`,
        );
      }
    }
    const limiteJournal = new Date(maintenant);
    limiteJournal.setMonth(limiteJournal.getMonth() - GARDE_JOURNAL_MOIS);
    const journal = lignesJournal(donnees.journal, limiteJournal);

    // ── ce qui serait fait ──
    const plan = await this.planifier(prisma, donnees, comptes, admin, remplacer);
    const societesDuPlan = (p: Plan): RapportSociete[] =>
      p.societes.map((s) => ({
        id: s.v1.id,
        nom: s.nom,
        action: s.action,
        avant: avant.get(s.v1.id) as EtatSociete,
        nettoyees: s.v1.nettoyees,
      }));
    const rapport: Rapport = {
      date: maintenant,
      source: options.source,
      essai,
      remplacer,
      etat: plan.blocages.length ? 'refusee' : 'essai',
      societes: societesDuPlan(plan),
      comptes: this.rapportComptes(plan, comptes),
      fichiers: {
        v1: donnees.fichiers.length,
        octets: donnees.fichiers.reduce((s, f) => s + f.taille, 0),
        copies: 0,
        dejaEnPlace: 0,
        manquants: this.fichiersManquants(donnees, remarques),
        ecarts: [],
      },
      journal: {
        v1: donnees.journal.length,
        repris: 0,
        dejaLa: 0,
        tropAnciennes: journal.tropAnciennes,
      },
      seulementV2: plan.seulementV2,
      blocages: plan.blocages,
      remarques,
      nonRepris,
    };
    if (plan.blocages.length) return rapport;

    // ── les fichiers d'abord : sans effet tant que la base ne les connaît pas ──
    const connus = await this.fichiersConnus(
      prisma,
      donnees.fichiers.map((f) => f.id),
    );
    let copie: BilanCopie;
    try {
      copie = await copierFichiers(
        donnees.fichiers,
        dossierFichiers,
        new Map([...connus].map(([id, f]) => [id, f.empreinte])),
        essai,
      );
    } catch (erreur) {
      throw new ErreurReprise(
        `Impossible de copier les fichiers dans « ${dossierFichiers} » : ${message(erreur)}. Rien n'a été écrit dans la base.`,
      );
    }
    rapport.fichiers.copies = copie.copies;
    rapport.fichiers.dejaEnPlace = copie.dejaEnPlace;
    if (essai) return rapport;

    // ── la base, d'un seul coup ; tout est relu avant d'être validé ──
    try {
      await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${VERROU}::bigint)`;
          // l'état de la v2 est relu une fois le verrou pris : c'est lui qui compte
          const sous = await this.planifier(tx, donnees, comptes, admin, remplacer);
          if (sous.blocages.length) {
            throw new ErreurReprise(
              "La v2 a été modifiée pendant la reprise : rien n'a été écrit. Relance la commande.",
            );
          }
          for (const p of sous.societes) {
            if (p.action === 'inchangee') {
              // rien n'a bougé d'aucun côté : rien à récrire, si la v2 dit bien encore la même chose
              const etat = avant.get(p.v1.id) as EtatSociete;
              await this.verrouiller(tx, p);
              if (!(await this.verifierSociete(tx, p, etat, etat.fichiers)).ecarts.length) {
                await this.noterSociete(tx, p, maintenant);
                continue;
              }
              p.action = 'mise-a-jour';
              p.version = versionSuivante(p.versionV2, p.v1);
            }
            await this.ecrireSociete(tx, p, maintenant, remarques);
          }
          await this.ecrireFichiers(tx, copie);
          for (const p of sous.comptes) await this.ecrireCompte(tx, p, maintenant);
          await this.ecrireAdmin(tx, sous.admin, maintenant, remarques);
          for (const r of sous.retires) await this.retirerCompte(tx, r, maintenant);
          // la v1 n'a pas de « comptable de la société » : le seul comptable qui l'ouvre le devient
          await rattacherLesSeuls(tx);
          let repris = 0;
          for (const paquet of parPaquets(journal.lignes, 1000)) {
            repris += (await tx.journalSecurite.createMany({ data: paquet, skipDuplicates: true }))
              .count;
          }
          await tx.journalSecurite.create({
            data: {
              date: maintenant,
              type: 'reprise',
              motif: `données de la v1 reprises : ${pluriel(sous.societes.length, 'société')}, ${pluriel(comptes.length, 'compte')}, ${pluriel(copie.fichiers.length, 'fichier')}`,
              agent: 'import-v1',
            },
          });
          rapport.societes = societesDuPlan(sous);
          rapport.comptes = this.rapportComptes(sous, comptes);
          rapport.seulementV2 = sous.seulementV2;
          rapport.journal.repris = repris;
          rapport.journal.dejaLa = journal.lignes.length - repris;

          // ── contrôle : ce qui vient d'être écrit est relu comme l'API le lira ──
          const fichiersApres = await this.verifierFichiers(tx, copie.fichiers, rapport.fichiers);
          for (const [i, p] of sous.societes.entries()) {
            (rapport.societes[i] as RapportSociete).apres = await this.verifierSociete(
              tx,
              p,
              avant.get(p.v1.id) as EtatSociete,
              fichiersApres.get(p.v1.id) ?? 0,
            );
          }
          await this.verifierComptes(tx, sous, rapport.comptes);
          if (
            rapport.societes.some((s) => s.apres?.ecarts.length) ||
            rapport.comptes.ecarts.length ||
            rapport.fichiers.ecarts.length
          ) {
            throw new ControleRate();
          }
        },
        { timeout: 30 * 60_000, maxWait: 60_000 },
      );
    } catch (erreur) {
      if (!(erreur instanceof ControleRate)) throw erreur;
      rapport.etat = 'ecarts';
      return rapport;
    }
    rapport.etat = 'reussie';
    await this.viderCache(remarques);
    return rapport;
  }

  // ───────────── ce que dit la v1 ─────────────

  /** Les fichiers attendus et absents du dossier de la v1 : cités par une fiche, ou notés par la v1. */
  private fichiersManquants(donnees: DonneesV1, remarques: string[]): string[] {
    const proprietaire = new Map(donnees.fichiers.map((f) => [f.id, f.societeId]));
    const manquants = new Set(donnees.fichiersAbsents);
    let ailleurs = 0;
    for (const s of donnees.societes) {
      for (const id of new Set(fichiersCites(s))) {
        const a = proprietaire.get(id);
        if (a === undefined) manquants.add(id);
        else if (a !== s.id) ailleurs++;
      }
    }
    if (ailleurs) {
      remarques.push(
        (ailleurs > 1
          ? `${ailleurs} fichiers sont cités par une société et rangés dans une autre`
          : '1 fichier est cité par une société et rangé dans une autre') +
          ' : comme en v1, seuls ceux qui ont accès à cette autre société peuvent les ouvrir.',
      );
    }
    return [...manquants].sort();
  }

  // ───────────── ce qui serait fait ─────────────

  private async planifier(
    client: Client,
    donnees: DonneesV1,
    comptes: readonly CompteV1[],
    admin: AdminV1,
    remplacer: boolean,
  ): Promise<Plan> {
    const reprises = new Map(
      (await client.repriseV1.findMany()).map((r) => [`${r.sorte}:${r.cle}`, r]),
    );
    const blocages: string[] = [];
    const idsV1 = new Set(donnees.societes.map((s) => s.id));
    const dejaRepris = [...reprises.values()].filter(
      (r) => r.sorte === SORTE_COMPTE && r.cle !== ADMIN,
    );
    this.refuserCopieIncomplete(donnees, reprises, idsV1, dejaRepris.length);

    // ── sociétés ──
    const existantes = new Map(
      (
        await client.societe.findMany({
          select: { id: true, version: true, nom: true, nomProvisoire: true },
        })
      ).map((s) => [s.id, s]),
    );
    const societes: PlanSociete[] = [];
    for (const v1 of donnees.societes) {
      const existante = existantes.get(v1.id);
      const reprise = reprises.get(`${SORTE_SOCIETE}:${v1.id}`);
      const nom = nomSociete(v1);
      let raison = '';
      if (existante && reprise) {
        if (existante.version !== reprise.version) {
          raison = `elle a été modifiée dans la v2 depuis la reprise du ${DATE_FR.format(reprise.date)}`;
        }
      } else if (existante && (existante.version !== 0 || !(await this.vide(client, v1.id)))) {
        // (une société jamais écrite et sans fiche est une coquille vide, comme la
        // société principale que l'API crée à son premier démarrage)
        raison = 'elle contient déjà des données saisies dans la v2';
      }
      let action: ActionSociete = existante && reprise ? 'mise-a-jour' : 'creee';
      if (raison) {
        action = remplacer ? 'remplacee' : 'bloquee';
        if (!remplacer) blocages.push(`Société « ${nom} » (${v1.id}) : ${raison}.`);
      } else if (existante && reprise?.empreinte === v1.empreinte) {
        // ni le fichier de la v1 ni la société de la v2 n'ont bougé depuis la dernière reprise
        action = 'inchangee';
      }
      const versionV2 = existante ? existante.version : null;
      societes.push({
        v1,
        nom,
        action,
        versionV2,
        version: action === 'inchangee' ? (versionV2 as number) : versionSuivante(versionV2, v1),
      });
    }

    // ── comptes ──
    const logins = new Set(comptes.map((c) => c.identifiant));
    const utilisateurs = new Map(
      (await client.utilisateur.findMany({ include: INCLURE_COMPTE })).map((u) => [
        u.identifiant,
        u as CompteV2,
      ]),
    );
    const planComptes: PlanCompte[] = [];
    for (const v1 of comptes) {
      const existant = utilisateurs.get(v1.identifiant) ?? null;
      const reprise = reprises.get(`${SORTE_COMPTE}:${v1.identifiant}`);
      const autorisees = v1.societes.filter((id) => idsV1.has(id));
      let raison = '';
      if (existant?.principal) raison = "c'est l'administrateur principal de la v2";
      else if (existant && !reprise) {
        raison = 'un compte du même nom a été créé dans la v2';
      } else if (existant && reprise && etatCompte(existant) !== reprise.etat) {
        raison = `il a été modifié dans la v2 depuis la reprise du ${DATE_FR.format(reprise.date)}`;
      } else if (!existant && reprise) {
        raison = `il a été supprimé dans la v2 depuis la reprise du ${DATE_FR.format(reprise.date)}`;
      }
      let action: ActionCompte;
      if (raison && (!remplacer || existant?.principal)) {
        action = 'bloque';
        blocages.push(`Compte « ${v1.identifiant} » : ${raison}.`);
      } else if (!existant) action = 'cree';
      else if (
        !raison &&
        reprise?.empreinte === v1.empreinte &&
        this.identique(existant, v1, autorisees, true)
      ) {
        // ni la v1 ni la v2 n'ont changé ce compte depuis la dernière reprise
        action = 'inchange';
      } else action = 'mis-a-jour';
      planComptes.push({ v1, action, existant, societes: autorisees });
    }

    // ── comptes repris auparavant, et retirés de la v1 depuis ──
    const retires: Plan['retires'] = [];
    for (const r of dejaRepris) {
      if (logins.has(r.cle)) continue;
      const u = utilisateurs.get(r.cle);
      const existant = u && !u.principal ? u : null;
      if (existant && etatCompte(existant) !== r.etat && !remplacer) {
        blocages.push(
          `Compte « ${r.cle} » : il a été retiré de la v1, mais modifié dans la v2 depuis la reprise du ${DATE_FR.format(r.date)}.`,
        );
        continue;
      }
      retires.push({ identifiant: r.cle, existant: existant ? { id: existant.id } : null });
    }

    // ── l'administrateur principal : seule sa double authentification vient de la v1 ──
    const adminExistant = utilisateurs.get(ADMIN) ?? null;
    const repriseAdmin = reprises.get(`${SORTE_COMPTE}:${ADMIN}`);
    let actionAdmin: Plan['admin']['action'] = 'repris';
    if (adminExistant) {
      const meme = this.memeDoubleAuth(adminExistant, admin.doubleAuth);
      const modifieV2 = repriseAdmin
        ? etatAdmin(adminExistant) !== repriseAdmin.etat
        : adminExistant.totpActif && !meme;
      if (modifieV2 && !remplacer) {
        actionAdmin = 'bloque';
        blocages.push(
          repriseAdmin
            ? `Administrateur principal : sa double authentification a été modifiée dans la v2 depuis la reprise du ${DATE_FR.format(repriseAdmin.date)}.`
            : 'Administrateur principal : il a déjà activé la double authentification dans la v2.',
        );
      } else if (meme && repriseAdmin?.empreinte === admin.empreinte) actionAdmin = 'inchange';
    }

    return {
      societes,
      comptes: planComptes,
      admin: { v1: admin, existant: adminExistant, action: actionAdmin },
      retires,
      seulementV2: {
        societes: [...existantes.values()]
          .filter((s) => !idsV1.has(s.id))
          .map((s) => `${s.nom || s.nomProvisoire || 'Société sans nom'} (${s.id})`)
          .sort(),
        comptes: [...utilisateurs.values()]
          .filter(
            (u) =>
              !u.principal &&
              !logins.has(u.identifiant) &&
              !reprises.has(`${SORTE_COMPTE}:${u.identifiant}`),
          )
          .map((u) => u.identifiant)
          .sort(),
      },
      blocages,
    };
  }

  /**
   * Un fichier de la v1 déjà repris et qui n'est plus là : la copie du dossier
   * est incomplète. Mieux vaut s'arrêter que retirer de la v2 ce qui manque.
   */
  private refuserCopieIncomplete(
    donnees: DonneesV1,
    reprises: ReadonlyMap<string, { cle: string; sorte: string; empreinte: string; date: Date }>,
    idsV1: ReadonlySet<string>,
    comptesDejaRepris: number,
  ): void {
    const fin = "la copie du dossier de la v1 est sans doute incomplète. Rien n'a été écrit.";
    for (const r of reprises.values()) {
      if (r.sorte === SORTE_SOCIETE && !idsV1.has(r.cle)) {
        throw new ErreurReprise(
          `La société « ${r.cle} », reprise le ${DATE_FR.format(r.date)}, n'est plus dans le dossier : ${fin}`,
        );
      }
    }
    const principale = reprises.get(`${SORTE_SOCIETE}:${SOCIETE_PRINCIPALE_V1}`);
    if (principale?.empreinte && !donnees.presents.db) {
      throw new ErreurReprise(
        `db.json avait été repris le ${DATE_FR.format(principale.date)} et n'est plus dans le dossier : ${fin}`,
      );
    }
    if (comptesDejaRepris && !donnees.presents.utilisateurs) {
      throw new ErreurReprise(
        `Des comptes avaient été repris et utilisateurs.json n'est plus dans le dossier : ${fin}`,
      );
    }
    const admin = reprises.get(`${SORTE_COMPTE}:${ADMIN}`);
    if (admin && admin.empreinte !== EMPREINTE_ADMIN_SANS_FICHIER && !donnees.presents.securite) {
      throw new ErreurReprise(
        `securite.json avait été repris le ${DATE_FR.format(admin.date)} et n'est plus dans le dossier : ${fin}`,
      );
    }
  }

  /** Aucune fiche dans aucune liste de la société. */
  private async vide(client: Client, societeId: string): Promise<boolean> {
    for (const collection of COLLECTIONS_V1) {
      const lignes = await table(client, LISTES[collection].modele).findMany({
        where: { societeId },
        take: 1,
        select: { id: true },
      });
      if (lignes.length) return false;
    }
    return true;
  }

  private memeDoubleAuth(u: CompteV2, da: DoubleAuthV1): boolean {
    if (u.totpActif !== (da.secret != null)) return false;
    if (da.secret == null) return true;
    return (
      this.services.secrets.dechiffrer(u.totpSecret, USAGE_TOTP) === da.secret &&
      memeEnsemble(codesRestants(u), da.codes)
    );
  }

  /**
   * Le compte de la v2 dit-il la même chose que celui de la v1 ?
   *
   * @param dejaRepris vrai si le compte vient d'une reprise précédente et n'a pas changé depuis :
   *   un mot de passe que la v2 a haché à nouveau (en argon2id) est alors le même mot de passe
   */
  private identique(
    u: CompteV2,
    v1: CompteV1,
    societes: readonly string[],
    dejaRepris: boolean,
  ): boolean {
    return (
      u.nom === v1.nom &&
      u.role === v1.role &&
      u.lecture === v1.lecture &&
      u.inscrit === v1.inscrit &&
      memeEnsemble(
        u.acces.map((a) => a.societeId),
        societes,
      ) &&
      this.memeDoubleAuth(u, v1.doubleAuth) &&
      (u.motDePasse === v1.motDePasse ||
        (dejaRepris && u.motDePasse !== SANS_MOT_DE_PASSE && !u.motDePasse.startsWith(PREFIXE_V1)))
    );
  }

  private rapportComptes(plan: Plan, comptes: readonly CompteV1[]): RapportComptes {
    const parRole = { superadmin: 0, client: 0, comptable: 0 };
    for (const c of comptes) {
      const role = nomRole(c.role);
      // (les autres rôles n'existent pas en v1)
      if (role === 'superadmin' || role === 'client' || role === 'comptable') parRole[role]++;
    }
    const de = (action: ActionCompte): string[] =>
      plan.comptes.filter((p) => p.action === action).map((p) => p.v1.identifiant);
    return {
      v1: comptes.length,
      parRole,
      crees: de('cree'),
      misAJour: de('mis-a-jour'),
      inchanges: de('inchange').length,
      retires: plan.retires.filter((r) => r.existant).map((r) => r.identifiant),
      admin: plan.admin.action,
      adminDoubleAuth: plan.admin.v1.doubleAuth.secret != null,
      doubleAuth:
        comptes.filter((c) => c.doubleAuth.secret != null).length +
        (plan.admin.v1.doubleAuth.secret != null ? 1 : 0),
      codesSecours:
        comptes.reduce((s, c) => s + c.doubleAuth.codes.length, 0) +
        plan.admin.v1.doubleAuth.codes.length,
      acces: plan.comptes.reduce((s, p) => s + p.societes.length, 0),
      ecarts: [],
    };
  }

  private async fichiersConnus(
    client: Client,
    ids: readonly string[],
  ): Promise<Map<string, { societeId: string; taille: number; empreinte: string | null }>> {
    const connus = new Map<
      string,
      { societeId: string; taille: number; empreinte: string | null }
    >();
    for (const paquet of parPaquets(ids, 5000)) {
      for (const f of await client.fichier.findMany({ where: { id: { in: paquet } } })) {
        connus.set(f.id, f);
      }
    }
    return connus;
  }

  // ───────────── écriture ─────────────

  /** Remplace tout le contenu d'une société par celui de la v1. */
  private async ecrireSociete(
    tx: Prisma.TransactionClient,
    p: PlanSociete,
    maintenant: Date,
    remarques: string[],
  ): Promise<void> {
    const { v1 } = p;
    const societeId = v1.id;
    const forme = REGLAGES.societe.forme;
    const fiche = {
      ...pourCreation(forme, decomposer(forme, v1.reglages.societe ?? {})),
      nomProvisoire: v1.nomProvisoire,
      version: p.version,
    };
    if (p.versionV2 == null) await tx.societe.create({ data: { ...fiche, id: societeId } });
    else await this.verrouiller(tx, p, fiche);

    for (const collection of COLLECTIONS_V1) {
      const { modele, forme: f } = LISTES[collection];
      const t = table(tx, modele);
      if (p.versionV2 != null) await t.deleteMany({ where: { societeId } });
      const fiches = v1.listes[collection];
      const lignes = Object.keys(fiches)
        .sort()
        .map((id) => ({
          ...pourCreation(f, decomposer(f, fiches[id] as Fiche)),
          societeId,
          id,
        }));
      // fiches avec des lignes filles (lignes de facture, détail d'un bulletin…) : une par une ;
      // toutes les autres (les opérations bancaires, souvent des milliers) par paquets
      const noms = relations(f).map((r) => r.relation);
      const avecFilles = (l: Record<string, unknown>): boolean => noms.some((n) => n in l);
      for (const data of lignes.filter(avecFilles)) await t.create({ data });
      const simples = lignes.filter((l) => !avecFilles(l));
      for (const paquet of parPaquets(simples, 500)) await t.createMany({ data: paquet });
    }

    for (const reglage of ['taux', 'ouverture', 'social'] as const) {
      const { modele, forme: f } = REGLAGES[reglage];
      await table(tx, modele).deleteMany({ where: { societeId } });
      const doc = v1.reglages[reglage];
      if (doc) {
        await table(tx, modele).create({
          data: { ...pourCreation(f, decomposer(f, doc)), societeId },
        });
      }
    }

    // les associés et le capital saisis dans « Bilan et liasse » n'existent pas en v1 : ils restent.
    // Le bilan d'ouverture, lui, vient d'être remplacé : il n'est plus « lu dans le FEC ».
    await tx.dossierFiscal.updateMany({ where: { societeId }, data: { sourceOuverture: null } });

    // l'historique parlait des documents qui viennent d'être remplacés
    await tx.historiqueDocument.deleteMany({ where: { societeId } });
    await tx.qontoCompte.deleteMany({ where: { societeId } });
    await tx.qontoEtat.deleteMany({ where: { societeId } });
    if (v1.qonto && societeId === SOCIETE_PRINCIPALE_V1) {
      await this.ecrireQonto(tx, societeId, v1.qonto, remarques);
    }

    await this.noterSociete(tx, p, maintenant);
  }

  /**
   * Écrit la ligne d'une société déjà là, seulement si personne n'y a touché
   * depuis qu'on l'a regardée. Cette écriture la verrouille aussi jusqu'à la
   * fin de la reprise : une saisie faite au même moment dans la v2 attend.
   */
  private async verrouiller(
    tx: Prisma.TransactionClient,
    p: PlanSociete,
    donnees: Prisma.SocieteUncheckedUpdateManyInput = { version: p.version },
  ): Promise<void> {
    const { count } = await tx.societe.updateMany({
      where: { id: p.v1.id, version: p.versionV2 as number },
      data: donnees,
    });
    if (!count) {
      throw new ErreurReprise(
        `La société « ${p.nom} » a été modifiée pendant la reprise : rien n'a été écrit. Relance la commande.`,
      );
    }
  }

  /** Note ce qui vient d'être repris pour une société, et le compteur où la reprise la laisse. */
  private async noterSociete(
    tx: Prisma.TransactionClient,
    p: PlanSociete,
    maintenant: Date,
  ): Promise<void> {
    const cle = { sorte: SORTE_SOCIETE, cle: p.v1.id };
    const suivi = { empreinte: p.v1.empreinte, version: p.version, date: maintenant };
    await tx.repriseV1.upsert({
      where: { sorte_cle: cle },
      create: { ...cle, ...suivi },
      update: suivi,
    });
  }

  /** L'état de la synchronisation Qonto (`config/qonto` de la v1). La prochaine synchronisation le réécrit. */
  private async ecrireQonto(
    tx: Prisma.TransactionClient,
    societeId: string,
    q: Fiche,
    remarques: string[],
  ): Promise<void> {
    const texte = (v: Json | undefined): string | null => (typeof v === 'string' ? v : null);
    const { lastSync, lastTry, error, dernier, comptes, ...reste } = q;
    await tx.qontoEtat.create({
      data: {
        societeId,
        lastSync: texte(lastSync),
        lastTry: texte(lastTry),
        error: texte(error),
        ...(estFiche(dernier) ? { dernier } : {}),
      },
    });
    if (Array.isArray(comptes)) {
      await tx.qontoCompte.createMany({
        data: comptes.filter(estFiche).map((c, rang) => ({
          societeId,
          rang,
          nom: texte(c.nom),
          iban: texte(c.iban),
          solde: typeof c.solde === 'number' ? versDecimal(c.solde) : null,
        })),
      });
    }
    if (Object.keys(reste).length) {
      remarques.push(
        `État Qonto : ce qui n'est pas connu est laissé de côté (${Object.keys(reste).join(', ')}). La prochaine synchronisation réécrit cet état.`,
      );
    }
  }

  /** Note dans la base les fichiers copiés : c'est ce qui dit à quelle société chacun appartient. */
  private async ecrireFichiers(tx: Prisma.TransactionClient, copie: BilanCopie): Promise<void> {
    const connus = await this.fichiersConnus(
      tx,
      copie.fichiers.map((f) => f.id),
    );
    const nouveaux = copie.fichiers.filter((f) => !connus.has(f.id));
    for (const paquet of parPaquets(nouveaux, 1000)) await tx.fichier.createMany({ data: paquet });
    for (const f of copie.fichiers) {
      const connu = connus.get(f.id);
      if (
        connu &&
        (connu.societeId !== f.societeId ||
          connu.taille !== f.taille ||
          connu.empreinte !== f.empreinte)
      ) {
        const { id, ...donnees } = f;
        await tx.fichier.update({ where: { id }, data: donnees });
      }
    }
  }

  private doubleAuthPourBase(da: DoubleAuthV1): {
    totpActif: boolean;
    totpSecret: string | null;
    totpEnAttente: string | null;
    totpDernierPas: number;
  } {
    const { secrets } = this.services;
    return {
      totpActif: da.secret != null,
      totpSecret: da.secret != null ? secrets.chiffrer(da.secret, USAGE_TOTP) : null,
      totpEnAttente: da.enAttente != null ? secrets.chiffrer(da.enAttente, USAGE_TOTP) : null,
      totpDernierPas: da.dernierPas,
    };
  }

  private async remplacerCodes(
    tx: Prisma.TransactionClient,
    utilisateurId: string,
    codes: readonly string[],
  ): Promise<void> {
    await tx.codeSecours.deleteMany({ where: { utilisateurId } });
    await tx.codeSecours.createMany({
      data: codes.map((hachage) => ({ utilisateurId, hachage })),
    });
  }

  /** Note ce qui vient d'être repris pour un compte, et l'état où la reprise le laisse dans la v2. */
  private async noterCompte(
    tx: Prisma.TransactionClient,
    identifiant: string,
    empreinte: string,
    maintenant: Date,
  ): Promise<void> {
    const u = (await tx.utilisateur.findUniqueOrThrow({
      where: { identifiant },
      include: INCLURE_COMPTE,
    })) as CompteV2;
    const cle = { sorte: SORTE_COMPTE, cle: identifiant };
    const suivi = {
      empreinte,
      etat: identifiant === ADMIN ? etatAdmin(u) : etatCompte(u),
      date: maintenant,
    };
    await tx.repriseV1.upsert({
      where: { sorte_cle: cle },
      create: { ...cle, ...suivi },
      update: suivi,
    });
  }

  private async ecrireCompte(
    tx: Prisma.TransactionClient,
    p: PlanCompte,
    maintenant: Date,
  ): Promise<void> {
    const { v1, existant } = p;
    if (p.action === 'inchange' && existant) {
      // rien n'a changé : seules la dernière connexion et le dernier code accepté avancent
      const derniere =
        v1.derniereConnexion &&
        (!existant.derniereConnexion || existant.derniereConnexion < v1.derniereConnexion)
          ? v1.derniereConnexion
          : null;
      const pas = Math.max(existant.totpDernierPas, v1.doubleAuth.dernierPas);
      if (derniere || pas !== existant.totpDernierPas) {
        await tx.utilisateur.update({
          where: { id: existant.id },
          data: { ...(derniere ? { derniereConnexion: derniere } : {}), totpDernierPas: pas },
        });
      }
      await this.noterCompte(tx, v1.identifiant, v1.empreinte, maintenant);
      return;
    }
    const donnees = {
      nom: v1.nom,
      role: v1.role,
      lecture: v1.lecture,
      inscrit: v1.inscrit,
      motDePasse: v1.motDePasse,
      derniereConnexion: v1.derniereConnexion,
      ...(v1.creeLe ? { creeLe: v1.creeLe } : {}),
      ...this.doubleAuthPourBase(v1.doubleAuth),
    };
    let utilisateurId: string;
    if (existant) {
      // le compte change : ses sessions ouvertes dans la v2 sont fermées, et le compteur
      // de révocation ne recule jamais (une ancienne session ne peut pas revivre)
      utilisateurId = existant.id;
      await tx.utilisateur.update({
        where: { id: existant.id },
        data: {
          ...donnees,
          // (ni le dernier code accepté : un code déjà servi dans la v2 ne peut pas resservir)
          totpDernierPas: Math.max(existant.totpDernierPas, v1.doubleAuth.dernierPas),
          generation: Math.max(existant.generation, v1.generation) + 1,
        },
      });
      await tx.session.deleteMany({ where: { utilisateurId } });
      await tx.accesSociete.deleteMany({
        where: { utilisateurId, societeId: { notIn: p.societes } },
      });
      if (donnees.role !== 'COMPTABLE')
        await tx.rattachement.deleteMany({ where: { comptableId: utilisateurId } });
    } else {
      utilisateurId = (
        await tx.utilisateur.create({
          data: { ...donnees, identifiant: v1.identifiant, generation: v1.generation },
          select: { id: true },
        })
      ).id;
    }
    await tx.accesSociete.createMany({
      data: p.societes.map((societeId) => ({ utilisateurId, societeId })),
      // un accès déjà là garde les autorisations choisies par le comptable
      skipDuplicates: true,
    });
    await this.remplacerCodes(tx, utilisateurId, v1.doubleAuth.codes);
    await this.noterCompte(tx, v1.identifiant, v1.empreinte, maintenant);
  }

  /**
   * L'administrateur principal : son mot de passe vient de COMPTA_PASSWORD,
   * seule sa double authentification est reprise.
   */
  private async ecrireAdmin(
    tx: Prisma.TransactionClient,
    p: Plan['admin'],
    maintenant: Date,
    remarques: string[],
  ): Promise<void> {
    const { v1, existant } = p;
    if (!existant) {
      const { id } = await tx.utilisateur.create({
        data: {
          identifiant: ADMIN,
          nom: 'Administrateur',
          role: 'SUPERADMIN',
          principal: true,
          motDePasse: SANS_MOT_DE_PASSE,
          generation: v1.generation,
          ...this.doubleAuthPourBase(v1.doubleAuth),
        },
        select: { id: true },
      });
      await this.remplacerCodes(tx, id, v1.doubleAuth.codes);
      remarques.push(
        "L'administrateur principal n'existait pas encore dans la v2 : son mot de passe (COMPTA_PASSWORD) sera posé au prochain démarrage de l'API.",
      );
    } else if (this.memeDoubleAuth(existant, v1.doubleAuth)) {
      const pas = Math.max(existant.totpDernierPas, v1.doubleAuth.dernierPas);
      if (pas !== existant.totpDernierPas) {
        await tx.utilisateur.update({ where: { id: existant.id }, data: { totpDernierPas: pas } });
      }
    } else {
      // sa double authentification change : ses sessions ouvertes dans la v2 sont fermées
      await tx.utilisateur.update({
        where: { id: existant.id },
        data: {
          ...this.doubleAuthPourBase(v1.doubleAuth),
          totpDernierPas: Math.max(existant.totpDernierPas, v1.doubleAuth.dernierPas),
          generation: Math.max(existant.generation, v1.generation) + 1,
        },
      });
      await tx.session.deleteMany({ where: { utilisateurId: existant.id } });
      await this.remplacerCodes(tx, existant.id, v1.doubleAuth.codes);
    }
    await this.noterCompte(tx, ADMIN, v1.empreinte, maintenant);
  }

  /** Un compte repris auparavant et retiré de la v1 depuis : il n'a plus accès à la v2 non plus. */
  private async retirerCompte(
    tx: Prisma.TransactionClient,
    r: Plan['retires'][number],
    maintenant: Date,
  ): Promise<void> {
    if (r.existant) {
      await tx.utilisateur.delete({ where: { id: r.existant.id } });
      await tx.journalSecurite.create({
        data: {
          date: maintenant,
          type: 'compte',
          motif: 'compte retiré (il a été retiré de la v1)',
          identifiant: r.identifiant,
          utilisateurId: r.existant.id,
          agent: 'import-v1',
        },
      });
    }
    await tx.repriseV1.deleteMany({ where: { sorte: SORTE_COMPTE, cle: r.identifiant } });
  }

  // ───────────── contrôle ─────────────

  /** Oublie les dossiers gardés en mémoire par l'API (Redis) : elle relira la base. */
  private async viderCache(remarques: string[]): Promise<void> {
    const redis = this.services.redis.client;
    try {
      let curseur = '0';
      do {
        const [suivant, cles] = await redis.scan(
          curseur,
          'MATCH',
          'compta:dossier:*',
          'COUNT',
          500,
        );
        curseur = suivant;
        if (cles.length) await redis.del(...cles);
      } while (curseur !== '0');
    } catch (erreur) {
      remarques.push(
        `La mémoire de l'API (Redis) n'a pas pu être vidée : redémarre Redis puis l'API avant d'ouvrir la v2. (${message(erreur)})`,
      );
    }
  }

  /** Relit une société comme l'API la lira, et la compare, fiche par fiche, à la v1. */
  private async verifierSociete(
    tx: Prisma.TransactionClient,
    p: PlanSociete,
    avant: EtatSociete,
    fichiers: number,
  ): Promise<NonNullable<RapportSociete['apres']>> {
    const attendu = dossierDeV1(p.v1);
    const { version, dossier } = await this.services.dossiers.lireDans(tx, p.v1.id);
    const ecarts: string[] = [];
    let fiches = 0;
    let identiques = 0;
    for (const collection of COLLECTIONS_V1) {
      const voulues = attendu[collection] as { id: string }[];
      const relues = new Map((dossier[collection] as { id: string }[]).map((f) => [f.id, f]));
      const differentes: string[] = [];
      const manquantes: string[] = [];
      for (const f of voulues) {
        const r = relues.get(f.id);
        if (!r) manquantes.push(f.id);
        else if (egal(f, r)) identiques++;
        else differentes.push(f.id);
        relues.delete(f.id);
      }
      fiches += voulues.length;
      if (manquantes.length) {
        ecarts.push(
          `${collection} : ${nombreDeFiches(manquantes.length, 'absente')} de la v2 (${quelques(manquantes)})`,
        );
      }
      if (differentes.length) {
        ecarts.push(
          `${collection} : ${nombreDeFiches(differentes.length, 'différente')} (${quelques(differentes)})`,
        );
      }
      if (relues.size) {
        ecarts.push(
          `${collection} : ${pluriel(relues.size, 'fiche')} en trop dans la v2 (${quelques([...relues.keys()])})`,
        );
      }
    }
    for (const [nom, cle] of [
      ['fiche de la société', 'cfg'],
      ['taux de paie', 'taux'],
      ["bilan d'ouverture", 'ouv'],
      ['organismes sociaux', 'soc'],
    ] as const) {
      fiches++;
      if (egal(attendu[cle], dossier[cle])) identiques++;
      else ecarts.push(`réglage « ${nom} » différent`);
    }
    if (version !== p.version) {
      ecarts.push(`compteur de modifications : ${version} au lieu de ${p.version}`);
    }
    const etat: EtatSociete = { comptage: compter(dossier), fichiers, totaux: totaux(dossier) };
    if (!egal(avant.totaux, etat.totaux)) {
      ecarts.push("les totaux (chiffre d'affaires, TVA, banque) ne sont pas les mêmes");
    }
    if (fichiers !== avant.fichiers) {
      ecarts.push(`fichiers : ${fichiers} dans la v2 pour ${avant.fichiers} dans la v1`);
    }
    const ligne = await tx.societe.findUnique({
      where: { id: p.v1.id },
      select: { nomProvisoire: true },
    });
    if ((ligne?.nomProvisoire ?? null) !== p.v1.nomProvisoire) {
      ecarts.push('nom provisoire différent');
    }
    return { ...etat, fiches, identiques, ecarts };
  }

  /** Chaque fichier repris est-il noté dans la base et présent sur le disque, à la bonne taille ? */
  private async verifierFichiers(
    tx: Prisma.TransactionClient,
    fichiers: readonly FichierRepris[],
    rapport: RapportFichiers,
  ): Promise<Map<string, number>> {
    const connus = await this.fichiersConnus(
      tx,
      fichiers.map((f) => f.id),
    );
    const parSociete = new Map<string, number>();
    const fautifs: string[] = [];
    for (const f of fichiers) {
      const connu = connus.get(f.id);
      const surDisque = await stat(join(this.services.dossierFichiers, f.id)).catch(() => null);
      if (
        connu?.societeId === f.societeId &&
        connu.empreinte === f.empreinte &&
        surDisque?.size === f.taille
      ) {
        parSociete.set(f.societeId, (parSociete.get(f.societeId) ?? 0) + 1);
      } else {
        fautifs.push(f.id);
      }
    }
    if (fautifs.length) {
      rapport.ecarts.push(
        `${pluriel(fautifs.length, 'fichier')} mal repris (${quelques(fautifs)})`,
      );
    }
    return parSociete;
  }

  /** Chaque compte de la v1 est-il dans la v2, avec le même rôle, les mêmes accès et la même double authentification ? */
  private async verifierComptes(
    tx: Prisma.TransactionClient,
    plan: Plan,
    rapport: RapportComptes,
  ): Promise<void> {
    const lire = async (identifiant: string): Promise<CompteV2 | null> =>
      await tx.utilisateur.findUnique({
        where: { identifiant },
        include: INCLURE_COMPTE,
      });
    for (const p of plan.comptes) {
      const u = await lire(p.v1.identifiant);
      if (!u) rapport.ecarts.push(`compte « ${p.v1.identifiant} » absent de la v2`);
      else if (!this.identique(u, p.v1, p.societes, p.action === 'inchange')) {
        rapport.ecarts.push(`compte « ${p.v1.identifiant} » différent de celui de la v1`);
      }
    }
    const admin = await lire(ADMIN);
    if (!admin?.principal || !this.memeDoubleAuth(admin, plan.admin.v1.doubleAuth)) {
      rapport.ecarts.push("l'administrateur principal n'a pas la double authentification de la v1");
    }
    for (const r of plan.retires) {
      if (await lire(r.identifiant)) {
        rapport.ecarts.push(`compte « ${r.identifiant} » retiré de la v1 mais encore dans la v2`);
      }
    }
  }
}
