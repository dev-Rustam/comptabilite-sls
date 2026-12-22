import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { SOCIETE_PRINCIPALE } from '../societes/societes.service';
import { Taches } from '../taches/taches';
import { MESSAGES_QONTO } from './qonto';
import { type EtatQonto, QontoService, type ReponseSynchro } from './qonto.service';

/** Une synchronisation complète peut durer : la demande attend jusqu'à quatre minutes, la tâche continue ensuite. */
const ATTENTE_MS = 240_000;

/** Connexion à Qonto : où elle en est, et « Synchroniser maintenant ». */
@Controller('societes/:societeId/qonto')
export class QontoController {
  constructor(
    private readonly qonto: QontoService,
    private readonly taches: Taches,
  ) {}

  @Get()
  etat(@Param('societeId') societeId: string): Promise<EtatQonto> {
    return this.qonto.etat(societeId);
  }

  /** Lance une synchronisation et attend son bilan (`?full=1` pour tout relire). */
  @Post('synchroniser')
  @HttpCode(200)
  async synchroniser(@Param('societeId') societeId: string, @Query('full') full?: string): Promise<ReponseSynchro> {
    if (societeId !== SOCIETE_PRINCIPALE) return { ok: false, error: MESSAGES_QONTO.autreSociete };
    // pas la peine de mettre une tâche en file pour s'entendre dire que rien n'est réglé
    if (!this.qonto.configure) return { ok: false, error: MESSAGES_QONTO.nonConnecte };
    return this.taches.executer<ReponseSynchro>('qonto', 'synchro', { full: full === '1' }, ATTENTE_MS);
  }
}
