import { Module } from '@nestjs/common';
import { CabinetModule } from '../cabinet/cabinet.module';
import { AdministrationController } from './administration.controller';
import { AdministrationService } from './administration.service';
import { AidesService } from './aides.service';

@Module({
  imports: [CabinetModule],
  controllers: [AdministrationController],
  providers: [AdministrationService, AidesService],
})
export class AdministrationModule {}
