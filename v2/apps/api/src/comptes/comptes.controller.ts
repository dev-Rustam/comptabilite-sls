import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CompteConnecte, Contexte, SuperAdmin } from '../commun/decorateurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import { ComptesService, type LigneCompte, schemaCompte } from './comptes.service';

/** « Comptes et sociétés » : réservé aux super administrateurs. */
@SuperAdmin()
@Controller('comptes')
export class ComptesController {
  constructor(private readonly comptes: ComptesService) {}

  @Get()
  liste(): Promise<LigneCompte[]> {
    return this.comptes.liste();
  }

  /** Donne un accès ou modifie un compte : rôle, sociétés liées, lecture seule, mot de passe. */
  @Post()
  @HttpCode(200)
  async enregistrer(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.comptes.enregistrer(valider(schemaCompte, corps), compte, origine);
    return { ok: true };
  }

  @Delete(':identifiant')
  async supprimer(
    @Param('identifiant') identifiant: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.comptes.supprimer(identifiant, compte, origine);
    return { ok: true };
  }
}
