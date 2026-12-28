import {
  type LectureArticles,
  type LecturePiece,
  type OperationPdf,
  messagesImport,
  parsePdf,
} from '@compta/engine';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { ErreurApi, introuvable, invalide } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import { valider } from '../commun/validation';
import { Configuration } from '../config/configuration';
import { ID_FICHE } from '../dossier/dossier.service';
import { lireCorps } from '../fichiers/fichiers.controller';
import { MESSAGES_FICHIERS } from '../fichiers/fichiers.service';
import { ID_FICHIER, TAILLE_FICHIER_MAX, contenuConforme } from '../fichiers/signatures';
import { Taches } from '../taches/taches';
import type { LectureIa } from './ia';
import type { Rendu } from './lecture.processor';
import { type LectureFiscale, LectureService, type ResultatLecture } from './lecture.service';
import { pagesPdf } from './pdf';

/** Temps laissé à une lecture avant de rendre la main (la tâche, elle, va au bout). */
const ATTENTE_MS = 240_000;

const schemaFichier = z.object({ fileId: z.string().regex(ID_FICHIER) });
const schemaFichierNomme = z.object({
  id: z.string().regex(ID_FICHIER),
  nom: z.string().min(1).max(300),
  type: z.string().max(200).default(''),
});
const schemaDepot = z.object({
  fichier: schemaFichierNomme,
  bankId: z.string().regex(ID_FICHE).nullish(),
});
const schemaLecture = z.object({ fichier: schemaFichierNomme });
const schemaArticles = z.object({
  fileId: z.string().regex(ID_FICHIER),
  ht: z.number().finite().nullish(),
  ttc: z.number().finite().nullish(),
});
const schemaFiscal = z.object({
  type: z.enum(['statuts', 'liasse']),
  fileId: z.string().regex(ID_FICHIER),
});

/** Rend le résultat d'une tâche, ou l'erreur qu'elle a prévue. */
function resultat<T>(r: Rendu<T>): T {
  if (!r.ok) throw new ErreurApi(r.statut, r.code, r.message || undefined);
  return r.resultat;
}

/**
 * Lecture des justificatifs. Les lectures lentes (OCR, IA) passent par la file
 * de tâches `lecture` ; la garde d'accès a déjà vérifié le droit sur
 * `:societeId`, et chaque fichier doit appartenir à cette société.
 */
@Controller('societes/:societeId')
export class LectureController {
  constructor(
    private readonly lecture: LectureService,
    private readonly taches: Taches,
    private readonly configuration: Configuration,
    private readonly horloge: Horloge,
  ) {}

  /** L'IA est-elle réglée sur ce serveur, et avec quel modèle (comme `/api/ia` en v1). */
  @Get('ia')
  ia(): { configure: boolean; modele: string } {
    return { configure: this.lecture.iaConfiguree, modele: this.configuration.iaModele };
  }

  /** Fait lire un fichier par l'IA et rend ce qu'elle a trouvé, sans rien enregistrer. */
  @Post('ia/lire')
  @HttpCode(200)
  async lireParIa(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
  ): Promise<LectureIa> {
    const lu = schemaFichier.safeParse(corps);
    if (!lu.success) throw invalide('Fichier invalide');
    return resultat(
      await this.taches.executer<Rendu<LectureIa>>(
        'lecture',
        'ia',
        { societeId, fileId: lu.data.fileId },
        ATTENTE_MS,
      ),
    );
  }

  /** Le texte d'une photo ou d'un PDF scanné, lu par OCR (comme `/api/ocr/<fichier>` en v1). */
  @Get('ocr/:fileId')
  async ocr(
    @Param('societeId') societeId: string,
    @Param('fileId') fileId: string,
  ): Promise<{ text: string }> {
    if (!ID_FICHIER.test(fileId)) throw introuvable(MESSAGES_FICHIERS.introuvable);
    return resultat(
      await this.taches.executer<Rendu<{ text: string }>>(
        'lecture',
        'ocr',
        { societeId, fileId },
        ATTENTE_MS,
      ),
    );
  }

  /**
   * Lit un fichier déjà envoyé comme un justificatif (facture électronique,
   * texte du PDF, OCR, IA) et rend ce qui a été lu, sans rien enregistrer.
   * Sert à l'import des factures de vente.
   */
  @Post('lecture')
  @HttpCode(200)
  async lire(@Param('societeId') societeId: string, @Body() corps: unknown): Promise<LecturePiece> {
    const { fichier } = valider(schemaLecture, corps, 'invalid_argument');
    return resultat(
      await this.taches.executer<Rendu<LecturePiece>>(
        'lecture',
        'fichier',
        { societeId, fichier },
        ATTENTE_MS,
      ),
    );
  }

  /**
   * Lit les articles d'une facture de vente ou d'achat déjà envoyée, pour les
   * ranger dans le stock : rien n'est enregistré, la personne vérifie d'abord.
   */
  @Post('articles/lire')
  @HttpCode(200)
  async lireArticles(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
  ): Promise<LectureArticles> {
    const { fileId, ht, ttc } = valider(schemaArticles, corps, 'invalid_argument');
    return resultat(
      await this.taches.executer<Rendu<LectureArticles>>(
        'lecture',
        'articles',
        { societeId, fileId, repere: { ht, ttc } },
        ATTENTE_MS,
      ),
    );
  }

  /**
   * Lit les statuts ou la dernière liasse, déjà envoyés, et rend ce qui a été
   * trouvé, à vérifier : rien n'est enregistré.
   */
  @Post('dossier-fiscal/lire')
  @HttpCode(200)
  async lireFiscal(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
  ): Promise<LectureFiscale> {
    const { type, fileId } = valider(schemaFiscal, corps, 'invalid_argument');
    return resultat(
      await this.taches.executer<Rendu<LectureFiscale>>(
        'lecture',
        'fiscal',
        { societeId, type, fileId },
        ATTENTE_MS,
      ),
    );
  }

  /**
   * Range un fichier déjà envoyé parmi les justificatifs, le lit et le rattache
   * à son paiement. Rend la fiche créée et le résultat de la lecture.
   */
  @Post('justificatifs')
  @HttpCode(200)
  async deposer(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
  ): Promise<{ id: string } & Partial<ResultatLecture>> {
    const { fichier, bankId } = valider(schemaDepot, corps, 'invalid_argument');
    const id = await this.lecture.deposer(societeId, fichier, bankId ?? null);
    const r = resultat(
      await this.taches.executer<Rendu<ResultatLecture | null>>(
        'lecture',
        'justificatif',
        { societeId, pieceId: id, mode: 'depot', bankId: bankId ?? null },
        ATTENTE_MS,
      ),
    );
    return { id, ...(r ?? {}) };
  }

  /** Les anciens justificatifs sont relus une fois avec la lecture actuelle (en tâche de fond). */
  @Post('justificatifs/relire-anciens')
  @HttpCode(200)
  async relireAnciens(
    @Param('societeId') societeId: string,
  ): Promise<{ nombre: number; message: string }> {
    const { ids, message } = await this.lecture.anciens(societeId);
    if (ids.length) {
      // une seule relecture à la fois par société : redemander pendant qu'elle tourne ne la relance pas
      await this.taches.lancer(
        'lecture',
        'anciens',
        { societeId, pieceIds: ids },
        { deduplication: { id: `anciens-${societeId}` } },
      );
    }
    return { nombre: ids.length, message };
  }

  /** « Relire » : relit un justificatif et le rattache à son paiement s'il n'en avait pas. */
  @Post('justificatifs/:pieceId/relire')
  @HttpCode(200)
  async relire(
    @Param('societeId') societeId: string,
    @Param('pieceId') pieceId: string,
  ): Promise<ResultatLecture> {
    if (!ID_FICHE.test(pieceId)) throw introuvable();
    const r = resultat(
      await this.taches.executer<Rendu<ResultatLecture | null>>(
        'lecture',
        'justificatif',
        { societeId, pieceId, mode: 'relecture', bankId: null },
        ATTENTE_MS,
      ),
    );
    if (!r) throw introuvable();
    return r;
  }

  /**
   * Lit un relevé de banque en PDF et rend ses opérations, à vérifier avant
   * l'import. Le fichier n'est pas gardé.
   */
  @Post('banque/releve')
  @HttpCode(200)
  async releve(
    @Req() requete: Request,
    @Query('annee') annee?: string,
  ): Promise<{ operations: OperationPdf[] }> {
    // l'année regardée à l'écran sert quand le relevé n'en cite aucune (comme en v1)
    const defaut = /^\d{4}$/.test(annee ?? '')
      ? Number(annee)
      : Number(this.horloge.aujourdhui().slice(0, 4));
    const contenu = await lireCorps(requete, TAILLE_FICHIER_MAX);
    if (!contenuConforme('.pdf', contenu))
      throw invalide(MESSAGES_FICHIERS.contenu, 'unsupported_type');
    let operations: OperationPdf[];
    try {
      operations = parsePdf(await pagesPdf(contenu), defaut);
    } catch (erreur) {
      throw invalide(
        messagesImport.pdfIllisible(erreur instanceof Error ? erreur.message : ''),
        'pdf',
      );
    }
    if (!operations.length) throw invalide(messagesImport.pdfVide, 'pdf');
    return { operations };
  }
}
