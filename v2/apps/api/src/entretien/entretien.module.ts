import { Module } from '@nestjs/common';
import { DepotsModule } from '../depots/depots.module';
import { EntretienProcessor } from './entretien.processor';
import { EntretienService } from './entretien.service';

@Module({
  imports: [DepotsModule],
  providers: [EntretienService, EntretienProcessor],
  exports: [EntretienService],
})
export class EntretienModule {}
