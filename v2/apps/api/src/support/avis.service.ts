import { estAdresseMail } from '@compta/engine';
import { Injectable, Logger } from '@nestjs/common';
import { nomDuCompte, nomPublic } from '../cabinet/rattachement';
import { PrismaService } from '../prisma/prisma.service';
import { Taches } from '../taches/taches';
import { CourrierService, type Mail } from './courrier.service';
import { ReglagesSupportService, repondAuSupport } from './reglages.service';

/** Qui prévenir : ceux qui répondent, ou la personne qui a posé la question. */
export type CoteAvis = 'support' | 'auteur';

/** Le mail part si le message n'est toujours pas lu au bout de deux minutes. */
export const DELAI_AVIS_MS = 2 * 60_000;

/**
 * Les mails du support. Ils disent qu'un message attend, avec un lien, et jamais ce qu'il contient :
 * un mail se lit et se transfère plus facilement qu'une page protégée.
 */
@Injectable()
export class AvisService {
  private readonly journal = new Logger(AvisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly taches: Taches,
    private readonly courrier: CourrierService,
    private readonly reglages: ReglagesSupportService,
  ) {}

  /** Une panne ici ne doit jamais empêcher un message d'être envoyé. */
  async programmer(conversationId: string, cote: CoteAvis): Promise<void> {
    if (!this.taches.automatique || !this.courrier.expediteur) return;
    try {
      await this.taches.lancer(
        'courrier',
        'prevenir',
        { conversationId, cote },
        { delay: DELAI_AVIS_MS, attempts: 4, backoff: { type: 'exponential', delay: 60_000 } },
      );
    } catch (erreur) {
      this.journal.warn(`Avis non programmé : ${String(erreur)}`);
    }
  }

  /**
   * Envoie le mail si un message attend encore, et rend le nombre de personnes prévenues. Un seul
   * mail par conversation tant que la personne n'est pas venue lire.
   */
  async prevenir(conversationId: string, cote: CoteAvis): Promise<number> {
    const c = await this.prisma.conversationSupport.findUnique({
      where: { id: conversationId },
      include: { auteur: true, prisPar: true, societe: true },
    });
    if (!c || !this.courrier.expediteur) return 0;
    const pourLeSupport = cote === 'support';
    // réglée ou répondue entre-temps : plus personne n'attend
    if (pourLeSupport && c.statut !== 'A_TRAITER') return 0;
    const [lu, prevenu] = pourLeSupport ? [c.luSupport, c.mailSupport] : [c.luAuteur, c.mailAuteur];
    const attend = await this.prisma.messageSupport.findFirst({
      where: {
        conversationId,
        duSupport: !pourLeSupport,
        automatique: false,
        ...(lu ? { creeLe: { gt: lu } } : {}),
      },
      include: { auteur: true },
      orderBy: { creeLe: 'desc' },
    });
    if (!attend || (prevenu && (!lu || prevenu > lu))) return 0;

    const { adresses, site } = await this.reglages.lire();
    let mails: Mail[];
    if (pourLeSupport) {
      const { prisPar } = c;
      const enCharge = prisPar && repondAuSupport(prisPar) && estAdresseMail(prisPar.identifiant);
      const a = enCharge ? [prisPar.identifiant] : await this.reglages.destinataires(adresses);
      const societe = c.societe?.nom || c.societe?.nomProvisoire;
      const qui = nomDuCompte(c.auteur) + (societe ? ` (${societe})` : '');
      mails = a.map((adresse) => ({
        a: adresse,
        objet: `Support : ${nomDuCompte(c.auteur)} attend une réponse`,
        lignes: [`${qui} a écrit au support et attend une réponse.`],
        ...(site && {
          bouton: {
            texte: 'Lire et répondre',
            adresse: `${site}/ouvrir#/admin/support/${c.id}`,
          },
        }),
      }));
    } else {
      if (c.auteur.bloqueLe || !estAdresseMail(c.auteur.identifiant)) return 0;
      mails = [
        {
          a: c.auteur.identifiant,
          objet: 'Le support a répondu à ta question',
          lignes: [
            `${(attend.auteur && nomPublic(attend.auteur)) || 'Le support'} a répondu à ta question dans Ma compta.`,
            'Pour lui répondre, passe par le bouton « Aide » du logiciel : une réponse à ce mail ne serait pas lue.',
          ],
          ...(site && { bouton: { texte: 'Lire la réponse', adresse: `${site}/ouvrir#aide` } }),
        },
      ];
    }
    if (!mails.length) return 0;
    let partis = 0;
    let echec: unknown = null;
    for (const m of mails) {
      try {
        await this.courrier.envoyer(m);
        partis++;
      } catch (erreur) {
        echec = erreur;
      }
    }
    // une adresse fausse parmi d'autres ne fait pas réécrire à tout le monde
    if (!partis) throw echec;
    await this.prisma.conversationSupport.update({
      where: { id: c.id },
      data: { [pourLeSupport ? 'mailSupport' : 'mailAuteur']: attend.creeLe },
    });
    return partis;
  }

  /** Le mail d'essai des réglages : part tout de suite, et dit pourquoi s'il ne part pas. */
  async essayer(adresses: readonly string[]): Promise<void> {
    const { site } = await this.reglages.lire();
    for (const a of adresses)
      await this.courrier.envoyer({
        a,
        objet: 'Mail d’essai de Ma compta',
        lignes: [
          'Ce mail est un essai : l’envoi marche.',
          'Tu recevras un mail comme celui-ci quand une question attend ta réponse.',
        ],
        ...(site && {
          bouton: { texte: 'Ouvrir le support', adresse: `${site}/ouvrir#/admin/support` },
        }),
      });
  }
}
