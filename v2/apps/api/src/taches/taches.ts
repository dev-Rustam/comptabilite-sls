import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { type JobsOptions, type Queue, QueueEvents } from 'bullmq';
import { Configuration } from '../config/configuration';
import { ErreurApi } from '../commun/erreurs';
import { RedisService } from '../redis/redis.service';

/**
 * Les files de tâches de fond (BullMQ, dans Redis) :
 * - `lecture` : lecture des justificatifs (texte des PDF, OCR, IA) ;
 * - `rapprochement` : factures ↔ paiements, après chaque écriture et toutes les heures ;
 * - `qonto` : synchronisation de la banque toutes les 30 minutes ;
 * - `entretien` : ménage quotidien (sessions expirées, vieux journal) ;
 * - `courrier` : mails du support, quand un message attend sans être lu.
 */
export const FILES = ['lecture', 'rapprochement', 'qonto', 'entretien', 'courrier'] as const;
export type NomFile = (typeof FILES)[number];

/** Préfixe des clés de BullMQ dans Redis. */
export const PREFIXE_TACHES = 'compta:taches';

/** Connexion à Redis pour BullMQ (il lui faut la sienne, sans limite de tentatives). */
export const connexionTaches = (
  configuration: Configuration,
): { url: string; maxRetriesPerRequest: null } => ({
  url: configuration.env.REDIS_URL,
  maxRetriesPerRequest: null,
});

/** Une tâche finie n'encombre pas Redis : on garde une heure de réussites et un jour d'échecs. */
export const MENAGE: Pick<JobsOptions, 'removeOnComplete' | 'removeOnFail'> = {
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 24 * 3600, count: 1000 },
};

export const MESSAGE_TROP_LONG =
  'La lecture prend plus de temps que prévu : réessaie dans un instant.';
export const MESSAGE_INDISPONIBLE = 'Service momentanément indisponible, réessaie dans un instant.';

/** Lance les tâches de fond et, quand il le faut, attend leur résultat. */
@Injectable()
export class Taches implements OnModuleDestroy {
  private readonly journal = new Logger(Taches.name);
  private readonly files: Record<NomFile, Queue>;
  private readonly evenements = new Map<NomFile, QueueEvents>();

  /**
   * Les tâches qui partent toutes seules : rapprochement après une écriture,
   * et rendez-vous réguliers (rapprochement, Qonto, entretien). Coupées
   * pendant les tests, pour que rien ne bouge dans le dos d'un test ; ceux qui
   * les vérifient les rallument.
   */
  automatique: boolean;

  constructor(
    private readonly configuration: Configuration,
    private readonly redis: RedisService,
    @InjectQueue('lecture') lecture: Queue,
    @InjectQueue('rapprochement') rapprochement: Queue,
    @InjectQueue('qonto') qonto: Queue,
    @InjectQueue('entretien') entretien: Queue,
    @InjectQueue('courrier') courrier: Queue,
  ) {
    this.files = { lecture, rapprochement, qonto, entretien, courrier };
    this.automatique = configuration.env.NODE_ENV !== 'test';
  }

  /** Sans Redis, une tâche attendrait sans fin : on le dit tout de suite. */
  private pret(): void {
    if (this.redis.client.status !== 'ready')
      throw new ErreurApi(503, 'busy', MESSAGE_INDISPONIBLE);
  }

  file(nom: NomFile): Queue {
    return this.files[nom];
  }

  /** Met une tâche dans la file, sans attendre. */
  async lancer(
    file: NomFile,
    nom: string,
    donnees: object,
    options: JobsOptions = {},
  ): Promise<void> {
    this.pret();
    await this.files[file].add(nom, donnees, { ...MENAGE, ...options });
  }

  /**
   * Met une tâche dans la file et attend son résultat.
   *
   * @param attenteMs au-delà, la demande rend la main (504) ; la tâche, elle, continue
   */
  async executer<T>(file: NomFile, nom: string, donnees: object, attenteMs: number): Promise<T> {
    this.pret();
    const evenements = await this.ecoute(file);
    const tache = await this.files[file].add(nom, donnees, MENAGE);
    try {
      return (await tache.waitUntilFinished(evenements, attenteMs)) as T;
    } catch (erreur) {
      const message = erreur instanceof Error ? erreur.message : String(erreur);
      if (/timed out before finishing/i.test(message))
        throw new ErreurApi(504, 'timeout', MESSAGE_TROP_LONG);
      this.journal.error(`Tâche ${file}/${nom} : ${message}`);
      throw erreur;
    }
  }

  /** Programme une tâche qui revient à intervalle fixe (remplace l'ancien réglage du même nom). */
  async programmer(
    file: NomFile,
    nom: string,
    toutesLesMs: number,
    donnees: object = {},
  ): Promise<void> {
    await this.files[file].upsertJobScheduler(
      nom,
      { every: toutesLesMs },
      { name: nom, data: donnees, opts: MENAGE },
    );
  }

  /** Retire un rendez-vous régulier (sans effet s'il n'existe pas). */
  async deprogrammer(file: NomFile, nom: string): Promise<void> {
    await this.files[file].removeJobScheduler(nom);
  }

  private async ecoute(file: NomFile): Promise<QueueEvents> {
    let e = this.evenements.get(file);
    if (!e) {
      e = new QueueEvents(file, {
        connection: connexionTaches(this.configuration),
        prefix: PREFIXE_TACHES,
      });
      e.on('error', (erreur) => this.journal.warn(`Redis (tâches) : ${erreur.message}`));
      this.evenements.set(file, e);
    }
    await e.waitUntilReady();
    return e;
  }

  async onModuleDestroy(): Promise<void> {
    for (const e of this.evenements.values()) await e.close().catch(() => undefined);
  }
}
