import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { DepotsService } from '../depots/depots.service';
import { Journal } from '../securite/journal.service';
import { Sessions } from '../securite/sessions.service';
import { Taches } from '../taches/taches';

const UN_JOUR_MS = 24 * 3600e3;

export interface BilanMenage {
  /** Sessions expirées effacées. */
  sessions: number;
  /** Lignes du journal effacées (plus vieilles que la durée de garde). */
  journal: number;
  /** Liens de dépôt éteints depuis un mois. */
  liens: number;
}

/**
 * Le ménage quotidien : les sessions expirées et les lignes du journal plus
 * vieilles que la durée de garde sont effacées. Une session expirée est de
 * toute façon refusée à chaque requête ; le ménage évite seulement que la
 * base ne grossisse sans fin.
 */
@Injectable()
export class EntretienService implements OnApplicationBootstrap {
  private readonly console = new Logger(EntretienService.name);

  constructor(
    private readonly sessions: Sessions,
    private readonly journal: Journal,
    private readonly depots: DepotsService,
    private readonly taches: Taches,
  ) {}

  /** Le rendez-vous quotidien (le premier passage a lieu tout de suite). */
  onApplicationBootstrap(): void {
    if (!this.taches.automatique) return;
    void this.taches
      .programmer('entretien', 'menage', UN_JOUR_MS)
      .catch((e: unknown) => this.console.warn(`Rendez-vous du ménage : ${String(e)}`));
  }

  async menage(maintenant = new Date()): Promise<BilanMenage> {
    const bilan = {
      sessions: await this.sessions.purger(maintenant),
      journal: await this.journal.purger(maintenant),
      liens: await this.depots.purger(maintenant),
    };
    if (bilan.sessions || bilan.journal || bilan.liens) {
      this.console.log(
        `Ménage : ${bilan.sessions} session(s) expirée(s), ${bilan.journal} ligne(s) de journal et ${bilan.liens} lien(s) de dépôt effacés`,
      );
    }
    return bilan;
  }
}
