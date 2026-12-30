import type { Droits } from '@compta/engine';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { schemaInscription } from '../auth/auth.service';
import {
  AussiSituationSeule,
  AussiEquipe,
  Cabinet as ReserveAuComptable,
  CompteConnecte,
  Contexte,
  Droit,
  MesDroits,
  Public,
} from '../commun/decorateurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import type { SessionOuverte } from '../securite/sessions.service';
import { schemaDroits, schemaDroitsCabinet } from './autorisations.service';
import { type Cabinet, CabinetService, type EtatClient } from './cabinet.service';
import { type Equipe, EquipeService } from './equipe.service';
import {
  type AccueilInvitation,
  InvitationsService,
  type VueInvitation,
} from './invitations.service';

const schemaClient = z.object({
  nom: z.string().max(2000).default(''),
  siret: z.string().max(200).default(''),
});
export const schemaInvitation = z.object({
  societeId: z.string().max(40).nullable().default(null),
  nom: z.string().max(2000).default(''),
});
const schemaAcces = z.object({
  droits: schemaDroits.optional(),
  bloque: z.boolean().optional(),
});
const schemaCollaborateur = z.object({
  nom: z.string().max(2000).default(''),
  droits: schemaDroitsCabinet,
});
const schemaMembre = z.object({
  droits: schemaDroitsCabinet.optional(),
  clients: z.array(z.string().max(40)).max(1000).optional(),
  bloque: z.boolean().optional(),
});
const schemaAcceptation = z.object({ societeId: z.string().max(40).default('') });

/** En-tête qui porte le jeton de l'invitation : il n'est jamais dans l'adresse, donc dans aucun journal. */
export const ENTETE_INVITATION = 'x-invitation';
const jeton = (r: Request): string => {
  const v = r.headers[ENTETE_INVITATION];
  return typeof v === 'string' ? v : '';
};

/**
 * L'espace du comptable. Il n'y voit que ses clients, à lui. Ses collaborateurs y lisent ceux qui
 * leur sont confiés ; ils n'invitent personne et ne règlent les accès de personne.
 */
@ReserveAuComptable()
@Controller('cabinet')
export class CabinetController {
  constructor(
    private readonly cabinet: CabinetService,
    private readonly equipe: EquipeService,
  ) {}

  @AussiEquipe()
  @Get()
  lire(@CompteConnecte() compte: Compte): Promise<Cabinet> {
    return this.cabinet.lire(compte);
  }

  @Post('clients')
  @HttpCode(200)
  ajouter(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ id: string }> {
    return this.cabinet.ajouter(valider(schemaClient, corps), compte, origine);
  }

  @AussiEquipe()
  @Droit('verifie-sur-place')
  @AussiSituationSeule()
  @Get('clients/:societeId/etat')
  etat(
    @Param('societeId') societeId: string,
    @MesDroits() droits: Droits | null,
    @CompteConnecte() compte: Compte,
  ): Promise<EtatClient> {
    return this.cabinet.etat(societeId, droits, compte.situation);
  }

  /** Ce que ce client peut ouvrir (rien, voir ou faire, rubrique par rubrique), et son blocage. */
  @AussiSituationSeule()
  @Put('clients/:societeId/acces/:compteId')
  async regler(
    @Param('societeId') societeId: string,
    @Param('compteId') compteId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    const { droits, bloque } = valider(schemaAcces, corps);
    await this.cabinet.reglerAcces(
      societeId,
      compteId,
      { droits: droits as Droits | undefined, bloque },
      compte,
      origine,
    );
    return { ok: true };
  }

  @Get('equipe')
  lireEquipe(@CompteConnecte() compte: Compte): Promise<Equipe> {
    return this.equipe.lire(compte);
  }

  @Post('equipe/invitations')
  @HttpCode(200)
  inviterCollaborateur(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const { nom, droits } = valider(schemaCollaborateur, corps);
    return this.equipe.inviter(nom, droits as Droits, compte, origine);
  }

  /** Ce qu'un collaborateur peut faire, les clients qui lui sont confiés, son blocage. */
  @Put('equipe/:compteId')
  async changerCollaborateur(
    @Param('compteId') compteId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    const { droits, clients, bloque } = valider(schemaMembre, corps);
    await this.equipe.changer(
      compteId,
      { droits: droits as Droits | undefined, clients, bloque },
      compte,
      origine,
    );
    return { ok: true };
  }

  @Post('invitations')
  @HttpCode(200)
  inviter(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<VueInvitation & { jeton: string }> {
    const { societeId, nom } = valider(schemaInvitation, corps);
    return this.cabinet.inviter(societeId, nom, compte, origine);
  }

  @Delete('invitations/:id')
  async arreter(
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.cabinet.arreter(id, compte, origine);
    return { ok: true };
  }
}

/** La personne invitée : c'est le jeton du lien qui donne le droit de créer le compte. */
@Controller('invitation')
export class InvitationController {
  constructor(private readonly invitations: InvitationsService) {}

  @Public()
  @Get()
  accueil(
    @Req() requete: Request,
    @Contexte() { ip }: ContexteRequete,
  ): Promise<AccueilInvitation> {
    return this.invitations.accueil(jeton(requete), ip);
  }

  @Public()
  @Post('compte')
  @HttpCode(200)
  creerCompte(
    @Req() requete: Request,
    @Body() corps: unknown,
    @Contexte() origine: ContexteRequete,
  ): Promise<SessionOuverte & { societe: string }> {
    return this.invitations.creerCompte(jeton(requete), valider(schemaInscription, corps), origine);
  }

  /** Avec un compte qui existe déjà : il faut être connecté. */
  @Post('accepter')
  @HttpCode(200)
  accepter(
    @Req() requete: Request,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ societe: string }> {
    const { societeId } = valider(schemaAcceptation, corps ?? {});
    return this.invitations.accepter(jeton(requete), societeId, compte, origine);
  }
}
