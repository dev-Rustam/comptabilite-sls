import { Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { ErreurApi } from '../commun/erreurs';
import { Configuration } from '../config/configuration';
import { RedisService } from '../redis/redis.service';

export interface Mail {
  a: string;
  objet: string;
  /** Les paragraphes du mail, en texte simple. */
  lignes: string[];
  bouton?: { texte: string; adresse: string };
}

/** La dernière fois qu'un mail n'est pas parti, tant qu'aucun autre n'est passé depuis. */
export interface PanneMail {
  le: string;
  message: string;
}

const CLE_PANNE = 'compta:courrier:panne';
const ATTENTE_MS = 15_000;
const LOCAL = new Set(['localhost', '127.0.0.1', '::1']);

const echapper = (t: string): string => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Ce qu'on dit quand l'envoi échoue : ce qu'il faut corriger, sans détail technique ni mot de passe. */
export function expliquer(erreur: unknown): string {
  const code = (erreur as { code?: unknown } | null)?.code;
  if (code === 'EAUTH' || code === 'ENOAUTH')
    return 'La boîte mail refuse l’adresse ou le mot de passe. Vérifie COMPTA_MAIL_ADRESSE et COMPTA_MAIL_MOT_DE_PASSE.';
  if (code === 'EENVELOPE') return 'La boîte mail refuse l’adresse du destinataire.';
  if (code === 'EMESSAGE') return 'La boîte mail refuse ce message.';
  if (code === 'ETLS' || code === 'EREQUIRETLS')
    return 'La connexion à la boîte mail n’est pas protégée : le mail n’est pas parti.';
  return 'La boîte mail ne répond pas. Vérifie COMPTA_MAIL_SERVEUR et COMPTA_MAIL_PORT.';
}

/** L'envoi des mails, par la boîte réglée dans les variables d'environnement. */
@Injectable()
export class CourrierService {
  private readonly journal = new Logger(CourrierService.name);

  constructor(
    private readonly configuration: Configuration,
    private readonly redis: RedisService,
  ) {}

  /** L'adresse qui envoie ; vide : aucun mail ne part. */
  get expediteur(): string {
    return this.configuration.boiteMail?.adresse ?? '';
  }

  /** Les variables d'environnement qui manquent pour envoyer. */
  get manquantes(): string[] {
    return this.configuration.mailManquant;
  }

  /** Envoie un mail. Un échec est gardé pour être montré au super administrateur, puis relancé. */
  async envoyer(m: Mail): Promise<void> {
    const boite = this.configuration.boiteMail;
    if (!boite)
      throw new ErreurApi(400, 'mail', 'L’envoi des mails n’est pas encore réglé sur le serveur.');
    const chiffre = boite.port === 465;
    const transport = createTransport({
      host: boite.serveur,
      port: boite.port,
      secure: chiffre,
      // le mot de passe ne part jamais en clair, sauf vers la machine elle-même
      requireTLS: !chiffre && !LOCAL.has(boite.serveur),
      auth: { user: boite.adresse, pass: boite.motDePasse },
      connectionTimeout: ATTENTE_MS,
      greetingTimeout: ATTENTE_MS,
      socketTimeout: ATTENTE_MS,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      await transport.sendMail({
        from: { name: 'Ma compta', address: boite.adresse },
        to: { name: '', address: m.a },
        subject: m.objet,
        text: [...m.lignes, ...(m.bouton ? [`${m.bouton.texte} : ${m.bouton.adresse}`] : [])].join(
          '\n\n',
        ),
        html: enHtml(m),
        // un mail automatique : pas de réponse d'absence en retour
        headers: { 'Auto-Submitted': 'auto-generated' },
      });
      await this.redis.client.del(CLE_PANNE);
    } catch (erreur) {
      const message = expliquer(erreur);
      this.journal.warn(
        `Mail non envoyé : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      const panne: PanneMail = { le: new Date().toISOString(), message };
      await this.redis.client.set(CLE_PANNE, JSON.stringify(panne));
      throw new ErreurApi(502, 'mail', message);
    } finally {
      transport.close();
    }
  }

  async panne(): Promise<PanneMail | null> {
    const brut = await this.redis.client.get(CLE_PANNE);
    return brut ? (JSON.parse(brut) as PanneMail) : null;
  }
}

function enHtml(m: Mail): string {
  const p = m.lignes.map((l) => `<p style="margin:0 0 16px">${echapper(l)}</p>`).join('');
  const lien = m.bouton
    ? `<p style="margin:24px 0"><a href="${echapper(m.bouton.adresse)}" style="background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">${echapper(m.bouton.texte)}</a></p>`
    : '';
  return `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1c1917">${p}${lien}</body></html>`;
}
