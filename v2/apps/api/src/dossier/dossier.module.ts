import { Global, Module } from '@nestjs/common';
import { DossierController } from './dossier.controller';
import { DossierService } from './dossier.service';

/** Les données de chaque société, lues et écrites par toute l'API. */
@Global()
@Module({
  controllers: [DossierController],
  providers: [DossierService],
  exports: [DossierService],
})
export class DossierModule {}
