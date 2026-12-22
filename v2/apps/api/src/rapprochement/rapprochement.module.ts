import { Global, Module } from '@nestjs/common';
import { RapprochementController } from './rapprochement.controller';
import { RapprochementProcessor } from './rapprochement.processor';
import { RapprochementService } from './rapprochement.service';

@Global()
@Module({
  controllers: [RapprochementController],
  providers: [RapprochementService, RapprochementProcessor],
  exports: [RapprochementService],
})
export class RapprochementModule {}
