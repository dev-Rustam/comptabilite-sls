import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Une erreur rendue au site : un code court et, quand il y a quelque chose à
 * dire à la personne, un message en français (même forme qu'en v1 :
 * `{ error, message }`).
 */
export class ErreurApi extends HttpException {
  constructor(
    statut: number,
    readonly code: string,
    message?: string,
    readonly entetes: Record<string, string> = {},
  ) {
    super(message ? { error: code, message } : { error: code }, statut);
  }
}

export const invalide = (message: string, code = 'invalid'): ErreurApi =>
  new ErreurApi(400, code, message);
export const nonConnecte = (): ErreurApi => new ErreurApi(401, 'login');
export const interdit = (message?: string, code = 'forbidden'): ErreurApi =>
  new ErreurApi(403, code, message);
export const introuvable = (message?: string, code = 'not_found'): ErreurApi =>
  new ErreurApi(404, code, message);

export const MESSAGES = {
  serveur: 'Erreur serveur, réessaie.',
  tropLourd: 'Fichier trop lourd (20 Mo maximum).',
  tropDeRequetes: 'Trop de requêtes, réessaie dans une minute.',
  tropDEssais: 'Trop d’essais, réessaie dans un quart d’heure.',
  lectureSeule: 'Accès en lecture seule',
  superAdmin: 'Réservé aux super administrateurs',
  administrateur: 'Réservé aux administrateurs',
  comptable: 'Réservé aux comptables',
  aide: 'Le super admin ne t’a pas confié ce geste.',
  tuRegardes: 'Tu regardes. Pour corriger, tu ouvres le dossier avec ton propre compte.',
  codeAFaire: 'Installe d’abord le code à la connexion : il est obligatoire pour ton compte.',
  societeIntrouvable: 'Société introuvable',
  societeInterdite: "Tu n'as pas accès à cette société",
} as const;

/** Met toutes les erreurs à la même forme, sans jamais montrer un détail technique. */
@Catch()
export class FiltreErreurs implements ExceptionFilter {
  private readonly journal = new Logger('Erreur');

  catch(erreur: unknown, hote: ArgumentsHost): void {
    const reponse = hote.switchToHttp().getResponse<Response>();
    if (reponse.headersSent) return;
    reponse.setHeader('Cache-Control', 'no-store');
    if (erreur instanceof ErreurApi) {
      for (const [nom, valeur] of Object.entries(erreur.entetes)) reponse.setHeader(nom, valeur);
      reponse.status(erreur.getStatus()).json(erreur.getResponse());
      return;
    }
    if (erreur instanceof PayloadTooLargeException || estTropLourd(erreur)) {
      reponse.status(413).json({ error: 'too_large', message: MESSAGES.tropLourd });
      return;
    }
    if (erreur instanceof HttpException) {
      const statut = erreur.getStatus();
      const corps = erreur.getResponse();
      // l'adresse de surveillance rend son état tel quel
      if (typeof corps === 'object' && 'ok' in corps) {
        reponse.status(statut).json(corps);
        return;
      }
      const code =
        statut === 404
          ? 'not_found'
          : statut === 405
            ? 'method'
            : statut < 500
              ? 'invalid_argument'
              : 'server';
      reponse
        .status(statut)
        .json(statut >= 500 ? { error: code, message: MESSAGES.serveur } : { error: code });
      return;
    }
    this.journal.error(erreur instanceof Error ? (erreur.stack ?? erreur.message) : String(erreur));
    reponse.status(500).json({ error: 'server', message: MESSAGES.serveur });
  }
}

/** Erreur du lecteur de corps d'Express quand l'envoi dépasse la taille permise. */
function estTropLourd(erreur: unknown): boolean {
  return (
    typeof erreur === 'object' &&
    erreur !== null &&
    'type' in erreur &&
    (erreur as { type?: unknown }).type === 'entity.too.large'
  );
}
