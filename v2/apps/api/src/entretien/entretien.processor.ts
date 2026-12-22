import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { Ouvrier } from '../taches/ouvrier';
import { type BilanMenage, EntretienService } from './entretien.service';

/** L'ouvrier de la file `entretien`. */
@Processor('entretien', { concurrency: 1 })
export class EntretienProcessor extends Ouvrier {
  constructor(private readonly entretien: EntretienService) {
    super();
  }

  async process(job: Job): Promise<BilanMenage> {
    if (job.name === 'menage') return this.entretien.menage();
    throw new Error(`Tâche d'entretien inconnue : ${job.name}`);
  }
}
