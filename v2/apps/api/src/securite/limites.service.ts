import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

const MINUTE = 60_000;

/**
 * Les limites anti-abus, tenues dans Redis (elles survivent à un redémarrage
 * et valent pour toutes les copies de l'API).
 */
export const LIMITES = {
  /** Essais de connexion ratés : 10 par adresse et 20 par compte sur 15 minutes. */
  echecsParAdresse: 10,
  echecsParCompte: 20,
  fenetreEchecs: 15 * MINUTE,
  /** Pause imposée à chaque essai raté, en millisecondes. */
  pauseEchec: 600,
  /** Requêtes : 900 par minute et par adresse. */
  requetesParMinute: 900,
  /** Créations de compte : 5 par heure et par adresse. */
  inscriptionsParAdresse: 5,
  fenetreInscriptionsParAdresse: 60 * MINUTE,
  /** Créations de compte, toutes adresses confondues : 60 sur 15 minutes (comme en v1). */
  inscriptionsEnTout: 60,
  fenetreInscriptionsEnTout: 15 * MINUTE,
  /** Liens de dépôt ou d'invitation faux ou éteints : 20 essais par adresse sur 15 minutes. */
  liensRates: 20,
  fenetreLiensRates: 15 * MINUTE,
  /** Support, par compte et par heure : messages, nouvelles questions, captures jointes. */
  messagesSupport: 60,
  questionsSupport: 10,
  jointsSupport: 20,
  fenetreSupport: 60 * MINUTE,
} as const;

/** Ajoute 1 au compteur et lui donne sa durée de vie à sa création, d'un seul geste. */
const SCRIPT_DEBIT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return n`;

@Injectable()
export class Limites {
  /** Pause après un essai raté (les tests la raccourcissent). */
  pauseEchec: number = LIMITES.pauseEchec;

  constructor(private readonly redis: RedisService) {}

  private cle(nom: string): string {
    return 'compta:limite:' + nom;
  }

  /** Note un événement (un essai raté, un compte créé) à l'instant présent. */
  async noter(nom: string, fenetreMs: number): Promise<void> {
    const maintenant = Date.now();
    await this.redis.client
      .multi()
      .zadd(this.cle(nom), maintenant, `${maintenant}:${randomBytes(6).toString('hex')}`)
      .pexpire(this.cle(nom), fenetreMs)
      .exec();
  }

  /** Nombre d'événements notés pendant la fenêtre qui se termine maintenant. */
  async nombre(nom: string, fenetreMs: number): Promise<number> {
    const maintenant = Date.now();
    const resultat = await this.redis.client
      .multi()
      .zremrangebyscore(this.cle(nom), 0, maintenant - fenetreMs)
      .zcard(this.cle(nom))
      .exec();
    return Number(resultat?.[1]?.[1] ?? 0);
  }

  /** La limite est-elle atteinte ? */
  async atteinte(nom: string, max: number, fenetreMs: number): Promise<boolean> {
    return (await this.nombre(nom, fenetreMs)) >= max;
  }

  async effacer(nom: string): Promise<void> {
    await this.redis.client.del(this.cle(nom));
  }

  /** Compte une requête de plus pour cette adresse ; rend le total de la minute en cours. */
  async requete(ip: string): Promise<number> {
    return Number(
      await this.redis.client.eval(SCRIPT_DEBIT, 1, this.cle('requetes:' + ip), MINUTE),
    );
  }

  // ── essais de connexion ──

  /** Trop d'essais ratés depuis cette adresse ou sur ce compte ? */
  async connexionBloquee(ip: string, identifiant: string): Promise<boolean> {
    const [adresse, compte] = await Promise.all([
      this.atteinte('echecs:ip:' + ip, LIMITES.echecsParAdresse, LIMITES.fenetreEchecs),
      this.atteinte('echecs:compte:' + identifiant, LIMITES.echecsParCompte, LIMITES.fenetreEchecs),
    ]);
    return adresse || compte;
  }

  /** Note un essai raté, puis fait attendre (la pause ralentit les essais en série). */
  async echecConnexion(ip: string, identifiant: string): Promise<void> {
    await Promise.all([
      this.noter('echecs:ip:' + ip, LIMITES.fenetreEchecs),
      this.noter('echecs:compte:' + identifiant, LIMITES.fenetreEchecs),
    ]);
    await new Promise((r) => setTimeout(r, this.pauseEchec));
  }

  /** Connexion réussie : l'adresse repart de zéro (le compteur du compte, lui, reste, comme en v1). */
  async connexionReussie(ip: string): Promise<void> {
    await this.effacer('echecs:ip:' + ip);
  }

  // ── créations de compte ──

  async inscriptionBloquee(ip: string): Promise<boolean> {
    const [adresse, tous] = await Promise.all([
      this.atteinte(
        'inscription:ip:' + ip,
        LIMITES.inscriptionsParAdresse,
        LIMITES.fenetreInscriptionsParAdresse,
      ),
      this.atteinte(
        'inscription:tous',
        LIMITES.inscriptionsEnTout,
        LIMITES.fenetreInscriptionsEnTout,
      ),
    ]);
    return adresse || tous;
  }

  /** Une demande de création de compte, réussie ou refusée, compte pour l'adresse (comme en v1). */
  async inscriptionTentee(ip: string): Promise<void> {
    await this.noter('inscription:ip:' + ip, LIMITES.fenetreInscriptionsParAdresse);
  }

  /** Un compte a vraiment été créé : il compte aussi dans le total. */
  async inscriptionFaite(): Promise<void> {
    await this.noter('inscription:tous', LIMITES.fenetreInscriptionsEnTout);
  }
}
