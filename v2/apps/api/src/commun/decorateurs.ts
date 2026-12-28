import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Compte, ContexteRequete, RequeteCompta } from './requete';

export const CLE_PUBLIC = 'compta:public';
export const CLE_SUPER = 'compta:super';
export const CLE_ADMIN = 'compta:administrateur';
export const CLE_CABINET = 'compta:cabinet';
export const CLE_COMPTE = 'compta:reglage-du-compte';
export const CLE_SANS_DEBIT = 'compta:sans-debit';
export const CLE_CALCUL = 'compta:calcul';

/** Route ouverte sans connexion (connexion, inscription, surveillance). */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_PUBLIC, true);

/**
 * Route réservée aux super administrateurs.
 *
 * @param message le refus affiché, quand la v1 en avait un particulier pour cette route
 */
export const SuperAdmin = (message?: string): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_SUPER, message ?? true);

/** Route réservée aux administrateurs : super administrateurs et administrateurs test. */
export const Administrateur = (message?: string): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_ADMIN, message ?? true);

/** Route réservée aux comptables : la liste de leurs clients et leurs invitations. */
export const Cabinet = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_CABINET, true);

/**
 * Réglage de son propre compte (double authentification, mot de passe,
 * déconnexion) : permis même à un compte en lecture seule, comme en v1.
 */
export const ReglageDuCompte = (): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_COMPTE, true);

/**
 * Demande envoyée en POST mais qui n'enregistre rien (un calcul, une recherche) :
 * permise à un compte en lecture seule.
 */
export const SansEcriture = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_CALCUL, true);

/** Route hors du compteur de requêtes (l'adresse de surveillance). */
export const SansLimite = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_SANS_DEBIT, true);

/** Le compte connecté. */
export const CompteConnecte = createParamDecorator((_: unknown, ctx: ExecutionContext): Compte => {
  const compte = ctx.switchToHttp().getRequest<RequeteCompta>().compta.compte;
  if (!compte) throw new Error('Route protégée appelée sans compte : la garde est mal réglée');
  return compte;
});

/** L'adresse, le navigateur, le compte et la session de la requête. */
export const Contexte = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): ContexteRequete =>
    ctx.switchToHttp().getRequest<RequeteCompta>().compta,
);
