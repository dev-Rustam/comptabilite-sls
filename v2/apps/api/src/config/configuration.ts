import { join, resolve } from 'node:path';
import { Global, Injectable, Module } from '@nestjs/common';
import { type Environnement, lireEnv } from './env';

/** Modèle d'IA utilisé quand ANTHROPIC_MODEL n'est pas renseigné (celui de la v1). */
export const MODELE_IA_PAR_DEFAUT = 'claude-haiku-5-5';

/** Configuration de l'API, lue une seule fois au démarrage. */
@Injectable()
export class Configuration {
  readonly env: Environnement = lireEnv();

  /** La création de compte publique est ouverte, sauf si COMPTA_INSCRIPTION vaut 0. */
  get inscriptionOuverte(): boolean {
    return this.env.COMPTA_INSCRIPTION !== '0';
  }

  /** La double authentification est proposée seulement si COMPTA_2FA vaut 1. */
  get doubleAuth(): boolean {
    return this.env.COMPTA_2FA === '1';
  }

  /** Identifiants Qonto (`login:clé`), ou vide si la connexion n'est pas réglée. */
  get qontoAuth(): string {
    const { QONTO_LOGIN, QONTO_SECRET_KEY } = this.env;
    return QONTO_LOGIN && QONTO_SECRET_KEY ? `${QONTO_LOGIN}:${QONTO_SECRET_KEY}` : '';
  }

  get iaCle(): string {
    return this.env.ANTHROPIC_API_KEY ?? '';
  }

  get iaModele(): string {
    return this.env.ANTHROPIC_MODEL ?? MODELE_IA_PAR_DEFAUT;
  }

  /** La boîte mail qui envoie les avis, ou `null` si elle n'est pas réglée en entier. */
  get boiteMail(): { serveur: string; port: number; adresse: string; motDePasse: string } | null {
    const {
      COMPTA_MAIL_SERVEUR: serveur,
      COMPTA_MAIL_PORT: port,
      COMPTA_MAIL_ADRESSE: adresse,
      COMPTA_MAIL_MOT_DE_PASSE: motDePasse,
    } = this.env;
    return serveur && adresse && motDePasse ? { serveur, port, adresse, motDePasse } : null;
  }

  /** Les variables de la boîte mail qui restent à remplir, pour le dire au super administrateur. */
  get mailManquant(): string[] {
    return (
      ['COMPTA_MAIL_SERVEUR', 'COMPTA_MAIL_ADRESSE', 'COMPTA_MAIL_MOT_DE_PASSE'] as const
    ).filter((nom) => !this.env[nom]);
  }

  /** Dossier des données sur disque (monté sur un volume dans le conteneur). */
  get dossierDonnees(): string {
    return resolve(this.env.COMPTA_DATA ?? join(process.cwd(), 'data'));
  }

  /** Dossier des fichiers déposés : même nom qu'en v1, pour la reprise des données. */
  get dossierFichiers(): string {
    return join(this.dossierDonnees, 'justificatifs');
  }

  /** Les captures jointes aux messages du support, à part des justificatifs. */
  get dossierSupport(): string {
    return join(this.dossierDonnees, 'support');
  }
}

@Global()
@Module({ providers: [Configuration], exports: [Configuration] })
export class ConfigurationModule {}
