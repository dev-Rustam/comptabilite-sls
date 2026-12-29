import type { NestExpressApplication } from '@nestjs/platform-express';
import { type NextFunction, type Request, type Response, json } from 'express';
import { entetesSecurite } from './entetes';
import { FiltreErreurs } from './erreurs';

/** Taille maximale d'une écriture en JSON : 512 Ko, comme en v1. */
export const TAILLE_JSON = 512 * 1024;
/** Taille maximale d'une demande de connexion ou d'inscription : 10 Ko, comme en v1. */
export const TAILLE_JSON_PUBLIC = 10_000;

/**
 * Les routes qui reçoivent un fichier brut : dépôt d'un fichier, lecture d'un relevé de banque en
 * PDF, capture jointe à un message du support.
 */
const DEPOT = /^\/(societes\/[^/]+\/(fichiers|banque\/releve)|support\/fichiers)\/?$/;

/**
 * Réglages communs au serveur et aux tests : en-têtes de sécurité, taille des
 * envois, forme des erreurs. L'application doit être créée avec
 * `bodyParser: false` : la lecture des envois est réglée ici.
 */
export function configurer(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  // l'API est derrière le site : elle ne se fie à aucun en-tête de proxy toute seule
  app.set('trust proxy', false);
  app.set('etag', false);
  app.use(entetesSecurite);
  app.use('/auth', json({ limit: TAILLE_JSON_PUBLIC, strict: true }));
  const lireJson = json({ limit: TAILLE_JSON, strict: true });
  app.use((requete: Request, reponse: Response, suite: NextFunction) => {
    // un fichier déposé est lu par sa route, après le contrôle d'accès, quel que soit son type annoncé
    if (requete.method === 'POST' && DEPOT.test(requete.path)) suite();
    else lireJson(requete, reponse, suite);
  });
  app.useGlobalFilters(new FiltreErreurs());
}
