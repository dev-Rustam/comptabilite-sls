import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  AussiSituationSeule,
  CompteConnecte,
  Contexte,
  PeutFaire,
  PeutVoir,
} from '../commun/decorateurs';
import { ErreurApi } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import { Taches } from '../taches/taches';
import { MESSAGES_QONTO } from './qonto';
import { type EssaiCle, QontoCles } from './qonto.cles';
import { type EtatQonto, QontoService, type ReponseSynchro } from './qonto.service';

/** Un en-tête HTTP : des caractères visibles, sans espace ni deux-points pour l'identifiant. */
const schemaCle = z.object({
  login: z
    .string()
    .trim()
    .regex(/^[\x21-\x39\x3b-\x7e]{1,200}$/),
  secret: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{1,500}$/),
});

/** Connexion à Qonto d'une société : sa clé, où elle en est, et « Synchroniser maintenant ». */
@AussiSituationSeule()
@Controller('societes/:societeId/qonto')
export class QontoController {
  /** Une synchronisation complète peut durer : la demande attend jusqu'à quatre minutes, la tâche continue ensuite. */
  attenteMs = 240_000;

  constructor(
    private readonly qonto: QontoService,
    private readonly cles: QontoCles,
    private readonly taches: Taches,
  ) {}

  @PeutVoir('banque', 'societe')
  @Get()
  etat(@Param('societeId') societeId: string): Promise<EtatQonto> {
    return this.qonto.etat(societeId);
  }

  /** Essaie une clé auprès de Qonto et l'enregistre si elle est acceptée. */
  @PeutFaire('societe')
  @Put('cle')
  async enregistrerCle(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<EssaiCle> {
    const essai = await this.cles.enregistrer(
      societeId,
      valider(schemaCle, corps),
      compte,
      origine,
    );
    if (essai.ok) await this.qonto.cleChangee(societeId, true);
    return essai;
  }

  @PeutFaire('societe')
  @Delete('cle')
  async retirerCle(
    @Param('societeId') societeId: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.cles.retirer(societeId, compte, origine);
    await this.qonto.cleChangee(societeId, false);
    return { ok: true };
  }

  /** Teste la clé déjà réglée. */
  @PeutFaire('societe')
  @Post('tester')
  @HttpCode(200)
  tester(
    @Param('societeId') societeId: string,
    @CompteConnecte() compte: Compte,
  ): Promise<EssaiCle> {
    return this.cles.tester(societeId, compte);
  }

  /** Lance une synchronisation et attend son bilan (`?full=1` pour tout relire). */
  @PeutFaire('banque')
  @Post('synchroniser')
  @HttpCode(200)
  async synchroniser(
    @Param('societeId') societeId: string,
    @Query('full') full?: string,
  ): Promise<ReponseSynchro> {
    // pas la peine de mettre une tâche en file pour s'entendre dire que rien n'est réglé
    if (!(await this.cles.de(societeId))) return { ok: false, error: MESSAGES_QONTO.nonConnecte };
    try {
      return await this.taches.executer<ReponseSynchro>(
        'qonto',
        'synchro',
        { societeId, full: full === '1' },
        this.attenteMs,
      );
    } catch (erreur) {
      // trop long pour attendre : l'écran affiche ce message comme les autres réponses de Qonto
      if (erreur instanceof ErreurApi && erreur.getStatus() === 504) {
        return { ok: false, error: MESSAGES_QONTO.longue };
      }
      throw erreur;
    }
  }
}
