import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AutorisationsService } from './autorisations.service';
import { CabinetController, InvitationController } from './cabinet.controller';
import { CabinetService } from './cabinet.service';
import { EquipeService } from './equipe.service';
import { InvitationsService } from './invitations.service';
import { SousComptesController } from './sous-comptes.controller';
import { SousComptesService } from './sous-comptes.service';

/** Le comptable, ses clients et son équipe ; les gens de l'entreprise d'un client. */
@Module({
  imports: [AuthModule],
  controllers: [CabinetController, InvitationController, SousComptesController],
  providers: [
    AutorisationsService,
    CabinetService,
    EquipeService,
    InvitationsService,
    SousComptesService,
  ],
  exports: [AutorisationsService, InvitationsService],
})
export class CabinetModule {}
