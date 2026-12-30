import { randomUUID } from 'node:crypto';
import {
  type Achat,
  type Collection,
  type ConfigSociete,
  type Dossier,
  type Droits,
  type Facture,
  type LigneBanque,
  type LigneBis,
  type ModeSituation,
  type Modification,
  type Piece,
  REFUS_DROITS,
  type Reglage,
  buyT,
  definitifsChanges,
  dossierPourMode,
  dossierVide,
  dossierVisible,
  ficheSocietePermise,
  fichiersVisibles,
  SUIVIS,
  invT,
  journalBis,
  num,
  numeroBis,
  permet,
  refusDefinitifs,
  refusLigneBis,
  refusModification,
  refusModeles,
  refusSituation,
  refusVentilationBanque,
  refusVentilationHt,
  seulementNotesFrais,
} from '@compta/engine';
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ErreurApi, introuvable } from '../commun/erreurs';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  type Fiche,
  type Forme,
  type Ligne,
  ValeurRefusee,
  decomposer,
  inclusions,
  nettoyer,
  pourCreation,
  recomposer,
  relations,
} from './champs';
import { actionHistorique, estSuivie } from './historique';
import { COLLECTIONS, LISTES, REGLAGES } from './tables';

/** Identifiant de fiche accepté (règle de la v1). */
export const ID_FICHE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

/** Un nouvel identifiant, comme la v1 les crée : 32 caractères hexadécimaux. */
export const nouvelId = (): string => randomUUID().replace(/-/g, '');

/** Demande d'écriture refusée (même code qu'en v1). */
export const demandeInvalide = (): ErreurApi => new ErreurApi(400, 'invalid_argument');

/** La fiche à modifier a disparu : même code, avec la raison en clair. */
export const ficheSupprimee = (): ErreurApi =>
  new ErreurApi(400, 'invalid_argument', 'cet élément a été supprimé entre-temps');

export const CODE_DOSSIER_CHANGE = 'conflict';
/** Écriture refusée : le dossier a changé depuis la version annoncée. */
export const dossierChange = (): ErreurApi =>
  new ErreurApi(
    409,
    CODE_DOSSIER_CHANGE,
    'Les données ont changé entre-temps : recharge la page et recommence.',
  );

/** Les fichiers joints à une fiche : `fichier`, `justif` ou `logo`, et le `fileId` d'un justificatif, à tout niveau. */
export function fichiersCites(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(fichiersCites);
  if (typeof v !== 'object' || v === null) return [];
  return Object.entries(v).flatMap(([cle, x]: [string, unknown]) => {
    const id =
      cle === 'fileId'
        ? x
        : ['fichier', 'justif', 'logo'].includes(cle) && (x as { id?: unknown } | null)?.id;
    return [...(typeof id === 'string' && id ? [id] : []), ...fichiersCites(x)];
  });
}

/** Le dossier d'une société et son compteur de modifications. */
export interface DossierLu {
  version: number;
  dossier: Dossier;
}

export interface ResultatEcriture {
  version: number;
  /** Pour chaque modification, l'identifiant de la fiche écrite (`null` pour un réglage). */
  ids: (string | null)[];
}

/** Les opérations de Prisma dont le rangement a besoin, quelle que soit la table. */
export interface Table {
  findMany(args: object): Promise<Ligne[]>;
  findUnique(args: object): Promise<Ligne | null>;
  create(args: object): Promise<Ligne>;
  createMany(args: object): Promise<{ count: number }>;
  update(args: object): Promise<Ligne>;
  deleteMany(args: object): Promise<{ count: number }>;
}

export type Client = PrismaService | Prisma.TransactionClient;

/** La table d'un modèle, par son nom (les listes d'une société se rangent toutes de la même façon). */
export const table = (client: Client, modele: string): Table =>
  (client as unknown as Record<string, Table>)[modele] as Table;

/** Ordre des identifiants comme en v1 (`Object.keys(...).sort()`), quel que soit le réglage de la base. */
const parId = (a: Ligne, b: Ligne): number =>
  (a.id as string) < (b.id as string) ? -1 : (a.id as string) > (b.id as string) ? 1 : 0;

/** Durée de garde d'un dossier lu, en secondes. Une écriture change la clé : il n'est jamais périmé. */
const GARDE_CACHE = 3600;

/**
 * @param origine qui a écrit, quand c'est une tâche de fond (`rapprochement`, `qonto`…) ; rien pour une personne
 */
type Ecouteur = (societeId: string, collections: ReadonlySet<Collection>, origine?: string) => void;

/** Options d'une écriture. */
export interface OptionsEcriture {
  /** N'écrire que si le dossier en est encore à cette version (sinon 409 `conflict`). */
  siVersion?: number;
  /** La tâche de fond qui écrit, dite aux écouteurs. */
  origine?: string;
  /** La personne qui écrit, pour l'historique des documents. */
  auteur?: string;
  /** Vrai pour un administrateur (super ou test) : il peut corriger les champs définitifs d'un salarié. */
  administrateur?: boolean;
  /** Les autorisations de la personne sur cette société ; rien, ou `null` : elle peut tout modifier. */
  droits?: Droits | null;
  /** L'onglet Situation de la personne ; `null` : fermé. Absent : une tâche du logiciel, sans limite. */
  situation?: ModeSituation | null;
  /** Son identifiant : un compte limité peut toujours joindre un fichier qu'il a envoyé lui-même. */
  identifiant?: string;
}

/**
 * Lecture et écriture des données d'une société.
 *
 * Le moteur comptable travaille sur un « dossier » : les douze listes de la
 * v1 et les quatre réglages, plus ce que la v2 y ajoute. Ce service le reconstruit à partir des tables,
 * et applique les modifications que le moteur (ou un écran) demande.
 */
@Injectable()
export class DossierService {
  private readonly console = new Logger(DossierService.name);
  private readonly ecouteurs: Ecouteur[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Prévient après chaque écriture réussie (sert à relancer le rapprochement automatique). */
  apresEcriture(ecouteur: Ecouteur): void {
    this.ecouteurs.push(ecouteur);
  }

  private cleCache(societeId: string, version: number): string {
    // « 4 » : la forme du dossier a changé (onglet Situation), les anciennes copies ne servent plus
    return `compta:dossier:4:${societeId}:${version}`;
  }

  async version(societeId: string): Promise<number> {
    const s = await this.prisma.societe.findUnique({
      where: { id: societeId },
      select: { version: true },
    });
    if (!s) throw new ErreurApi(404, 'societe', 'Société introuvable');
    return s.version;
  }

  /**
   * Le dossier complet d'une société.
   *
   * Il est gardé dans Redis sous son numéro de version : tant que rien n'est
   * écrit, les calculs suivants ne relisent pas la base.
   */
  async lire(societeId: string): Promise<DossierLu> {
    const version = await this.version(societeId);
    try {
      const garde = await this.redis.client.get(this.cleCache(societeId, version));
      if (garde) return { version, dossier: JSON.parse(garde) as Dossier };
    } catch {
      // Redis indisponible : on lit la base
    }
    // une seule photo de la base : toutes les listes sont lues dans le même état
    const lu = await this.prisma.$transaction((tx) => this.lireDans(tx, societeId), {
      isolationLevel: 'RepeatableRead',
      timeout: 30_000,
    });
    try {
      await this.redis.client.set(
        this.cleCache(societeId, lu.version),
        JSON.stringify(lu.dossier),
        'EX',
        GARDE_CACHE,
      );
    } catch {
      // sans cache, le résultat reste juste
    }
    return lu;
  }

  /** Le dossier tel que ce compte peut le lire : ce que montrent les écrans qui lui sont ouverts. */
  async lirePour(
    societeId: string,
    droits: Droits | null,
    situation: ModeSituation | null,
  ): Promise<DossierLu> {
    const { version, dossier } = await this.lire(societeId);
    return { version, dossier: dossierPourMode(dossierVisible(dossier, droits), situation) };
  }

  /** Les fichiers que ce compte peut ouvrir ; `null` : tous ceux de la société. */
  async fichiersOuverts(
    societeId: string,
    droits: Droits | null,
    situation: ModeSituation | null,
  ): Promise<Set<string> | null> {
    if (droits) return fichiersVisibles((await this.lire(societeId)).dossier, droits);
    if (situation !== 'seule') return null;
    return new Set(fichiersCites((await this.lirePour(societeId, null, situation)).dossier));
  }

  /**
   * Le dossier d'une société lu avec ce client, sans passer par le cache : sert
   * à relire, dans une transaction en cours, ce qu'elle vient d'écrire.
   */
  async lireDans(client: Client, societeId: string): Promise<DossierLu> {
    const societe = await table(client, 'societe').findUnique({ where: { id: societeId } });
    if (!societe) throw new ErreurApi(404, 'societe', 'Société introuvable');
    const dossier = dossierVide();
    for (const collection of COLLECTIONS) {
      const { modele, forme } = LISTES[collection];
      const lignes = await table(client, modele).findMany({
        where: { societeId },
        ...(inclusions(forme) ? { include: inclusions(forme) } : {}),
      });
      // comme en v1 : fiches dans l'ordre de leur identifiant, et `id` en tête de fiche
      (dossier[collection] as unknown[]) = lignes
        .sort(parId)
        .map((l) => ({ id: l.id as string, ...recomposer(forme, l) }));
    }
    dossier.cfg = recomposer(REGLAGES.societe.forme, societe);
    for (const reglage of [
      'taux',
      'ouverture',
      'social',
      'fiscal',
      'modeles',
      'situation',
    ] as const) {
      const { modele, forme, dossier: nom } = REGLAGES[reglage];
      const ligne = await table(client, modele).findUnique({
        where: { societeId },
        ...(inclusions(forme) ? { include: inclusions(forme) } : {}),
      });
      (dossier[nom] as Fiche) = ligne ? recomposer(forme, ligne) : {};
    }
    return { version: societe.version as number, dossier };
  }

  /** Une fiche d'une liste, ou `null`. */
  async fiche(
    societeId: string,
    collection: Collection,
    id: string,
    client: Client = this.prisma,
  ): Promise<Fiche | null> {
    const { modele, forme } = LISTES[collection];
    const ligne = await table(client, modele).findUnique({
      where: { societeId_id: { societeId, id } },
      ...(inclusions(forme) ? { include: inclusions(forme) } : {}),
    });
    return ligne ? recomposer(forme, ligne) : null;
  }

  /** Une fiche, seulement si ce compte peut la lire, et telle qu'il peut la lire. */
  async fichePour(
    societeId: string,
    collection: Collection,
    id: string,
    droits: Droits | null,
    situation: ModeSituation | null,
  ): Promise<Fiche | null> {
    if (!droits && (situation === 'plus' || (!situation && collection !== 'banqueBis')))
      return this.fiche(societeId, collection, id);
    const { dossier } = await this.lirePour(societeId, droits, situation);
    const vue = (dossier[collection] as { id: string }[]).find((x) => x.id === id);
    return vue ? { ...vue } : null;
  }

  /**
   * Applique des modifications, toutes ou aucune, dans l'ordre donné.
   *
   * Les écritures d'une même société passent l'une après l'autre (comme en
   * v1, où le serveur traitait une demande à la fois).
   */
  async appliquer(
    societeId: string,
    modifications: readonly Modification[],
    {
      siVersion,
      origine,
      auteur,
      administrateur = false,
      droits = null,
      situation,
      identifiant,
    }: OptionsEcriture = {},
  ): Promise<ResultatEcriture> {
    const propres = modifications.map((m) => this.verifier(m));
    for (const m of propres) {
      const refus =
        refusModification(droits, m) ??
        (situation === undefined ? null : refusSituation(situation, m));
      if (refus) throw new ErreurApi(403, 'droits', refus);
    }
    await this.verifierFichiers(societeId, droits, situation ?? null, propres, identifiant);
    const resultat = await this.prisma.$transaction(
      async (tx) => {
        // ce changement de version verrouille la société jusqu'à la fin de la transaction
        const { version } = await tx.societe.update({
          where: { id: societeId },
          data: { version: { increment: 1 } },
          select: { version: true },
        });
        // demande faite d'après un dossier qui a changé depuis : rien n'est écrit
        if (siVersion != null && version !== siVersion + 1) throw dossierChange();
        const ids: (string | null)[] = [];
        const histoire: Prisma.HistoriqueDocumentCreateManyInput[] = [];
        const par = auteur ?? 'Automatique';
        for (const m of await this.numeroter(tx, societeId, propres)) {
          // une tâche de fond n'écrit pas les fiches des salariés : seules les personnes sont limitées
          if (auteur && !administrateur) await this.verifierDefinitifs(tx, societeId, m);
          const ecrit = await this.ecrire(
            tx,
            societeId,
            await this.limiter(tx, societeId, droits, m),
          );
          ids.push(ecrit.id);
          if (ecrit.action && ecrit.id && m.op !== 'regler') {
            histoire.push({
              societeId,
              collection: m.collection,
              ficheId: ecrit.id,
              par,
              action: ecrit.action,
            });
          }
        }
        if (histoire.length) await tx.historiqueDocument.createMany({ data: histoire });
        return { version, ids };
      },
      { timeout: 60_000, maxWait: 20_000 },
    );
    const touchees = new Set<Collection>();
    for (const m of propres) if (m.op !== 'regler') touchees.add(m.collection);
    for (const ecouteur of this.ecouteurs) {
      try {
        ecouteur(societeId, touchees, origine);
      } catch (erreur) {
        this.console.warn(
          `Après écriture : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
        );
      }
    }
    return resultat;
  }

  /**
   * Lit le dossier, calcule des modifications et les enregistre — seulement si
   * rien n'a changé entre la lecture et l'écriture ; sinon le calcul est refait
   * sur le dossier à jour. Sert aux tâches de fond (lecture d'un justificatif,
   * rapprochement, Qonto), qui ne doivent jamais écraser ce qu'une personne
   * vient d'enregistrer.
   *
   * @param calcul rend les modifications à enregistrer (aucune : rien n'est écrit) et ce qu'il veut rendre
   */
  async transformer<T>(
    societeId: string,
    calcul: (dossier: Dossier) => { modifications: readonly Modification[]; resultat: T },
    origine?: string,
    essais = 5,
  ): Promise<T> {
    for (let essai = 1; ; essai++) {
      const { version, dossier } = await this.lire(societeId);
      const { modifications, resultat } = calcul(dossier);
      if (!modifications.length) return resultat;
      try {
        await this.appliquer(societeId, modifications, { siVersion: version, origine });
        return resultat;
      } catch (erreur) {
        if (
          !(erreur instanceof ErreurApi && erreur.code === CODE_DOSSIER_CHANGE) ||
          essai >= essais
        )
          throw erreur;
      }
    }
  }

  /**
   * Joindre un fichier à une facture le rend visible à qui voit la facture. Un compte limité ne peut
   * donc citer que des fichiers qu'il ouvre déjà, ou qu'il a envoyés lui-même.
   */
  private async verifierFichiers(
    societeId: string,
    droits: Droits | null,
    situation: ModeSituation | null,
    modifications: readonly Modification[],
    identifiant: string | undefined,
  ): Promise<void> {
    const cites = new Set(
      modifications.flatMap((m) => (m.op === 'supprimer' ? [] : fichiersCites(m.donnees))),
    );
    if (!cites.size) return;
    const visibles = await this.fichiersOuverts(societeId, droits, situation);
    if (!visibles) return;
    const inconnus = [...cites].filter((id) => !visibles.has(id));
    if (!inconnus.length) return;
    const siens = await this.prisma.fichier.count({
      where: { id: { in: inconnus }, societeId, deposePar: identifiant ?? '' },
    });
    if (siens !== inconnus.length) throw introuvable('Fichier introuvable');
  }

  /**
   * Ce qui dépend de ce qui est déjà enregistré, pour un compte limité : dans la fiche de la société,
   * ce qu'il ne peut pas changer garde sa valeur ; un document rangé par le comptable ne se retire plus.
   */
  private async limiter(
    tx: Prisma.TransactionClient,
    societeId: string,
    droits: Droits | null,
    m: Modification,
  ): Promise<Modification> {
    if (!droits) return m;
    if (m.op === 'supprimer' && m.collection === 'pieces' && !permet(droits, 'achats', 'faire')) {
      const p = (await this.fiche(societeId, 'pieces', m.id, tx)) as Partial<Piece> | null;
      if (p?.bankId || p?.achatId) throw new ErreurApi(403, 'droits', REFUS_DROITS.range);
    }
    if (m.op !== 'regler' && seulementNotesFrais(droits))
      await this.exigerNoteFrais(tx, societeId, m);
    if (m.op !== 'regler' || m.reglage !== 'societe') return m;
    const ligne = await table(tx, 'societe').findUnique({ where: { id: societeId } });
    const reelle = ligne ? (recomposer(REGLAGES.societe.forme, ligne) as ConfigSociete) : {};
    return { ...m, donnees: ficheSocietePermise(droits, reelle, m.donnees) };
  }

  /**
   * Qui prépare la paie sans avoir les achats n'écrit que des notes de frais : l'achat déjà
   * enregistré doit en être une, et une pièce ne se relie ou ne se détache que d'une note.
   */
  private async exigerNoteFrais(
    tx: Prisma.TransactionClient,
    societeId: string,
    m: Exclude<Modification, { op: 'regler' }>,
  ): Promise<void> {
    const achat = async (id: string | null | undefined): Promise<Partial<Achat> | null> =>
      id ? await this.fiche(societeId, 'achats', id, tx) : null;
    const refuser = (): never => {
      throw new ErreurApi(403, 'droits', REFUS_DROITS.rien('achats'));
    };
    if (m.collection === 'achats' && m.op !== 'ajouter') {
      const a = await achat(m.id);
      if (a && !a.avance) refuser();
    }
    if (m.collection === 'pieces' && m.op === 'modifier') {
      const p = (await this.fiche(societeId, 'pieces', m.id, tx)) as Partial<Piece> | null;
      const avant = await achat(p?.achatId);
      const { achatId } = m.donnees as Partial<Piece>;
      const apres = await achat(achatId);
      if (p?.bankId || (avant && !avant.avance) || (achatId && !apres?.avance)) refuser();
    }
  }

  /**
   * Donne leur numéro de pièce aux nouvelles lignes de Banque bis : BQ-2026-0001, BQ-2026-0002… dans
   * l'ordre des dates, une suite par journal et par année. Le compteur ne redescend jamais : le numéro
   * d'une ligne supprimée n'est pas redonné. Une ligne déjà numérotée garde son numéro.
   */
  private async numeroter(
    tx: Prisma.TransactionClient,
    societeId: string,
    modifications: readonly Modification[],
  ): Promise<readonly Modification[]> {
    const suite = [...modifications];
    const aNumeroter: { rang: number; ligne: Partial<LigneBis> }[] = [];
    for (const [rang, m] of modifications.entries()) {
      if (m.op === 'regler' || m.op === 'supprimer' || m.collection !== 'banqueBis') continue;
      const ligne = m.donnees as Partial<LigneBis>;
      if (ligne.numero || (m.op === 'modifier' && !('numero' in ligne))) continue;
      const { numero: _vide, ...reste } = ligne;
      const avant = m.op === 'ajouter' ? null : await this.fiche(societeId, 'banqueBis', m.id, tx);
      const numero = (avant as Partial<LigneBis> | null)?.numero;
      if (numero || m.op === 'modifier') {
        suite[rang] = { ...m, donnees: { ...reste, ...(numero ? { numero } : {}) } };
      } else if (/^\d{4}-/.test(ligne.date ?? '')) {
        aNumeroter.push({ rang, ligne: reste });
      }
    }
    if (!aNumeroter.length) return suite;
    const tapes = suite.flatMap((m) =>
      m.op !== 'regler' && m.op !== 'supprimer' && m.collection === 'banqueBis'
        ? [(m.donnees as Partial<LigneBis>).numero ?? '']
        : [],
    );
    const pris = new Set(
      [
        ...tapes,
        ...(
          await tx.ligneBis.findMany({
            where: { societeId, numero: { not: null } },
            select: { numero: true },
          })
        ).map((l) => l.numero ?? ''),
      ].map((n) => n.toUpperCase()),
    );
    const compteurs = new Map(
      (await tx.compteurBis.findMany({ where: { societeId } })).map((c) => [
        `${c.journal}:${c.annee}`,
        c.dernier,
      ]),
    );
    const touches = new Map<string, { journal: string; annee: number }>();
    aNumeroter.sort(
      (a, b) =>
        Number((a.ligne.date ?? '') > (b.ligne.date ?? '')) -
          Number((a.ligne.date ?? '') < (b.ligne.date ?? '')) || a.rang - b.rang,
    );
    for (const { rang, ligne } of aNumeroter) {
      const journal = journalBis(ligne);
      const annee = num((ligne.date ?? '').slice(0, 4));
      const cle = `${journal}:${annee}`;
      let dernier = compteurs.get(cle) ?? 0;
      let numero: string;
      do numero = numeroBis(journal, annee, ++dernier);
      while (pris.has(numero));
      compteurs.set(cle, dernier);
      touches.set(cle, { journal, annee });
      const m = suite[rang] as Extract<Modification, { op: 'ajouter' | 'remplacer' }>;
      suite[rang] = { ...m, donnees: { ...ligne, numero } };
    }
    for (const [cle, { journal, annee }] of touches) {
      const dernier = compteurs.get(cle) ?? 0;
      await tx.compteurBis.upsert({
        where: { societeId_journal_annee: { societeId, journal, annee } },
        create: { societeId, journal, annee, dernier },
        update: { dernier },
      });
    }
    return suite;
  }

  /** Vérifie la forme d'une modification et nettoie ses données (voir `nettoyer`). */
  private verifier(m: Modification): Modification {
    try {
      if (m.op === 'regler') {
        if (!Object.hasOwn(REGLAGES, m.reglage)) throw new ValeurRefusee('réglage inconnu');
        return { ...m, donnees: this.fichePropre(m.donnees) };
      }
      if (!Object.hasOwn(LISTES, m.collection)) throw new ValeurRefusee('liste inconnue');
      if (m.op !== 'ajouter' && (typeof m.id !== 'string' || !ID_FICHE.test(m.id))) {
        throw new ValeurRefusee('identifiant invalide');
      }
      return m.op === 'supprimer' ? m : { ...m, donnees: this.fichePropre(m.donnees) };
    } catch (erreur) {
      if (erreur instanceof ValeurRefusee) throw demandeInvalide();
      throw erreur;
    }
  }

  private fichePropre(donnees: unknown): Fiche {
    if (typeof donnees !== 'object' || donnees === null || Array.isArray(donnees)) {
      throw new ValeurRefusee('une fiche est un objet');
    }
    return nettoyer(donnees) as Fiche;
  }

  private async ecrire(
    tx: Prisma.TransactionClient,
    societeId: string,
    m: Modification,
  ): Promise<{ id: string | null; action?: string }> {
    if (m.op === 'regler') {
      await this.regler(tx, societeId, m.reglage, m.donnees as Fiche);
      return { id: null };
    }
    const { modele, forme } = LISTES[m.collection];
    const suivie = estSuivie(m.collection);
    switch (m.op) {
      case 'ajouter': {
        const id = nouvelId();
        this.verifierV2(m.collection, m.donnees as Fiche, m.donnees as Fiche);
        await this.poser(tx, modele, forme, societeId, id, m.donnees as Fiche);
        return { id, action: suivie ? 'Créé' : undefined };
      }
      case 'remplacer': {
        const fiche = m.donnees as Fiche;
        this.verifierV2(m.collection, fiche, fiche);
        const ancienne = suivie ? await this.fiche(societeId, m.collection, m.id, tx) : null;
        await this.poser(tx, modele, forme, societeId, m.id, fiche);
        return { id: m.id, action: suivie ? actionHistorique(ancienne, fiche) : undefined };
      }
      case 'modifier': {
        const ancienne = await this.fiche(societeId, m.collection, m.id, tx);
        // comme en v1 : on ne modifie pas une fiche qui n'existe pas
        if (!ancienne) throw ficheSupprimee();
        // les champs donnés remplacent les anciens, en entier (ce que faisait l'écran de la v1)
        const fiche = { ...ancienne, ...(m.donnees as Fiche) };
        this.verifierV2(m.collection, m.donnees as Fiche, fiche);
        await this.poser(tx, modele, forme, societeId, m.id, fiche);
        return { id: m.id, action: suivie ? actionHistorique(ancienne, fiche) : undefined };
      }
      case 'supprimer':
        await table(tx, modele).deleteMany({ where: { societeId, id: m.id } });
        return { id: m.id, action: suivie ? 'Supprimé' : undefined };
    }
  }

  /**
   * Champs propres à la v2 : une ventilation doit porter sur des comptes connus
   * et tomber juste au centime, et un suivi être l'un de ceux qui existent. Une ligne de Banque bis
   * est vérifiée en entier.
   *
   * @param donnees ce qui est envoyé (seuls les champs présents sont vérifiés)
   * @param fiche la fiche telle qu'elle sera enregistrée
   */
  private verifierV2(collection: Collection, donnees: Fiche, fiche: Fiche): void {
    if (collection === 'banqueBis') {
      const refus = refusLigneBis(fiche);
      if (refus) throw new ErreurApi(400, 'banque_bis', refus);
      return;
    }
    if (!estSuivie(collection)) return;
    const { suivi, remarque, ventilation } = donnees;
    if (suivi != null && !(SUIVIS as readonly unknown[]).includes(suivi)) throw demandeInvalide();
    if (remarque != null && (typeof remarque !== 'string' || remarque.length > 10_000)) {
      throw demandeInvalide();
    }
    if (ventilation == null) return;
    if (collection === 'pieces') throw demandeInvalide();
    const document = { id: '', ...fiche } as unknown as Facture & Achat & LigneBanque;
    const refus =
      collection === 'banque'
        ? refusVentilationBanque(document, ventilation)
        : collection === 'factures'
          ? refusVentilationHt('vente', ventilation, invT(document).ht)
          : refusVentilationHt('achat', ventilation, buyT(document).ht);
    if (refus) throw new ErreurApi(400, 'ventilation', refus);
  }

  /** Refuse de changer un champ définitif déjà rempli d'un salarié (matricule, date d'entrée…). */
  private async verifierDefinitifs(
    tx: Prisma.TransactionClient,
    societeId: string,
    m: Modification,
  ): Promise<void> {
    if (m.op === 'regler' || m.collection !== 'salaries') return;
    if (m.op !== 'remplacer' && m.op !== 'modifier') return;
    const ancienne = await this.fiche(societeId, 'salaries', m.id, tx);
    if (!ancienne) return;
    const nouvelle = m.op === 'modifier' ? { ...ancienne, ...m.donnees } : m.donnees;
    const changes = definitifsChanges(ancienne, nouvelle);
    if (changes.length) throw new ErreurApi(403, 'definitif', refusDefinitifs(changes));
  }

  /** L'historique d'un document, du plus récent au plus ancien (200 actions au plus). */
  async historique(
    societeId: string,
    collection: Collection,
    ficheId: string,
  ): Promise<{ le: string; par: string; action: string }[]> {
    const L = await this.prisma.historiqueDocument.findMany({
      where: { societeId, collection, ficheId },
      orderBy: { id: 'desc' },
      take: 200,
    });
    return L.map(({ le, par, action }) => ({ le: le.toISOString(), par, action }));
  }

  /** Écrit une fiche entière à la place de l'ancienne (lignes filles comprises). */
  private async poser(
    tx: Prisma.TransactionClient,
    modele: string,
    forme: Forme,
    societeId: string,
    id: string,
    fiche: Fiche,
  ): Promise<void> {
    const t = table(tx, modele);
    const ancienne = await t.findUnique({
      where: { societeId_id: { societeId, id } },
      select: { creeLe: true },
    });
    if (ancienne) await t.deleteMany({ where: { societeId, id } });
    await t.create({
      data: {
        ...pourCreation(forme, decomposer(forme, fiche)),
        societeId,
        id,
        ...(ancienne ? { creeLe: ancienne.creeLe } : {}),
      },
    });
  }

  private async regler(
    tx: Prisma.TransactionClient,
    societeId: string,
    reglage: Reglage,
    fiche: Fiche,
  ): Promise<void> {
    if (reglage === 'modeles') {
      const refus = refusModeles(fiche);
      if (refus) throw new ErreurApi(400, 'modele', refus);
    }
    const { modele, forme } = REGLAGES[reglage];
    const donnees = pourCreation(forme, decomposer(forme, fiche));
    if (reglage === 'societe') {
      await table(tx, modele).update({ where: { id: societeId }, data: donnees });
      return;
    }
    await table(tx, modele).deleteMany({ where: { societeId } });
    await table(tx, modele).create({ data: { ...donnees, societeId } });
  }
}

/** Toutes les formes connues, pour vérifier qu'elles collent au schéma de la base. */
export function formesConnues(): {
  modele: string;
  forme: Forme;
  filles: ReturnType<typeof relations>;
}[] {
  return [...Object.values(LISTES), ...Object.values(REGLAGES)].map(({ modele, forme }) => ({
    modele,
    forme,
    filles: relations(forme),
  }));
}
