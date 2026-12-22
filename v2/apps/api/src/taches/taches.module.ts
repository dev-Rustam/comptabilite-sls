import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { Configuration } from '../config/configuration';
import { FILES, PREFIXE_TACHES, Taches, connexionTaches } from './taches';

/**
 * Tâches de fond avec BullMQ. Les « ouvriers » tournent dans le même
 * programme que l'API : rien d'autre à déployer.
 */
@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [Configuration],
      useFactory: (configuration: Configuration) => ({
        connection: connexionTaches(configuration),
        prefix: PREFIXE_TACHES,
      }),
    }),
    BullModule.registerQueue(...FILES.map((name) => ({ name }))),
  ],
  providers: [Taches],
  exports: [Taches, BullModule],
})
export class TachesModule {}
