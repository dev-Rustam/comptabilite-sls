import { type Droits, GESTES_AIDE, MODES_SITUATION, lireDroitsAide } from '@compta/engine';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AutorisationsService, schemaDroits } from '../cabinet/autorisations.service';
import { InvitationsService, type VueInvitation } from '../cabinet/invitations.service';
import {
  AussiAide,
  CompteConnecte,
  Contexte,
  SansEcriture,
  SuperAdmin,
} from '../commun/decorateurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import {
  AdministrationService,
  FILTRES,
  type ProfilCompte,
  type ProfilSociete,
  type ResultatRecherche,
  type TableauDeBord,
} from './administration.service';
import { AidesService, type EquipeSuper } from './aides.service';

const schemaRecherche = z.object({
  q: z.string().max(500),
  filtre: z.enum(FILTRES).default('tous'),
});
const schemaComptable = z.object({ compte: z.string().max(60).nullable() });
const schemaBlocage = z.object({ bloque: z.boolean() });
const schemaSituation = z.object({ mode: z.enum(MODES_SITUATION).nullable() });
const schemaAutorisations = z.object({ droits: schemaDroits.nullable() });
const schemaInvitation = z.object({ nom: z.string().max(2000).default('') });
/** Chaque geste se dit oui ou non : ce qui manque ou s'écrit autrement est refusé. */
const schemaDroitsAide = z
  .object(Object.fromEntries(GESTES_AIDE.map((g) => [g, z.boolean()])))
  .strict()
  .transform(lireDroitsAide);
const schemaAide = z.object({ droits: schemaDroitsAide });
const schemaInvitationAide = schemaInvitation.extend(schemaAide.shape);

/**
 * L'espace du super administrateur, et de son équipe pour les gestes qu'il lui confie. Aucun autre
 * compte n'y entre, administrateur test compris.
 */
@SuperAdmin()
@Controller('administration')
export class AdministrationController {
  constructor(
    private readonly administration: AdministrationService,
    private readonly invitations: InvitationsService,
    private readonly autorisations: AutorisationsService,
    private readonly aides: AidesService,
  ) {}

  @AussiAide('lire')
  @Get()
  tableau(@CompteConnecte() compte: Compte): Promise<TableauDeBord> {
    return this.administration.tableau(compte);
  }

  /** En POST : ce qu'on cherche (un e-mail, un nom) ne doit pas rester dans les journaux d'adresses. */
  @AussiAide('lire')
  @SansEcriture()
  @Post('recherche')
  @HttpCode(200)
  rechercher(@Body() corps: unknown, @CompteConnecte() compte: Compte): Promise<ResultatRecherche> {
    const { q, filtre } = valider(schemaRecherche, corps);
    return this.administration.rechercher(q, filtre, compte);
  }

  @AussiAide('lire')
  @Get('comptes/:id')
  compte(@Param('id') id: string, @CompteConnecte() compte: Compte): Promise<ProfilCompte> {
    return this.administration.compte(id, compte);
  }

  /** Bloque un compte, ou le débloque. */
  @AussiAide('bloquer')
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

  /** L'onglet Situation d'un comptable, pour tous ses dossiers : en plus, seul, ou fermé (`null`). */
  @Put('comptes/:id/situation')
  async ouvrirSituation(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.administration.ouvrirSituation(
      id,
      valider(schemaSituation, corps).mode,
      compte,
      origine,
    );
    return { ok: true };
  }

  /** Téléphone perdu : retire le code à la connexion d'un compte, qui en installe un nouveau. */
  @Delete('comptes/:id/code')
  async retirerCode(
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.administration.retirerCode(id, compte, origine);
    return { ok: true };
  }

  @AussiAide('lire')
  @Get('societes/:id')
  societe(@Param('id') id: string, @CompteConnecte() compte: Compte): Promise<ProfilSociete> {
    return this.administration.societe(id, compte);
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

  // ── l'équipe du super administrateur : lui seul la règle ──

  @Get('equipe')
  equipe(): Promise<EquipeSuper> {
    return this.aides.lire();
  }

  @Put('equipe/:id')
  async changerAide(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.aides.changer(id, valider(schemaAide, corps).droits, compte, origine);
    return { ok: true };
  }

  @Post('equipe/invitations')
  @HttpCode(200)
  inviterAide(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const { nom, droits } = valider(schemaInvitationAide, corps);
    return this.aides.inviter(nom, droits, compte, origine);
  }

  @Delete('equipe/invitations/:id')
  async arreterInvitationAide(
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.invitations.arreter(id, { role: 'AIDE' }, compte, origine);
    return { ok: true };
  }

  /** Les invitations de comptables en attente. */
  @AussiAide('inviter')
  @Get('invitations')
  invitationsEnAttente(): Promise<VueInvitation[]> {
    return this.invitations.deComptables();
  }

  @AussiAide('inviter')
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

  @AussiAide('inviter')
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
