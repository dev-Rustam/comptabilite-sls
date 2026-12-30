import { Module } from '@nestjs/common';
import { AvisProcessor } from './avis.processor';
import { AvisService } from './avis.service';
import { ConversationsService } from './conversations.service';
import { CourrierService } from './courrier.service';
import { DirectService } from './direct.service';
import { JointsService } from './joints.service';
import { ReglagesSupportService } from './reglages.service';
import { AdministrationSupportController, SupportController } from './support.controller';

@Module({
  controllers: [SupportController, AdministrationSupportController],
  providers: [
    ConversationsService,
    DirectService,
    JointsService,
    ReglagesSupportService,
    CourrierService,
    AvisService,
    AvisProcessor,
  ],
  exports: [JointsService],
})
export class SupportModule {}
