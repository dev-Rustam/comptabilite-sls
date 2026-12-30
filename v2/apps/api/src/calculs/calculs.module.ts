import { Module } from '@nestjs/common';
import { CalculsController } from './calculs.controller';
import { ExportsService } from './exports.service';
import { SituationController } from './situation.controller';

@Module({
  controllers: [CalculsController, SituationController],
  providers: [ExportsService],
  exports: [ExportsService],
})
export class CalculsModule {}
