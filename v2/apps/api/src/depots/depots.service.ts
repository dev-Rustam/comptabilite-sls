import {
  LIEN_DEPOTS_MAX,
  LIEN_HEURES,
  type Personne,
  clePersonne,
  depotDePiece,
  lireDepot,
  messagesLien,
  personneDuNom,
  personnesEntreprise,
} from '@compta/engine';
import { Injectable, Logger } from '@nestjs/common';
import type { LienDepot } from '@prisma/client';
import type { Request } from 'express';
import { ErreurApi, MESSAGES, introuvable, invalide } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import type { Compte, ContexteRequete } from '../commun/requete';
import { DossierService } from '../dossier/dossier.service';
import { lireCorps } from '../fichiers/fichiers.controller';
import { FichiersService } from '../fichiers/fichiers.service';
import { TAILLE_FICHIER_MAX, TYPES } from '../fichiers/signatures';
import { LectureService } from '../lecture/lecture.service';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { LIMITES, Limites } from '../securite/limites.service';
import { empreinte, nouveauJeton } from '../securite/secrets';
import { Taches } from '../taches/taches';

/** Un lien tel que le voit celui qui l'a créé : jamais le jeton, sauf à la création. */
export interface VueLien {
  id: string;
  /** À qui il est destiné ; vide : chacun écrit son nom. */
  nom: string;
  creeLe: string;
  expireLe: string;
  depots: number;
}

/** Ce que voit la personne qui ouvre le lien : rien d'autre de la société que son nom. */
export interface AccueilDepot {
  societe: string;
  nom: string;
  expireLe: string;
}

const FORME_JETON = /^[A-Za-z0-9_-]{43}$/;
const UNE_HEURE_MS = 3600e3;
/** Extensions acceptées par un lien : un ticket est une photo, un PDF ou une facture électronique. */
const REFUSEES: ReadonlySet<string> = new Set(['.doc', '.docx', '.xls', '.xlsx']);

const vue = (l: LienDepot): VueLien => ({
  id: l.id,
  nom: l.nom ?? '',
  creeLe: l.creeLe.toISOString(),
  expireLe: l.expireLe.toISOString(),
  depots: l.depots,
});

/**
 * Les liens temporaires de dépôt : créés par un compte qui peut écrire dans la
 * société, ouverts sans compte par un salarié.
 *
 * Un lien ne donne que le droit de déposer. Le jeton est tiré au hasard (256
 * bits) et seule son empreinte est gardée ; il s'éteint après 24 heures, quand
 * on l'arrête, ou quand il a reçu tous ses justificatifs.
 */
@Injectable()
export class DepotsService {
  private readonly console = new Logger(DepotsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dossiers: DossierService,
    private readonly fichiers: FichiersService,
    private readonly lecture: LectureService,
    private readonly taches: Taches,
    private readonly limites: Limites,
    private readonly journal: Journal,
    private readonly horloge: Horloge,
  ) {}

  // ───────────── côté société ─────────────

  /** Les liens encore ouverts d'une société, le plus récent d'abord. */
  async lister(societeId: string): Promise<VueLien[]> {
    const L = await this.prisma.lienDepot.findMany({
      where: { societeId, arreteLe: null, expireLe: { gt: this.horloge.maintenant() } },
      orderBy: { creeLe: 'desc' },
    });
    return L.map(vue);
  }

  /** @param cle la personne choisie (`clePersonne`), ou vide si plusieurs personnes s'en servent */
  async creer(
    societeId: string,
    cle: string,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<VueLien & { jeton: string }> {
    let qui: Personne | undefined;
    if (cle) {
      const { dossier } = await this.dossiers.lire(societeId);
      qui = personnesEntreprise(dossier)
        .flatMap((g) => g.personnes)
        .find((p) => clePersonne(p) === cle);
      if (!qui) throw invalide('Cette personne n’est plus dans la société.', 'personne');
    }
    const maintenant = this.horloge.maintenant();
    const jeton = nouveauJeton();
    const lien = await this.prisma.lienDepot.create({
      data: {
        societeId,
        empreinte: empreinte(jeton),
        genre: qui?.genre,
        personne: qui?.id,
        nom: qui?.nom,
        creePar: compte.identifiant,
        creeLe: maintenant,
        expireLe: new Date(maintenant.getTime() + LIEN_HEURES * UNE_HEURE_MS),
      },
    });
    await this.noter('lien de dépôt créé', lien, compte, origine);
    return { ...vue(lien), jeton };
  }

  async arreter(
    societeId: string,
    id: string,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const lien = await this.prisma.lienDepot.findFirst({ where: { id, societeId } });
    if (!lien) throw introuvable();
    if (lien.arreteLe) return;
    await this.prisma.lienDepot.update({
      where: { id },
      data: { arreteLe: this.horloge.maintenant() },
    });
    await this.noter('lien de dépôt arrêté', lien, compte, origine);
  }

  private noter(
    motif: string,
    lien: LienDepot,
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    return this.journal.noter(
      {
        type: 'fichier',
        motif,
        identifiant: compte.identifiant,
        utilisateurId: compte.id,
        societeId: lien.societeId,
        details: { lien: lien.id },
      },
      origine,
    );
  }

  // ───────────── côté salarié, sans compte ─────────────

  /**
   * Le lien d'un jeton, s'il marche encore. Faux, expiré ou arrêté : même
   * réponse, et l'adresse qui insiste est bloquée un moment.
   */
  private async ouvert(jeton: string, ip: string): Promise<LienDepot> {
    const essais = 'depot:ip:' + ip;
    if (await this.limites.atteinte(essais, LIMITES.liensRates, LIMITES.fenetreLiensRates))
      throw new ErreurApi(429, 'rate', MESSAGES.tropDEssais, { 'Retry-After': '900' });
    const lien = FORME_JETON.test(jeton)
      ? await this.prisma.lienDepot.findUnique({ where: { empreinte: empreinte(jeton) } })
      : null;
    if (!lien || lien.arreteLe || lien.expireLe <= this.horloge.maintenant()) {
      await this.limites.noter(essais, LIMITES.fenetreLiensRates);
      throw new ErreurApi(410, 'lien', messagesLien.fini);
    }
    return lien;
  }

  async accueil(jeton: string, ip: string): Promise<AccueilDepot> {
    const lien = await this.ouvert(jeton, ip);
    const societe = await this.prisma.societe.findUniqueOrThrow({
      where: { id: lien.societeId },
      select: { nom: true, nomProvisoire: true },
    });
    return {
      societe: societe.nom || societe.nomProvisoire || 'ta société',
      nom: lien.nom ?? '',
      expireLe: lien.expireLe.toISOString(),
    };
  }

  /**
   * Reçoit un justificatif. Le lien et la saisie sont vérifiés avant de lire le
   * fichier ; ensuite il est contrôlé comme les autres, rangé, puis lu en tâche
   * de fond. Rien de ce qui est lu n'est rendu à la personne.
   */
  async deposer(
    jeton: string,
    ip: string,
    nomFichier: string,
    saisie: Record<string, unknown>,
    requete: Request,
  ): Promise<{ recu: true }> {
    const lien = await this.ouvert(jeton, ip);
    const lu = lireDepot({ ...saisie, ...(lien.nom ? { nom: lien.nom } : {}) });
    if (!lu.ok) throw invalide(lu.message, 'saisie');
    const ext = this.fichiers.extensionAcceptee(nomFichier);
    if (REFUSEES.has(ext)) throw invalide(messagesLien.fichier, 'unsupported_type');

    // la place est prise d'abord : deux envois en même temps ne dépassent pas le nombre prévu
    const place = await this.prisma.lienDepot.updateMany({
      where: { id: lien.id, depots: { lt: LIEN_DEPOTS_MAX } },
      data: { depots: { increment: 1 } },
    });
    if (!place.count) throw new ErreurApi(410, 'plein', messagesLien.plein);

    let pieceId: string;
    try {
      const contenu = await lireCorps(requete, TAILLE_FICHIER_MAX);
      const { id } = await this.fichiers.deposer(
        lien.societeId,
        nomFichier,
        contenu,
        'lien ' + lien.id,
      );
      const { dossier } = await this.dossiers.lire(lien.societeId);
      const qui: Personne =
        lien.nom && lien.genre
          ? { genre: lien.genre as Personne['genre'], id: lien.personne ?? '', nom: lien.nom }
          : personneDuNom(dossier, lu.depot.nom);
      try {
        pieceId = await this.lecture.deposer(
          lien.societeId,
          { id, nom: nomFichier, type: (TYPES[ext] ?? '').split(';')[0] as string },
          null,
          depotDePiece(qui, lu.depot),
        );
      } catch (erreur) {
        await this.fichiers.retirer(lien.societeId, id);
        throw erreur;
      }
    } catch (erreur) {
      await this.prisma.lienDepot.updateMany({
        where: { id: lien.id, depots: { gt: 0 } },
        data: { depots: { decrement: 1 } },
      });
      throw erreur;
    }
    try {
      await this.taches.lancer('lecture', 'justificatif', {
        societeId: lien.societeId,
        pieceId,
        mode: 'depot',
        bankId: null,
      });
    } catch (erreur) {
      // le document est rangé : « Relire » le lira
      this.console.warn(
        `Lecture non prévue : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    }
    return { recu: true };
  }

  /** Efface les liens éteints depuis un mois ; rend leur nombre. */
  async purger(maintenant: Date): Promise<number> {
    const limite = new Date(maintenant.getTime() - 30 * 24 * UNE_HEURE_MS);
    return (await this.prisma.lienDepot.deleteMany({ where: { expireLe: { lt: limite } } })).count;
  }
}
