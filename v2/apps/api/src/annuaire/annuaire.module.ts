import { Module } from '@nestjs/common';
import { AnnuaireController } from './annuaire.controller';
import { AnnuaireService } from './annuaire.service';

@Module({ controllers: [AnnuaireController], providers: [AnnuaireService] })
export class AnnuaireModule {}
