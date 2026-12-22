import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Configuration } from '../config/configuration';

/** Accès à PostgreSQL. Une seule connexion partagée par toute l'API. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor(configuration: Configuration) {
    super({ datasources: { db: { url: configuration.env.DATABASE_URL } } });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  /** Fermée en tout dernier : les tâches de fond en cours ont d'abord fini (voir `Ouvrier`). */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
