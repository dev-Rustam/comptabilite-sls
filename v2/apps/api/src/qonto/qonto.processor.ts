import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { QontoService, type ReponseSynchro } from './qonto.service';
import { Ouvrier } from '../taches/ouvrier';

/**
 * L'ouvrier de la file `qonto`. Une seule synchronisation tourne à la fois
 * (le service y veille) : une deuxième demande reçoit tout de suite
 * « Synchronisation déjà en cours », comme en v1 — d'où deux places ici.
 */
@Processor('qonto', { concurrency: 2 })
export class QontoProcessor extends Ouvrier {
  constructor(private readonly qonto: QontoService) {
    super();
  }

  process(job: Job<{ full?: boolean }>): Promise<ReponseSynchro> {
    return this.qonto.synchroniser(job.data.full === true);
  }
}
