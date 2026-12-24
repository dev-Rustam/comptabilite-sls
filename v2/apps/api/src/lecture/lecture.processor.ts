import type { LectureArticles, LecturePiece, RepereMontants } from '@compta/engine';
import { Logger } from '@nestjs/common';
import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { ErreurApi } from '../commun/erreurs';
import { ErreurIa, type LectureIa } from './ia';
import {
  type LectureFiscale,
  LectureService,
  type ModeLecture,
  type ResultatLecture,
} from './lecture.service';
import { Ouvrier } from '../taches/ouvrier';

/** Une tâche de lecture. */
export type TacheLecture =
  | { societeId: string; pieceId: string; mode: ModeLecture; bankId: string | null }
  | { societeId: string; pieceIds: string[] }
  | { societeId: string; fileId: string }
  | { societeId: string; fileId: string; type: 'statuts' | 'liasse' }
  | { societeId: string; fileId: string; repere: RepereMontants }
  | { societeId: string; fichier: { id: string; nom: string; type: string } };

/**
 * Ce que rend une tâche : son résultat, ou l'erreur à montrer (une erreur
 * prévue n'est pas un échec de la tâche, elle est rendue à qui attend).
 */
export type Rendu<T> =
  { ok: true; resultat: T } | { ok: false; statut: number; code: string; message: string };

async function rendre<T>(travail: () => Promise<T>): Promise<Rendu<T>> {
  try {
    return { ok: true, resultat: await travail() };
  } catch (erreur) {
    if (erreur instanceof ErreurIa) {
      // comme en v1 : 501 si l'IA n'est pas réglée, 502 si elle n'a pas pu lire
      return {
        ok: false,
        statut: erreur.code === 'no_key' ? 501 : 502,
        code: erreur.code,
        message: erreur.message,
      };
    }
    if (erreur instanceof ErreurApi) {
      const corps = erreur.getResponse() as { message?: string };
      return {
        ok: false,
        statut: erreur.getStatus(),
        code: erreur.code,
        message: corps.message ?? '',
      };
    }
    throw erreur;
  }
}

/**
 * L'ouvrier de la file `lecture` : deux lectures à la fois au plus (comme
 * l'écran de la v1), pour ne pas saturer le serveur pendant un gros dépôt.
 */
@Processor('lecture', { concurrency: 2 })
export class LectureProcessor extends Ouvrier {
  private readonly journal = new Logger(LectureProcessor.name);

  constructor(private readonly lecture: LectureService) {
    super();
  }

  async process(
    job: Job<TacheLecture>,
  ): Promise<
    | Rendu<ResultatLecture | null>
    | Rendu<{ text: string }>
    | Rendu<LectureIa>
    | Rendu<LecturePiece>
    | Rendu<LectureArticles>
    | Rendu<LectureFiscale>
  > {
    const d = job.data;
    switch (job.name) {
      case 'justificatif': {
        const t = d as Extract<TacheLecture, { pieceId: string }>;
        return rendre(() => this.lecture.lirePiece(t.societeId, t.pieceId, t.mode, t.bankId));
      }
      case 'anciens': {
        // l'un après l'autre, dans l'ordre de la liste, comme la boucle de la v1 :
        // deux anciens justificatifs ne se disputent pas le même paiement
        const t = d as Extract<TacheLecture, { pieceIds: string[] }>;
        for (const pieceId of t.pieceIds) {
          try {
            await this.lecture.lirePiece(t.societeId, pieceId, 'ancien', null);
          } catch (erreur) {
            this.journal.warn(
              `Relecture de ${pieceId} impossible : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
            );
          }
        }
        return { ok: true, resultat: null };
      }
      case 'ocr': {
        const t = d as Extract<TacheLecture, { fileId: string }>;
        return rendre(async () => ({ text: await this.lecture.ocr(t.societeId, t.fileId) }));
      }
      case 'ia': {
        const t = d as Extract<TacheLecture, { fileId: string }>;
        return rendre(() => this.lecture.ia(t.societeId, t.fileId));
      }
      case 'fichier': {
        const t = d as Extract<TacheLecture, { fichier: object }>;
        return rendre(() => this.lecture.lireFichier(t.societeId, t.fichier));
      }
      case 'articles': {
        const t = d as Extract<TacheLecture, { repere: RepereMontants }>;
        return rendre(() => this.lecture.lireArticles(t.societeId, t.fileId, t.repere));
      }
      case 'fiscal': {
        const t = d as Extract<TacheLecture, { type: string }>;
        return rendre(() => this.lecture.lireFiscal(t.societeId, t.type, t.fileId));
      }
      default:
        throw new Error(`Tâche de lecture inconnue : ${job.name}`);
    }
  }
}
