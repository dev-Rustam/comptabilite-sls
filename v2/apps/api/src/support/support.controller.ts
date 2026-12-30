import { ABSENCE_SUPPORT_MAX, MESSAGE_SUPPORT_MAX, STATUTS_SUPPORT } from '@compta/engine';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  type MessageEvent,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  Sse,
  type StreamableFile,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { z } from 'zod';
import {
  AussiAide,
  CompteConnecte,
  Contexte,
  MemeEnLecture,
  SuperAdmin,
} from '../commun/decorateurs';
import { ErreurApi, MESSAGES } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import { envoyer, lireCorps, nomAnnonce } from '../fichiers/fichiers.controller';
import { ID_FICHIER, TAILLE_FICHIER_MAX } from '../fichiers/signatures';
import { Limites } from '../securite/limites.service';
import { AvisService } from './avis.service';
import {
  type AccueilSupport,
  type ConversationDuSupport,
  type ConversationVue,
  ConversationsService,
  type ListeSupport,
  type NouveauSupport,
} from './conversations.service';
import { CourrierService, type PanneMail } from './courrier.service';
import { type JointVu, JointsService } from './joints.service';
import { ADRESSES_MAX, type ReglagesDuSupport, ReglagesSupportService } from './reglages.service';

const schemaSaisie = z.object({
  texte: z.string().max(MESSAGE_SUPPORT_MAX).default(''),
  joint: z.string().regex(ID_FICHIER).optional(),
});
const schemaQuestion = schemaSaisie.extend({ page: z.string().max(500).default('') });
const schemaLu = z.object({ message: z.string().max(60) });
const schemaListe = z.object({ statut: z.enum(STATUTS_SUPPORT).default('a_traiter') });
const schemaGeste = z.discriminatedUnion('geste', [
  z.object({ geste: z.literal('prendre'), depuis: z.string().max(60).nullable() }),
  z.object({ geste: z.literal('regler'), message: z.string().max(60) }),
  z.object({ geste: z.literal('rouvrir') }),
]);
const schemaReglages = z.object({
  horaires: z.object({
    jours: z.array(z.number().int()).max(7),
    de: z.string().max(5),
    a: z.string().max(5),
  }),
  absent: z.boolean(),
  message: z.string().max(ABSENCE_SUPPORT_MAX),
  adresses: z.array(z.string().max(200)).max(ADRESSES_MAX),
  site: z.string().max(300),
});

/** Les réglages, et où partent les mails : l'adresse qui envoie, celles qui reçoivent. */
export interface VueReglages extends ReglagesDuSupport {
  expediteur: string;
  /** Les variables à remplir sur le serveur pour que les mails partent. */
  manquantes: string[];
  destinataires: string[];
  panne: PanneMail | null;
}

/**
 * « Aide » : chaque compte écrit au support et retrouve ses échanges. Permis en lecture seule, parce
 * que rien n'est changé dans un dossier.
 */
@MemeEnLecture()
@Controller('support')
export class SupportController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly joints: JointsService,
  ) {}

  @Get()
  accueil(@CompteConnecte() compte: Compte): Promise<AccueilSupport> {
    return this.conversations.accueil(compte);
  }

  @Get('nouveau')
  nouveau(@CompteConnecte() compte: Compte): Promise<NouveauSupport> {
    return this.conversations.reponses(compte);
  }

  /** La liaison en direct (voir `DirectService`) : prévient quand une de ses conversations change. */
  @Sse('direct')
  direct(@CompteConnecte() compte: Compte): Observable<MessageEvent> {
    return this.conversations.suivreLesMiennes(compte);
  }

  @Post('conversations')
  @HttpCode(200)
  demander(@Body() corps: unknown, @CompteConnecte() compte: Compte): Promise<ConversationVue> {
    const { page, ...saisie } = valider(schemaQuestion, corps);
    return this.conversations.demander(saisie, page, compte);
  }

  @Get('conversations/:id')
  lire(@Param('id') id: string, @CompteConnecte() compte: Compte): Promise<ConversationVue> {
    return this.conversations.lireLaMienne(id, compte);
  }

  @Post('conversations/:id/messages')
  @HttpCode(200)
  ecrire(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
  ): Promise<ConversationVue> {
    return this.conversations.ecrire(id, valider(schemaSaisie, corps), compte);
  }

  @Post('conversations/:id/lu')
  @HttpCode(200)
  async lu(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
  ): Promise<{ ok: true }> {
    await this.conversations.lu(id, valider(schemaLu, corps).message, compte);
    return { ok: true };
  }

  /** Envoie une capture, avant le message qui la porte. Sert des deux côtés. */
  @Post('fichiers')
  @HttpCode(200)
  async joindre(@Req() requete: Request, @CompteConnecte() compte: Compte): Promise<JointVu> {
    const nom = nomAnnonce(requete);
    await this.joints.accepter(compte, nom);
    return this.joints.deposer(compte, nom, await lireCorps(requete, TAILLE_FICHIER_MAX));
  }

  @Get('fichiers/:id')
  async servir(
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    return envoyer(reponse, await this.joints.servir(id, compte));
  }
}

/** L'onglet « Support » : le super administrateur, et ceux de son équipe à qui il l'a confié. */
@SuperAdmin()
@Controller('administration/support')
export class AdministrationSupportController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly reglages: ReglagesSupportService,
    private readonly courrier: CourrierService,
    private readonly avis: AvisService,
    private readonly limites: Limites,
  ) {}

  @AussiAide('support')
  @Get()
  lister(@Query() question: unknown, @CompteConnecte() compte: Compte): Promise<ListeSupport> {
    return this.conversations.lister(valider(schemaListe, question).statut, compte);
  }

  @AussiAide('support')
  @Get('nouveau')
  nouveau(@CompteConnecte() compte: Compte): Promise<NouveauSupport> {
    return this.conversations.aTraiter(compte);
  }

  /** La liaison en direct (voir `DirectService`) : prévient quand une conversation change. */
  @AussiAide('support')
  @Sse('direct')
  direct(@CompteConnecte() compte: Compte): Observable<MessageEvent> {
    return this.conversations.suivreToutes(compte);
  }

  // ── les réglages : le super administrateur seul ──

  @Get('reglages')
  async lireReglages(): Promise<VueReglages> {
    const reglages = await this.reglages.lire();
    return {
      ...reglages,
      expediteur: this.courrier.expediteur,
      manquantes: this.courrier.manquantes,
      destinataires: await this.reglages.destinataires(reglages.adresses),
      panne: await this.courrier.panne(),
    };
  }

  @Put('reglages')
  async changerReglages(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<VueReglages> {
    await this.reglages.changer(valider(schemaReglages, corps), compte, origine);
    return this.lireReglages();
  }

  @Post('reglages/essai')
  @HttpCode(200)
  async essayer(@CompteConnecte() compte: Compte): Promise<{ adresses: string[] }> {
    const cle = 'support:essais:' + compte.id;
    if (await this.limites.atteinte(cle, 10, 3600e3))
      throw new ErreurApi(429, 'rate', MESSAGES.tropDeRequetes);
    await this.limites.noter(cle, 3600e3);
    const adresses = await this.reglages.destinataires((await this.reglages.lire()).adresses);
    if (!adresses.length)
      throw new ErreurApi(400, 'adresse', 'Ajoute d’abord une adresse à prévenir.');
    await this.avis.essayer(adresses);
    return { adresses };
  }

  // ── une conversation ──

  @AussiAide('support')
  @Get(':id')
  lire(@Param('id') id: string, @CompteConnecte() compte: Compte): Promise<ConversationDuSupport> {
    return this.conversations.lirePourLeSupport(id, compte);
  }

  @AussiAide('support')
  @Post(':id/messages')
  @HttpCode(200)
  repondre(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
  ): Promise<ConversationDuSupport> {
    return this.conversations.repondre(id, valider(schemaSaisie, corps), compte);
  }

  /** S'en occuper, régler ou rouvrir. */
  @AussiAide('support')
  @Put(':id')
  agir(
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
  ): Promise<ConversationDuSupport> {
    return this.conversations.agir(id, valider(schemaGeste, corps), compte);
  }

  @AussiAide('support')
  @Post(':id/lu')
  @HttpCode(200)
  async lu(@Param('id') id: string, @Body() corps: unknown): Promise<{ ok: true }> {
    await this.conversations.lu(id, valider(schemaLu, corps).message);
    return { ok: true };
  }
}
