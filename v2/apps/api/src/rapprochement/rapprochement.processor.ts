import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { RapprochementService } from './rapprochement.service';
import { Ouvrier } from '../taches/ouvrier';

/** L'ouvrier de la file `rapprochement` : une société à la fois. */
@Processor('rapprochement', { concurrency: 1 })
export class RapprochementProcessor extends Ouvrier {
  constructor(private readonly rapprochement: RapprochementService) {
    super();
  }

  async process(job: Job<{ societeId?: string }>): Promise<{ rattachees: number }> {
    if (job.name === 'toutes') return { rattachees: await this.rapprochement.toutes() };
    if (job.name === 'societe' && job.data.societeId) {
      return { rattachees: await this.rapprochement.rapprocher(job.data.societeId) };
    }
    throw new Error(`Tâche de rapprochement inconnue : ${job.name}`);
  }
}
