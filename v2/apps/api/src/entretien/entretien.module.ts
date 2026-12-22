import { Module } from '@nestjs/common';
import { EntretienProcessor } from './entretien.processor';
import { EntretienService } from './entretien.service';

@Module({
  providers: [EntretienService, EntretienProcessor],
  exports: [EntretienService],
})
export class EntretienModule {}
