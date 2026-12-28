import { Module } from '@nestjs/common';
import { DepotController, LiensDepotController } from './depots.controller';
import { DepotsService } from './depots.service';

@Module({
  controllers: [LiensDepotController, DepotController],
  providers: [DepotsService],
  exports: [DepotsService],
})
export class DepotsModule {}
