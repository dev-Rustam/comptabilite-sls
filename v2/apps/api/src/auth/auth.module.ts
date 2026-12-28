import { Module } from '@nestjs/common';
import { ComptesController } from '../comptes/comptes.controller';
import { ComptesService } from '../comptes/comptes.service';
import { SocietesController } from '../societes/societes.controller';
import { SocietesService } from '../societes/societes.service';
import { AdminPrincipal } from './admin-principal.service';
import { AuthController, CompteController } from './auth.controller';
import { AuthService } from './auth.service';

/** Connexion, comptes et sociétés. */
@Module({
  controllers: [AuthController, CompteController, ComptesController, SocietesController],
  providers: [AuthService, AdminPrincipal, ComptesService, SocietesService],
  exports: [AuthService, SocietesService],
})
export class AuthModule {}
