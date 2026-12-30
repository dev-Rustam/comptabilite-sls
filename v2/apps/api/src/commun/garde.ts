import {
  type Droits,
  type GesteAide,
  REFUS_DROITS,
  REFUS_SITUATION_SEULE,
  permet,
  refusDroit,
} from '@compta/engine';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { LIMITES, Limites } from '../securite/limites.service';
import { Sessions } from '../securite/sessions.service';
import { Adresses } from './adresses';
import {
  CLE_ADMIN,
  CLE_AIDE,
  CLE_AUSSI_SEULE,
  CLE_CABINET,
  CLE_CALCUL,
  CLE_COMPTE,
  CLE_DROIT,
  CLE_EN_REGARDANT,
  CLE_EQUIPE,
  CLE_MEME_EN_LECTURE,
  CLE_PUBLIC,
  CLE_SANS_CODE,
  CLE_SANS_DEBIT,
  CLE_SITUATION,
  CLE_SUPER,
  type DroitDemande,
} from './decorateurs';
import { ErreurApi, MESSAGES, interdit, introuvable, nonConnecte } from './erreurs';
import {
  type Compte,
  ID_SOCIETE,
  type RequeteCompta,
  droitsSur,
  estAdministrateur,
  estAide,
  estComptable,
  estDuCabinet,
  estSuper,
  peutVoir,
} from './requete';

/** En-tête exigé sur toute écriture : une page d'un autre site ne peut pas l'envoyer (anti-CSRF, comme en v1). */
export const ENTETE_ECRITURE = 'x-compta';

/**
 * Le contrôle d'accès, appliqué à CHAQUE requête, dans cet ordre :
 *
 * 1. pas plus de 900 requêtes par minute et par adresse ;
 * 2. une session valide, sauf pour les routes publiques ;
 * 3. l'en-tête anti-CSRF sur toute écriture ;
 * 4. aucune écriture pendant « Voir comme », et rien d'ouvert sans le code quand il est obligatoire ;
 * 5. le rôle, pour les routes réservées aux administrateurs ou aux comptables ;
 * 6. la société visée (`/societes/:societeId/…`) : il faut y avoir accès ;
 * 7. pas d'écriture pour un compte en lecture seule ;
 * 8. les autorisations du compte sur cette société : rien, voir ou faire, rubrique par rubrique ;
 * 9. l'onglet Situation : fermé à qui ne l'a pas, et seul ouvert à un comptable en « Situation seule ».
 *
 * Rien n'est laissé au site : une requête envoyée directement à l'API passe
 * par les mêmes contrôles.
 */
@Injectable()
export class GardeAcces implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly adresses: Adresses,
    private readonly limites: Limites,
    private readonly sessions: Sessions,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(contexte: ExecutionContext): Promise<boolean> {
    const requete = contexte.switchToHttp().getRequest<RequeteCompta>();
    const cibles = [contexte.getHandler(), contexte.getClass()];
    const marque = (cle: string): boolean =>
      this.reflector.getAllAndOverride<boolean | undefined>(cle, cibles) === true;

    const ip = this.adresses.de(requete);
    requete.compta = {
      ip,
      agent: String(requete.headers['user-agent'] ?? '').slice(0, 160),
      droits: null,
    };

    if (!marque(CLE_SANS_DEBIT) && (await this.limites.requete(ip)) > LIMITES.requetesParMinute) {
      throw new ErreurApi(429, 'rate', MESSAGES.tropDeRequetes, { 'Retry-After': '60' });
    }

    const ecriture = !['GET', 'HEAD', 'OPTIONS'].includes(requete.method);
    const csrf = (): void => {
      if (ecriture && requete.headers[ENTETE_ECRITURE] !== '1') throw interdit();
    };

    if (marque(CLE_PUBLIC)) {
      csrf();
      return true;
    }

    const jeton = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(requete.headers.authorization ?? '')?.[1];
    const session = jeton ? await this.sessions.lire(jeton) : null;
    if (!session) throw nonConnecte();
    const { compte } = session;
    requete.compta.compte = compte;
    requete.compta.sessionId = session.sessionId;

    csrf();
    if (compte.regardePar && ecriture && !marque(CLE_CALCUL) && !marque(CLE_EN_REGARDANT))
      throw interdit(MESSAGES.tuRegardes, 'regarde');
    if (compte.codeAFaire && !marque(CLE_COMPTE) && !marque(CLE_SANS_CODE))
      throw interdit(MESSAGES.codeAFaire, 'code_a_faire');

    const geste = this.reflector.getAllAndOverride<GesteAide | 'lire' | undefined>(
      CLE_AIDE,
      cibles,
    );
    if (geste && compte.role === 'AIDE' && !estAide(compte, geste)) throw interdit(MESSAGES.aide);
    const superOuAide = (c: Compte): boolean => estSuper(c) || (!!geste && estAide(c, geste));

    for (const [cle, permis, refus] of [
      [CLE_SUPER, superOuAide, MESSAGES.superAdmin],
      [CLE_ADMIN, estAdministrateur, MESSAGES.administrateur],
      [CLE_CABINET, marque(CLE_EQUIPE) ? estDuCabinet : estComptable, MESSAGES.comptable],
    ] as const) {
      const reserve = this.reflector.getAllAndOverride<string | boolean | undefined>(cle, cibles);
      if (reserve && !permis(compte)) {
        throw interdit(typeof reserve === 'string' ? reserve : refus);
      }
    }

    const societeId: unknown = requete.params.societeId;
    if (societeId !== undefined) {
      // sans droit sur cette société, on ne dit même pas si elle existe
      if (
        typeof societeId !== 'string' ||
        !ID_SOCIETE.test(societeId) ||
        !peutVoir(compte, societeId)
      ) {
        if (estSuper(compte)) throw introuvable(MESSAGES.societeIntrouvable, 'societe');
        throw interdit(MESSAGES.societeInterdite);
      }
      if ((await this.prisma.societe.count({ where: { id: societeId } })) === 0) {
        throw introuvable(MESSAGES.societeIntrouvable, 'societe');
      }
      requete.compta.droits = droitsSur(compte, societeId);
    }

    if (
      ecriture &&
      compte.lecture &&
      ![CLE_COMPTE, CLE_CALCUL, CLE_MEME_EN_LECTURE].some((cle) => marque(cle))
    ) {
      throw new ErreurApi(403, 'read_only', MESSAGES.lectureSeule);
    }
    const { droits } = requete.compta;
    if (droits) {
      const refus = refuser(
        droits,
        this.reflector.getAllAndOverride<DroitDemande | undefined>(CLE_DROIT, cibles),
      );
      if (refus) throw new ErreurApi(403, 'droits', refus);
    }
    if (marque(CLE_SITUATION) && !compte.situation)
      throw new ErreurApi(403, 'droits', REFUS_DROITS.situation);
    if (societeId !== undefined && compte.situation === 'seule' && !marque(CLE_AUSSI_SEULE))
      throw new ErreurApi(403, 'droits', REFUS_SITUATION_SEULE);
    return true;
  }
}

/** Pourquoi ces autorisations n'ouvrent pas la route, ou `null`. Une route sans règle reste fermée. */
function refuser(droits: Droits, demande: DroitDemande | undefined): string | null {
  if (demande === 'verifie-sur-place') return null;
  if (!demande) return REFUS_DROITS.rien('accueil');
  const { niveau } = demande;
  if ('toutes' in demande) {
    const manque = demande.toutes.find((r) => !permet(droits, r, niveau));
    return manque ? refusDroit(droits, manque, niveau) : null;
  }
  if (demande.une.some((r) => permet(droits, r, niveau))) return null;
  return refusDroit(droits, demande.une[0] ?? 'accueil', niveau);
}
