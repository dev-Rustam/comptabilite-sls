import { WorkerHost } from '@nestjs/bullmq';
import type { OnModuleDestroy } from '@nestjs/common';

/**
 * Un ouvrier d'une file de tâches. À l'arrêt du serveur, il finit la tâche en
 * cours avant que la base et Redis ne soient fermés : sans cela, une tâche
 * coupée en route perdrait la base sous ses pieds.
 */
export abstract class Ouvrier extends WorkerHost implements OnModuleDestroy {
  async onModuleDestroy(): Promise<void> {
    try {
      // plus de nouvelle tâche ; celle en cours va au bout
      await this.worker.close();
    } catch {
      // l'ouvrier n'avait pas démarré : rien à attendre
    }
  }
}
