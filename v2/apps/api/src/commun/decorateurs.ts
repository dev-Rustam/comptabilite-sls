import type { Droits, GesteAide, Niveau, Rubrique } from '@compta/engine';
import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Compte, ContexteRequete, RequeteCompta } from './requete';

export const CLE_PUBLIC = 'compta:public';
export const CLE_SUPER = 'compta:super';
export const CLE_ADMIN = 'compta:administrateur';
export const CLE_CABINET = 'compta:cabinet';
export const CLE_EQUIPE = 'compta:cabinet-equipe';
export const CLE_COMPTE = 'compta:reglage-du-compte';
export const CLE_SANS_DEBIT = 'compta:sans-debit';
export const CLE_CALCUL = 'compta:calcul';
export const CLE_DROIT = 'compta:droit';
export const CLE_AIDE = 'compta:aide';
export const CLE_SANS_CODE = 'compta:sans-code';
export const CLE_EN_REGARDANT = 'compta:en-regardant';
export const CLE_MEME_EN_LECTURE = 'compta:meme-en-lecture';
export const CLE_SITUATION = 'compta:situation';
export const CLE_AUSSI_SEULE = 'compta:aussi-situation-seule';

/** Route ouverte sans connexion (connexion, inscription, surveillance). */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_PUBLIC, true);

/**
 * Route réservée aux super administrateurs.
 *
 * @param message le refus affiché, quand la v1 en avait un particulier pour cette route
 */
export const SuperAdmin = (message?: string): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_SUPER, message ?? true);

/**
 * Dans l'espace du super administrateur, une route ouverte aussi à son équipe : à tous (`lire`), ou
 * à ceux à qui ce geste est confié.
 */
export const AussiAide = (geste: GesteAide | 'lire'): MethodDecorator =>
  SetMetadata(CLE_AIDE, geste);

/** Route réservée aux administrateurs : super administrateurs et administrateurs test. */
export const Administrateur = (message?: string): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_ADMIN, message ?? true);

/** Route réservée aux comptables : la liste de leurs clients et leurs invitations. */
export const Cabinet = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_CABINET, true);

/** Dans l'espace du comptable, une route ouverte aussi à ses collaborateurs : ils ne font que lire. */
export const AussiEquipe = (): MethodDecorator => SetMetadata(CLE_EQUIPE, true);

/**
 * Réglage de son propre compte (double authentification, mot de passe,
 * déconnexion) : permis même à un compte en lecture seule, comme en v1.
 */
export const ReglageDuCompte = (): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_COMPTE, true);

/** Une lecture permise avant d'avoir installé le code obligatoire : qui je suis, l'état de ma sécurité. */
export const SansCode = (): MethodDecorator => SetMetadata(CLE_SANS_CODE, true);

/** La seule écriture permise pendant « Voir comme » : en sortir. */
export const EnRegardant = (): MethodDecorator => SetMetadata(CLE_EN_REGARDANT, true);

/**
 * Demande envoyée en POST mais qui n'enregistre rien (un calcul, une recherche) :
 * permise à un compte en lecture seule.
 */
export const SansEcriture = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_CALCUL, true);

/**
 * Écriture permise à un compte en lecture seule, parce qu'elle ne touche à aucun dossier : écrire au
 * support. Interdite pendant « Voir comme », comme les autres.
 */
export const MemeEnLecture = (): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_MEME_EN_LECTURE, true);

/** Ce qu'une route d'une société demande à un compte limité (client, sous-compte, collaborateur). */
export type DroitDemande =
  | { une: readonly Rubrique[]; niveau: Niveau }
  | { toutes: readonly Rubrique[]; niveau: Niveau }
  /** La route trie elle-même ce qu'elle rend ou ce qu'elle enregistre. */
  | 'verifie-sur-place';

/**
 * L'autorisation demandée à un compte limité. Toute route d'une société doit en porter une : sans
 * elle, la garde refuse. Un compte sans limite (comptable, entreprise seule) passe toujours.
 */
export const Droit = (droit: DroitDemande): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_DROIT, droit);

/** Route de l'onglet Situation : fermée à qui le super administrateur ne l'a pas ouvert. */
export const Situation = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_SITUATION, true);

/**
 * Route d'une société qui reste ouverte à un comptable réglé sur « Situation seule ». Toutes les
 * autres lui sont refusées : une route ajoutée sans y penser reste donc fermée pour lui.
 */
export const AussiSituationSeule = (ouverte = true): MethodDecorator & ClassDecorator =>
  SetMetadata(CLE_AUSSI_SEULE, ouverte);

/** Voir au moins une de ces rubriques. */
export const PeutVoir = (...une: Rubrique[]): MethodDecorator & ClassDecorator =>
  Droit({ une, niveau: 'voir' });

/** Avoir au moins une de ces rubriques « à faire ». */
export const PeutFaire = (...une: Rubrique[]): MethodDecorator & ClassDecorator =>
  Droit({ une, niveau: 'faire' });

/** Route hors du compteur de requêtes (l'adresse de surveillance). */
export const SansLimite = (): MethodDecorator & ClassDecorator => SetMetadata(CLE_SANS_DEBIT, true);

/** Le compte connecté. */
export const CompteConnecte = createParamDecorator((_: unknown, ctx: ExecutionContext): Compte => {
  const compte = ctx.switchToHttp().getRequest<RequeteCompta>().compta.compte;
  if (!compte) throw new Error('Route protégée appelée sans compte : la garde est mal réglée');
  return compte;
});

/** Les autorisations du compte sur la société de l'adresse ; `null` : il ouvre tout. */
export const MesDroits = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Droits | null =>
    ctx.switchToHttp().getRequest<RequeteCompta>().compta.droits,
);

/** L'adresse, le navigateur, le compte et la session de la requête. */
export const Contexte = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): ContexteRequete =>
    ctx.switchToHttp().getRequest<RequeteCompta>().compta,
);
