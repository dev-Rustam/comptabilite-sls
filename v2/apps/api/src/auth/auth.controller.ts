import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  CompteConnecte,
  Contexte,
  Public,
  ReglageDuCompte,
  SuperAdmin,
} from '../commun/decorateurs';
import { type Compte, type ContexteRequete, roleV1 } from '../commun/requete';
import { valider } from '../commun/validation';
import { Configuration } from '../config/configuration';
import { Journal, type LigneJournal } from '../securite/journal.service';
import { type SessionOuverte, Sessions } from '../securite/sessions.service';
import { type ResumeSociete, SocietesService } from '../societes/societes.service';
import {
  AuthService,
  type EtatSecurite,
  type ResultatConnexion,
  schemaCode,
  schemaConnexion,
  schemaInscription,
  schemaMotDePasse,
} from './auth.service';

/** Ce que le site sait du compte connecté. */
export interface Moi {
  login: string;
  nom: string;
  role: 'superadmin' | 'client' | 'comptable';
  /** Administrateur principal (identifiant `admin`). */
  principal: boolean;
  lecture: boolean;
  /** Les sociétés que ce compte peut ouvrir. */
  societes: ResumeSociete[];
}

/** Connexion et création de compte : les seules routes ouvertes sans session. */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: Sessions,
    private readonly configuration: Configuration,
  ) {}

  /** Ce que la page de connexion doit proposer. */
  @Public()
  @Get('reglages')
  reglages(): { inscription: boolean; doubleAuth: boolean } {
    return {
      inscription: this.configuration.inscriptionOuverte,
      doubleAuth: this.configuration.doubleAuth,
    };
  }

  @Public()
  @Post('connexion')
  @HttpCode(200)
  connexion(
    @Body() corps: unknown,
    @Contexte() origine: ContexteRequete,
  ): Promise<ResultatConnexion> {
    return this.auth.connexion(valider(schemaConnexion, corps), origine);
  }

  @Public()
  @Post('code')
  @HttpCode(200)
  code(@Body() corps: unknown, @Contexte() origine: ContexteRequete): Promise<SessionOuverte> {
    return this.auth.code(valider(schemaCode, corps), origine);
  }

  @Public()
  @Post('inscription')
  @HttpCode(200)
  inscription(
    @Body() corps: unknown,
    @Contexte() origine: ContexteRequete,
  ): Promise<SessionOuverte & { societe: string }> {
    return this.auth.inscription(valider(schemaInscription, corps), origine);
  }

  /** Ferme la session en cours. */
  @ReglageDuCompte()
  @Post('deconnexion')
  @HttpCode(200)
  async deconnexion(@Contexte() origine: ContexteRequete): Promise<{ ok: true }> {
    if (origine.sessionId) await this.sessions.fermer(origine.sessionId);
    return { ok: true };
  }
}

/** Le compte connecté et les réglages de sa sécurité. */
@Controller()
export class CompteController {
  constructor(
    private readonly auth: AuthService,
    private readonly societes: SocietesService,
    private readonly journal: Journal,
  ) {}

  @Get('moi')
  async moi(@CompteConnecte() compte: Compte): Promise<Moi> {
    return {
      login: compte.identifiant,
      nom: compte.nom,
      role: roleV1(compte.role),
      principal: compte.principal,
      lecture: compte.lecture,
      societes: await this.societes.visibles(compte),
    };
  }

  @Get('securite')
  etat(@CompteConnecte() compte: Compte): Promise<EtatSecurite> {
    return this.auth.etatSecurite(compte);
  }

  @ReglageDuCompte()
  @Post('securite/totp/debut')
  @HttpCode(200)
  totpDebut(@CompteConnecte() compte: Compte): Promise<{ secret: string; uri: string }> {
    return this.auth.totpDebut(compte);
  }

  @ReglageDuCompte()
  @Post('securite/totp/confirmer')
  @HttpCode(200)
  totpConfirmer(
    @CompteConnecte() compte: Compte,
    @Body() corps: unknown,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true; secours: string[] }> {
    return this.auth.totpConfirmer(compte, valider(schemaCode, corps).code, origine);
  }

  @ReglageDuCompte()
  @Post('securite/totp/desactiver')
  @HttpCode(200)
  async totpDesactiver(
    @CompteConnecte() compte: Compte,
    @Body() corps: unknown,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.auth.totpDesactiver(compte, valider(schemaCode, corps).code, origine);
    return { ok: true };
  }

  /** « Déconnecter tous mes autres appareils ». */
  @ReglageDuCompte()
  @Post('securite/deconnexion')
  @HttpCode(200)
  async deconnecterAutres(
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.auth.deconnecterAutres(compte, origine);
    return { ok: true };
  }

  @ReglageDuCompte()
  @Post('securite/mot-de-passe')
  @HttpCode(200)
  async motDePasse(
    @CompteConnecte() compte: Compte,
    @Body() corps: unknown,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.auth.changerMotDePasse(compte, valider(schemaMotDePasse, corps), origine);
    return { ok: true };
  }

  /** Journal des connexions et des actions sensibles : les 300 derniers événements. */
  @SuperAdmin()
  @Get('securite/journal')
  journalSecurite(): Promise<LigneJournal[]> {
    return this.journal.derniers();
  }
}
