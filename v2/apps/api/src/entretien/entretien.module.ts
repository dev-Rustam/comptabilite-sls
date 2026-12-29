import { Module } from '@nestjs/common';
import { CabinetModule } from '../cabinet/cabinet.module';
import { DepotsModule } from '../depots/depots.module';
import { SupportModule } from '../support/support.module';
import { EntretienProcessor } from './entretien.processor';
import { EntretienService } from './entretien.service';

@Module({
  imports: [CabinetModule, DepotsModule, SupportModule],
  providers: [EntretienService, EntretienProcessor],
  exports: [EntretienService],
})
export class EntretienModule {}
