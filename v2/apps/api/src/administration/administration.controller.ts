import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CompteConnecte, SansEcriture, SuperAdmin } from '../commun/decorateurs';
import type { Compte } from '../commun/requete';
import { valider } from '../commun/validation';
import {
  AdministrationService,
  type ProfilCompte,
  type ProfilSociete,
  type ResultatRecherche,
  type TableauDeBord,
} from './administration.service';

const schemaRecherche = z.object({ q: z.string().max(500) });

/** L'espace du super administrateur. Aucun autre compte n'y entre, administrateur test compris. */
@SuperAdmin()
@Controller('administration')
export class AdministrationController {
  constructor(private readonly administration: AdministrationService) {}

  @Get()
  tableau(@CompteConnecte() compte: Compte): Promise<TableauDeBord> {
    return this.administration.tableau(compte);
  }

  /** En POST : ce qu'on cherche (un e-mail, un nom) ne doit pas rester dans les journaux d'adresses. */
  @SansEcriture()
  @Post('recherche')
  @HttpCode(200)
  rechercher(@Body() corps: unknown): Promise<ResultatRecherche> {
    return this.administration.rechercher(valider(schemaRecherche, corps).q);
  }

  @Get('comptes/:id')
  compte(@Param('id') id: string): Promise<ProfilCompte> {
    return this.administration.compte(id);
  }

  @Get('societes/:id')
  societe(@Param('id') id: string): Promise<ProfilSociete> {
    return this.administration.societe(id);
  }
}
