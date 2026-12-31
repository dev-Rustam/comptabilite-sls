import type { DroitsAide, ModeSituation } from '@compta/engine';
import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  AussiAide,
  CompteConnecte,
  Contexte,
  EnRegardant,
  Public,
  ReglageDuCompte,
  SansCode,
  SuperAdmin,
} from '../commun/decorateurs';
import { type Compte, type ContexteRequete, type NomRole, nomRole } from '../commun/requete';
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
  schemaVoirComme,
} from './auth.service';

/** Ce que le site sait du compte connecté. */
export interface Moi {
  login: string;
  nom: string;
  role: NomRole;
  /** Administrateur principal (identifiant `admin`). */
  principal: boolean;
  lecture: boolean;
  /** Les sociétés que ce compte peut ouvrir. */
  societes: ResumeSociete[];
  /** Équipe du super administrateur : les gestes qui lui sont confiés. */
  aide?: DroitsAide;
  /** L'onglet Situation : en plus des autres (`plus`) ou seul (`seule`) ; absent : fermé. */
  situation?: ModeSituation;
  /** Le code à la connexion est obligatoire, et reste à installer : rien d'autre ne s'ouvre. */
  codeAFaire?: true;
  /** « Voir comme » : cet écran est regardé par quelqu'un d'autre, en lecture seule. */
  regarde?: { id: string; par: string };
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

  /** « Voir comme » : la session rendue montre l'écran de ce compte, sans pouvoir rien modifier. */
  @SuperAdmin()
  @AussiAide('voirComme')
  @Post('voir-comme')
  @HttpCode(200)
  voirComme(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<SessionOuverte> {
    return this.auth.voirComme(valider(schemaVoirComme, corps).compte, compte, origine);
  }

  /** Ferme la session en cours. Pendant « Voir comme », on en sort. */
  @ReglageDuCompte()
  @EnRegardant()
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

  @SansCode()
  @Get('moi')
  async moi(@CompteConnecte() compte: Compte): Promise<Moi> {
    return {
      login: compte.identifiant,
      nom: compte.nom,
      role: nomRole(compte.role),
      principal: compte.principal,
      lecture: compte.lecture,
      societes: compte.codeAFaire ? [] : await this.societes.visibles(compte),
      ...(compte.aide ? { aide: compte.aide } : {}),
      ...(compte.situation ? { situation: compte.situation } : {}),
      ...(compte.codeAFaire ? { codeAFaire: true } : {}),
      ...(compte.regardePar
        ? { regarde: { id: compte.id, par: compte.regardePar.identifiant } }
        : {}),
    };
  }

  @SansCode()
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
  @AussiAide('journal')
  @Get('securite/journal')
  journalSecurite(@CompteConnecte() compte: Compte): Promise<LigneJournal[]> {
    return this.journal.derniers({ pourAide: compte.role === 'AIDE' });
  }
}
