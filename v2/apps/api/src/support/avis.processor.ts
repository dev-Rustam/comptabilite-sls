import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { Ouvrier } from '../taches/ouvrier';
import { AvisService, type CoteAvis } from './avis.service';

/** L'ouvrier de la file `courrier` : un mail à la fois, pour ne jamais prévenir deux fois. */
@Processor('courrier', { concurrency: 1 })
export class AvisProcessor extends Ouvrier {
  constructor(private readonly avis: AvisService) {
    super();
  }

  async process(job: Job<{ conversationId: string; cote: CoteAvis }>): Promise<number> {
    if (job.name === 'prevenir') return this.avis.prevenir(job.data.conversationId, job.data.cote);
    throw new Error(`Tâche de courrier inconnue : ${job.name}`);
  }
}
