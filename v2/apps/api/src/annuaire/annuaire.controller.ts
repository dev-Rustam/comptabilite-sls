import type { Entreprise } from '@compta/engine';
import { Controller, Get, Query } from '@nestjs/common';
import { AnnuaireService } from './annuaire.service';

@Controller()
export class AnnuaireController {
  constructor(private readonly annuaire: AnnuaireService) {}

  /**
   * Cherche une entreprise par son SIREN (9 chiffres) ou son SIRET (14) :
   * adresse, forme, RCS, TVA intracommunautaire, code APE, conventions
   * collectives, date de création, dirigeant. Réservé aux comptes connectés.
   */
  @Get('entreprise')
  chercher(@Query('q') q: unknown): Promise<Entreprise & { dirigeant: string }> {
    return this.annuaire.chercher(q);
  }
}
