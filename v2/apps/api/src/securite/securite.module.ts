import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Adresses } from '../commun/adresses';
import { GardeAcces } from '../commun/garde';
import { Journal } from './journal.service';
import { Limites } from './limites.service';
import { Secrets } from './secrets';
import { Sessions } from './sessions.service';

/** Sécurité commune à toute l'API : la garde d'accès s'applique à chaque route. */
@Global()
@Module({
  providers: [
    Secrets,
    Adresses,
    Limites,
    Sessions,
    Journal,
    { provide: APP_GUARD, useClass: GardeAcces },
  ],
  exports: [Secrets, Adresses, Limites, Sessions, Journal],
})
export class SecuriteModule {}
