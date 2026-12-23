import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { QontoService, type ReponseSynchro } from './qonto.service';
import { Ouvrier } from '../taches/ouvrier';

/**
 * L'ouvrier de la file `qonto`. Une seule synchronisation tourne à la fois pour
 * une société (le service y veille) : une deuxième demande reçoit tout de suite
 * « Synchronisation déjà en cours », comme en v1. Quatre places : une société
 * lente à synchroniser ne fait pas attendre les autres.
 */
@Processor('qonto', { concurrency: 4 })
export class QontoProcessor extends Ouvrier {
  constructor(private readonly qonto: QontoService) {
    super();
  }

  /** Une société donnée, ou toutes celles qui sont reliées (le rendez-vous des 30 minutes). */
  async process(job: Job<{ societeId?: string; full?: boolean }>): Promise<ReponseSynchro | null> {
    const { societeId, full } = job.data;
    if (societeId) return this.qonto.synchroniser(societeId, full === true);
    await this.qonto.synchroniserTout(full === true);
    return null;
  }
}
