import { Module } from '@nestjs/common';
import { CalculsController } from './calculs.controller';
import { ExportsService } from './exports.service';

@Module({
  controllers: [CalculsController],
  providers: [ExportsService],
  exports: [ExportsService],
})
export class CalculsModule {}
