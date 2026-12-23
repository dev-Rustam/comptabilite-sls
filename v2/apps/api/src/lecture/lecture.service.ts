import { randomInt } from 'node:crypto';
import { stat } from 'node:fs/promises';
import {
  type Dossier,
  type LecturePiece,
  type Modification,
  type OutilsLecture,
  type Piece,
  apresDepot,
  apresRelecture,
  matchBank,
  messageRelues,
  nouvellePiece,
  piecesARelire,
  rattachementApresLecture,
  readPiece,
} from '@compta/engine';
import { Injectable, Logger } from '@nestjs/common';
import { ErreurApi, introuvable } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import { Reseau } from '../commun/reseau';
import { Configuration } from '../config/configuration';
import { DossierService } from '../dossier/dossier.service';
import { FichiersService, MESSAGES_FICHIERS } from '../fichiers/fichiers.service';
import { SOCIETE_PRINCIPALE } from '../societes/societes.service';
import {
  ACTIVITE_PRINCIPALE,
  ErreurIa,
  type LectureIa,
  MESSAGES_IA,
  blocIa,
  consigneIa,
  demanderIa,
  paiementsIa,
  reponseIa,
} from './ia';
import { type Lancer, MESSAGES_OCR, lancer, ocrFile, programmeAbsent } from './ocr';
import { type AnalysePdf, analyserJustificatif, texteDesPages } from './pdf';

/** Comment un justificatif est lu : au dépôt, à la demande (« Relire »), ou en rattrapage des anciens. */
export type ModeLecture = 'depot' | 'relecture' | 'ancien';

/** Ce que rend la lecture d'un justificatif. */
export interface ResultatLecture {
  lue: boolean;
  rattachee: boolean;
  /** Le message à afficher après « Relire » (vide au dépôt). */
  message: string;
}

/**
 * Lecture des justificatifs sur le serveur : texte des PDF, factures
 * électroniques, OCR des photos et des scans, IA en secours. Tout est rangé
 * par société : un fichier d'une autre société est « introuvable ».
 */
@Injectable()
export class LectureService {
  private readonly journal = new Logger(LectureService.name);

  /** Lance `tesseract`, `convert` et `pdftoppm` (remplacé dans les tests). */
  lancer: Lancer = lancer;

  constructor(
    private readonly configuration: Configuration,
    private readonly dossiers: DossierService,
    private readonly fichiers: FichiersService,
    private readonly reseau: Reseau,
    private readonly horloge: Horloge,
  ) {}

  /** L'IA est réglée sur ce serveur (clé `ANTHROPIC_API_KEY`). */
  get iaConfiguree(): boolean {
    return !!this.configuration.iaCle;
  }

  private async chemin(societeId: string, fileId: string): Promise<string> {
    const f = await this.fichiers.cheminDe(societeId, fileId);
    const infos = await stat(f).catch(() => null);
    if (!infos?.isFile()) throw introuvable(MESSAGES_FICHIERS.introuvable);
    return f;
  }

  /** Le texte d'une photo ou d'un PDF scanné, lu par OCR. */
  async ocr(societeId: string, fileId: string): Promise<string> {
    const f = await this.chemin(societeId, fileId);
    try {
      return await ocrFile(this.lancer, f);
    } catch (erreur) {
      if (programmeAbsent(erreur)) throw new ErreurApi(501, 'no_ocr', MESSAGES_OCR.absent);
      this.journal.warn(
        `OCR de ${fileId} : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      throw new ErreurApi(500, 'ocr', MESSAGES_OCR.impossible);
    }
  }

  /**
   * Fait lire un document par l'IA (payant, à l'usage).
   *
   * @param d le dossier déjà lu, pour ne pas le relire
   */
  async ia(societeId: string, fileId: string, d?: Dossier): Promise<LectureIa> {
    if (!this.iaConfiguree) throw new ErreurIa(MESSAGES_IA.nonConfiguree, 'no_key');
    const f = await this.chemin(societeId, fileId).catch(() => {
      throw new ErreurIa(MESSAGES_IA.introuvable);
    });
    const dossier = d ?? (await this.dossiers.lire(societeId)).dossier;
    const bloc = await blocIa(this.lancer, f);
    const consigne = consigneIa(
      dossier.cfg,
      paiementsIa(dossier.banque),
      societeId === SOCIETE_PRINCIPALE ? ACTIVITE_PRINCIPALE : '',
    );
    const message = await demanderIa(
      {
        cle: this.configuration.iaCle,
        modele: this.configuration.iaModele,
        recuperer: (adresse, options) => this.reseau.recuperer(adresse, options),
      },
      bloc,
      consigne,
    );
    this.journal.log(
      `IA : ${fileId} lu (${message.usage.input_tokens} jetons en entrée, ${message.usage.output_tokens} en sortie)`,
    );
    return reponseIa(message, dossier.banque);
  }

  /** Ce dont le moteur a besoin pour lire un fichier rangé chez la société. */
  outils(societeId: string, d: Dossier, fileId: string): OutilsLecture {
    let lu: Promise<Buffer> | undefined;
    const octets = (): Promise<Buffer> => (lu ??= this.fichiers.contenu(societeId, fileId));
    // le PDF n'est ouvert qu'une fois, pour sa facture jointe et pour son texte
    let ouvert: Promise<AnalysePdf> | undefined;
    const pdf = (): Promise<AnalysePdf> =>
      (ouvert ??= octets().then((o) => analyserJustificatif(o)));
    return {
      texteFichier: async () => new TextDecoder('utf-8').decode(await octets()),
      xmlDuPdf: async () => (await pdf()).xml,
      textePdf: async () => {
        const a = await pdf();
        if (!a.pages) throw new Error(a.erreur || 'erreur');
        return texteDesPages(a.pages);
      },
      ocr: async () => {
        try {
          return await this.ocr(societeId, fileId);
        } catch (erreur) {
          // le moteur affiche ce message, suivi de « : tape le montant »
          const corps =
            erreur instanceof ErreurApi ? (erreur.getResponse() as { message?: string }) : {};
          throw new Error(corps.message || 'lecture impossible', { cause: erreur });
        }
      },
      ...(this.iaConfiguree ? { ia: () => this.ia(societeId, fileId, d) } : {}),
    };
  }

  /**
   * Lit un fichier déjà envoyé comme un justificatif et rend ce qui a été lu,
   * sans rien enregistrer. Sert à l'import des factures de vente : l'écran
   * décide ensuite de la facture à créer.
   */
  async lireFichier(
    societeId: string,
    fichier: { id: string; nom: string; type: string },
  ): Promise<LecturePiece> {
    // le fichier doit être celui de cette société
    await this.fichiers.cheminDe(societeId, fichier.id);
    const { dossier: d } = await this.dossiers.lire(societeId);
    const p: Piece = { id: '', ...nouvellePiece(fichier, this.horloge.aujourdhui(), null) };
    return readPiece(d, p, this.outils(societeId, d, fichier.id));
  }

  /**
   * Range un fichier déposé parmi les justificatifs : crée sa fiche, « à lire ».
   *
   * @param fichier le fichier déjà envoyé (`POST …/fichiers`)
   * @param bankId le paiement depuis lequel il a été déposé, s'il y en a un
   */
  async deposer(
    societeId: string,
    fichier: { id: string; nom: string; type: string },
    bankId: string | null,
  ): Promise<string> {
    // le fichier doit être celui de cette société
    await this.fichiers.cheminDe(societeId, fichier.id);
    // identifiant dans le style de la v1 : « p », l'heure, puis six caractères au hasard
    const id =
      'p' +
      this.horloge.maintenant().getTime().toString(36) +
      randomInt(36 ** 6)
        .toString(36)
        .padStart(6, '0');
    const piece = nouvellePiece(fichier, this.horloge.aujourdhui(), bankId);
    await this.dossiers.appliquer(societeId, [
      { op: 'remplacer', collection: 'pieces', id, donnees: piece },
    ]);
    return id;
  }

  /**
   * Lit un justificatif et enregistre le résultat : montants, fournisseur,
   * date, puis rattachement au paiement qui correspond.
   *
   * @returns `null` si la fiche n'existe plus
   */
  async lirePiece(
    societeId: string,
    pieceId: string,
    mode: ModeLecture,
    bankId: string | null = null,
  ): Promise<ResultatLecture | null> {
    const { dossier: d } = await this.dossiers.lire(societeId);
    const p = d.pieces.find((x) => x.id === pieceId);
    if (!p?.fileId) return null;
    const r = await readPiece(d, p, this.outils(societeId, d, p.fileId));
    // la lecture a pu durer : le résultat est posé sur le dossier tel qu'il est maintenant
    return this.dossiers.transformer(societeId, (d2) => {
      const p2 = d2.pieces.find((x) => x.id === pieceId);
      if (!p2) return { modifications: [], resultat: null };
      return this.apresLecture(d2, p2, r, mode, bankId);
    });
  }

  private apresLecture(
    d: Dossier,
    p: Piece,
    r: LecturePiece,
    mode: ModeLecture,
    bankId: string | null,
  ): { modifications: Modification[]; resultat: ResultatLecture } {
    const lue = r.status === 'lue';
    if (mode === 'depot') {
      const R = apresDepot(d, p, r, bankId);
      return {
        modifications: R.modifications,
        resultat: { lue, rattachee: R.rattachee, message: '' },
      };
    }
    if (mode === 'relecture') {
      const R = apresRelecture(d, p, r);
      const modifications = R.ok ? R.modifications : [];
      return {
        modifications,
        resultat: { lue, rattachee: modifications.length > 1, message: R.message ?? '' },
      };
    }
    // rattrapage d'un ancien justificatif : la lecture, puis le paiement retrouvé par le rapprochement
    const np: Piece = { ...p, ...r };
    const modifications: Modification[] = [
      { op: 'modifier', collection: 'pieces', id: p.id, donnees: r },
    ];
    const R = rattachementApresLecture(d, np, matchBank(d, np), false);
    if (R) modifications.push(...R.modifications);
    return { modifications, resultat: { lue, rattachee: !!R, message: '' } };
  }

  /** Les anciens justificatifs à relire une fois avec la lecture actuelle (30 au plus). */
  async anciens(societeId: string): Promise<{ ids: string[]; message: string }> {
    const { dossier } = await this.dossiers.lire(societeId);
    const ids = piecesARelire(dossier).map((p) => p.id);
    return { ids, message: ids.length ? messageRelues(ids.length) : '' };
  }
}
