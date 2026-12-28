import type { Droits } from '@compta/engine';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { CompteConnecte, Contexte, Droit } from '../commun/decorateurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import { schemaDroits } from './autorisations.service';
import type { VueInvitation } from './invitations.service';
import { type SousComptes, SousComptesService } from './sous-comptes.service';

const schemaInvitation = z.object({
  nom: z.string().max(2000).default(''),
  droits: schemaDroits,
});
const schemaChangement = z.object({
  droits: schemaDroits.optional(),
  bloque: z.boolean().optional(),
});

/**
 * L'équipe d'un client, société par société. Réservé au compte principal de la société : c'est
 * vérifié par le service, à chaque demande.
 */
@Droit('verifie-sur-place')
@Controller('societes/:societeId/sous-comptes')
export class SousComptesController {
  constructor(private readonly sousComptes: SousComptesService) {}

  @Get()
  lire(
    @Param('societeId') societeId: string,
    @CompteConnecte() compte: Compte,
  ): Promise<SousComptes> {
    return this.sousComptes.lire(societeId, compte);
  }

  @Post('invitations')
  @HttpCode(200)
  inviter(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    this.sousComptes.plafond(societeId, compte);
    const { nom, droits } = valider(schemaInvitation, corps);
    return this.sousComptes.inviter(societeId, nom, droits as Droits, compte, origine);
  }

  @Delete('invitations/:id')
  async arreter(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.sousComptes.arreter(societeId, id, compte, origine);
    return { ok: true };
  }

  @Put(':compteId')
  async changer(
    @Param('societeId') societeId: string,
    @Param('compteId') compteId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    const { droits, bloque } = valider(schemaChangement, corps);
    await this.sousComptes.changer(
      societeId,
      compteId,
      { droits: droits as Droits | undefined, bloque },
      compte,
      origine,
    );
    return { ok: true };
  }
}
