import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { Configuration } from '../config/configuration';

/** Accès à Redis : limites de requêtes, cache et tâches de fond. */
@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly journal = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(configuration: Configuration) {
    this.client = new Redis(configuration.env.REDIS_URL, { maxRetriesPerRequest: 2 });
    // sans écouteur, une coupure de Redis ferait tomber l'API
    this.client.on('error', (erreur: Error) => {
      this.journal.warn(`Redis : ${erreur.message}`);
    });
  }

  /** Fermé en dernier, comme la base : les tâches de fond en cours ont d'abord fini. */
  async onApplicationShutdown(): Promise<void> {
    await this.client.quit().catch(() => undefined);
  }
}
