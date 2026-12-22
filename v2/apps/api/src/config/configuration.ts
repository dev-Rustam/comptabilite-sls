import { Global, Injectable, Module } from '@nestjs/common';
import { type Environnement, lireEnv } from './env';

/** Configuration de l'API, lue une seule fois au démarrage. */
@Injectable()
export class Configuration {
  readonly env: Environnement = lireEnv();
}

@Global()
@Module({ providers: [Configuration], exports: [Configuration] })
export class ConfigurationModule {}
