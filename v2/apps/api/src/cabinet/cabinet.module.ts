import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AutorisationsService } from './autorisations.service';
import { CabinetController, InvitationController } from './cabinet.controller';
import { CabinetService } from './cabinet.service';
import { InvitationsService } from './invitations.service';

/** Le comptable et ses clients : la liste, les invitations, ce qui manque chez chacun. */
@Module({
  imports: [AuthModule],
  controllers: [CabinetController, InvitationController],
  providers: [AutorisationsService, CabinetService, InvitationsService],
  exports: [AutorisationsService, InvitationsService],
})
export class CabinetModule {}
