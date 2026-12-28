import type { Droits } from '@compta/engine';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AutorisationsService, schemaDroits } from '../cabinet/autorisations.service';
import { InvitationsService, type VueInvitation } from '../cabinet/invitations.service';
import { CompteConnecte, Contexte, SansEcriture, SuperAdmin } from '../commun/decorateurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import {
  AdministrationService,
  type ProfilCompte,
  type ProfilSociete,
  type ResultatRecherche,
  type TableauDeBord,
} from './administration.service';

const schemaRecherche = z.object({ q: z.string().max(500) });
const schemaComptable = z.object({ compte: z.string().max(60).nullable() });
const schemaBlocage = z.object({ bloque: z.boolean() });
const schemaAutorisations = z.object({ droits: schemaDroits.nullable() });
const schemaInvitation = z.object({ nom: z.string().max(2000).default('') });

/** L'espace du super administrateur. Aucun autre compte n'y entre, administrateur test compris. */
@SuperAdmin()
@Controller('administration')
export class AdministrationController {
  constructor(
    private readonly administration: AdministrationService,
    private readonly invitations: InvitationsService,
    private readonly autorisations: AutorisationsService,
  ) {}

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

  /** Bloque un compte, ou le débloque. */
  @Put('comptes/:id/blocage')
  async bloquer(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.administration.bloquer(id, valider(schemaBlocage, corps).bloque, compte, origine);
    return { ok: true };
  }

  @Get('societes/:id')
  societe(@Param('id') id: string): Promise<ProfilSociete> {
    return this.administration.societe(id);
  }

  /** Change le comptable d'une société, ou l'enlève. */
  @Put('societes/:id/comptable')
  async confier(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.administration.confier(id, valider(schemaComptable, corps).compte, compte, origine);
    return { ok: true };
  }

  /** Ce qu'un client peut ouvrir dans une société ; `null` : tous les onglets. */
  @Put('societes/:id/acces/:compteId')
  async autoriser(
    @Param('id') id: string,
    @Param('compteId') compteId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    const { droits } = valider(schemaAutorisations, corps);
    await this.autorisations.changer(id, compteId, droits as Droits | null, compte, origine);
    return { ok: true };
  }

  /** Les invitations de comptables en attente. */
  @Get('invitations')
  invitationsEnAttente(): Promise<VueInvitation[]> {
    return this.invitations.deComptables();
  }

  @Post('invitations')
  @HttpCode(200)
  inviter(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const { nom } = valider(schemaInvitation, corps ?? {});
    return this.invitations.creer({ role: 'COMPTABLE' }, nom, compte, origine);
  }

  @Delete('invitations/:id')
  async arreterInvitation(
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.invitations.arreter(id, { role: 'COMPTABLE' }, compte, origine);
    return { ok: true };
  }
}
