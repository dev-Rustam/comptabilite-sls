import { WorkerHost } from '@nestjs/bullmq';
import type { OnModuleDestroy } from '@nestjs/common';

/** À l'arrêt, on laisse ce temps à la tâche en cours pour finir (Docker en laisse 30 secondes à l'API). */
export const ATTENTE_ARRET_MS = 20_000;

/**
 * Un ouvrier d'une file de tâches. À l'arrêt du serveur, il finit la tâche en
 * cours avant que la base et Redis ne soient fermés : sans cela, une tâche
 * coupée en route perdrait la base sous ses pieds.
 */
export abstract class Ouvrier extends WorkerHost implements OnModuleDestroy {
  /** Temps laissé à la tâche en cours (les tests le raccourcissent). */
  attenteArretMs = ATTENTE_ARRET_MS;

  async onModuleDestroy(): Promise<void> {
    let minuteur: NodeJS.Timeout | undefined;
    try {
      // plus de nouvelle tâche ; celle en cours va au bout
      const fermeture = this.worker.close().then(() => 'finie' as const);
      const delai = new Promise<'trop longue'>((ok) => {
        minuteur = setTimeout(() => ok('trop longue'), this.attenteArretMs);
      });
      if ((await Promise.race([fermeture, delai])) === 'trop longue') {
        // on n'attend pas davantage : BullMQ retrouvera la tâche au prochain démarrage et la relancera
        await this.worker.close(true);
      }
    } catch {
      // l'ouvrier n'avait pas démarré : rien à attendre
    } finally {
      clearTimeout(minuteur);
    }
  }
}
