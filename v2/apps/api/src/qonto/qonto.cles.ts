import { Injectable } from '@nestjs/common';
import { ErreurApi } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { Configuration } from '../config/configuration';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { Limites } from '../securite/limites.service';
import { Secrets } from '../securite/secrets';
import { SOCIETE_PRINCIPALE } from '../societes/societes.service';
import { type CompteQonto, type CompteVu, compteVu, comptesActifs } from './qonto';
import { ErreurQonto, QontoClient } from './qonto.client';

/** `societe` : clé saisie dans le logiciel ; `serveur` : variables d'environnement. */
export type SourceCle = 'societe' | 'serveur';

export interface CleSociete {
  source: SourceCle;
  /** Ce qu'attend Qonto (`login:clé`) ; `null` si la clé enregistrée ne se déchiffre plus. */
  auth: string | null;
  login?: string;
  depuis?: string;
}

/** Ce que rend un essai de clé. */
export type EssaiCle = { ok: true; comptes: CompteVu[] } | { ok: false; error: string };

export const MESSAGES_CLE = {
  refusee: 'Qonto refuse cette clé : vérifie l’identifiant et la clé secrète, sans espace.',
  sansAcces: 'Cette clé n’a pas le droit de lire les comptes bancaires de Qonto.',
  injoignable: 'Qonto ne répond pas : rien n’a été enregistré, réessaie plus tard.',
  sansCompte: 'Qonto accepte cette clé, mais ne montre aucun compte bancaire actif.',
  dejaReliee: 'Cette organisation Qonto est déjà reliée à une autre société du logiciel.',
  tropDEssais: 'Trop d’essais : attends un quart d’heure avant de recommencer.',
  rienATester: 'Aucune clé à tester : saisis l’identifiant et la clé secrète.',
} as const;

/** Essais de clé : 10 par société et par compte sur 15 minutes, pour ne pas servir à deviner des clés. */
const ESSAIS_MAX = 10;
const FENETRE_ESSAIS_MS = 15 * 60_000;

/** Une clé de chiffrement par société : un texte chiffré recopié d'une société à l'autre ne sert à rien. */
const usage = (societeId: string): string => 'qonto:' + societeId;

/**
 * Les clés API de Qonto, une par société. Elles sont chiffrées en base et ne
 * ressortent jamais : l'API dit seulement quelle organisation est reliée.
 */
@Injectable()
export class QontoCles {
  constructor(
    private readonly configuration: Configuration,
    private readonly prisma: PrismaService,
    private readonly secrets: Secrets,
    private readonly client: QontoClient,
    private readonly limites: Limites,
    private readonly journal: Journal,
  ) {}

  /** La clé d'une société : la sienne d'abord, sinon celle du serveur pour la société principale. */
  async de(societeId: string): Promise<CleSociete | null> {
    const c = await this.prisma.qontoCle.findUnique({ where: { societeId } });
    if (c) {
      const secret = this.secrets.dechiffrer(c.secret, usage(societeId));
      return {
        source: 'societe',
        auth: secret === null ? null : `${c.login}:${secret}`,
        login: c.login,
        depuis: c.creeLe.toISOString(),
      };
    }
    const auth = societeId === SOCIETE_PRINCIPALE ? this.configuration.qontoAuth : '';
    return auth ? { source: 'serveur', auth } : null;
  }

  /** Les sociétés reliées à Qonto, la principale d'abord. */
  async societes(): Promise<string[]> {
    const L = (
      await this.prisma.qontoCle.findMany({
        select: { societeId: true },
        orderBy: { creeLe: 'asc' },
      })
    ).map((c) => c.societeId);
    const principale = !!this.configuration.qontoAuth || L.includes(SOCIETE_PRINCIPALE);
    return [
      ...(principale ? [SOCIETE_PRINCIPALE] : []),
      ...L.filter((id) => id !== SOCIETE_PRINCIPALE),
    ];
  }

  /** Demande à Qonto la liste des comptes avec cette clé. Rien n'est enregistré. */
  private async essayer(auth: string): Promise<EssaiCle> {
    let comptes: CompteQonto[];
    try {
      comptes = comptesActifs(
        (await this.client.avec(auth).lire<{ bank_accounts?: CompteQonto[] }>('/v2/bank_accounts'))
          .bank_accounts ?? [],
      );
    } catch (e) {
      const statut = e instanceof ErreurQonto ? e.status : undefined;
      return {
        ok: false,
        error:
          statut === 401
            ? MESSAGES_CLE.refusee
            : statut === 403
              ? MESSAGES_CLE.sansAcces
              : MESSAGES_CLE.injoignable,
      };
    }
    if (!comptes.length) return { ok: false, error: MESSAGES_CLE.sansCompte };
    return { ok: true, comptes: comptes.map(compteVu) };
  }

  /** Compte l'essai, et refuse s'il y en a eu trop. */
  private async limiter(societeId: string, compte: Compte): Promise<void> {
    const nom = `qonto:${societeId}:${compte.id}`;
    if (await this.limites.atteinte(nom, ESSAIS_MAX, FENETRE_ESSAIS_MS))
      throw new ErreurApi(429, 'too_many', MESSAGES_CLE.tropDEssais);
    await this.limites.noter(nom, FENETRE_ESSAIS_MS);
  }

  /** Teste la clé déjà réglée pour cette société. */
  async tester(societeId: string, compte: Compte): Promise<EssaiCle> {
    const cle = await this.de(societeId);
    if (!cle?.auth) return { ok: false, error: MESSAGES_CLE.rienATester };
    await this.limiter(societeId, compte);
    return this.essayer(cle.auth);
  }

  /** Essaie une clé et, si Qonto l'accepte, l'enregistre pour la société. */
  async enregistrer(
    societeId: string,
    { login, secret }: { login: string; secret: string },
    compte: Compte,
    origine: ContexteRequete,
  ): Promise<EssaiCle> {
    await this.limiter(societeId, compte);
    const noter = (succes: boolean, motif: string): Promise<void> =>
      this.journal.noter(
        {
          type: 'qonto',
          succes,
          motif,
          identifiant: compte.identifiant,
          utilisateurId: compte.id,
          societeId,
        },
        origine,
      );
    const essai = await this.essayer(`${login}:${secret}`);
    if (!essai.ok) {
      await noter(false, 'clé refusée');
      return essai;
    }
    // une organisation Qonto est une seule entreprise : la relier deux fois mélangerait les comptes
    const ailleurs =
      (await this.prisma.qontoCle.count({ where: { login, societeId: { not: societeId } } })) > 0 ||
      (societeId !== SOCIETE_PRINCIPALE &&
        !!this.configuration.qontoAuth &&
        this.configuration.env.QONTO_LOGIN === login);
    if (ailleurs) {
      await noter(false, 'organisation déjà reliée');
      return { ok: false, error: MESSAGES_CLE.dejaReliee };
    }
    const donnees = {
      login,
      secret: this.secrets.chiffrer(secret, usage(societeId)),
      par: compte.nom || compte.identifiant,
    };
    await this.prisma.$transaction(async (tx) => {
      const avant = await tx.qontoCle.findUnique({ where: { societeId } });
      // une autre organisation : la prochaine synchronisation relit tout son historique
      if (avant?.login !== login) await tx.qontoEtat.deleteMany({ where: { societeId } });
      await tx.qontoCle.upsert({
        where: { societeId },
        create: { societeId, ...donnees },
        update: { ...donnees, creeLe: new Date() },
      });
    });
    await noter(true, 'clé enregistrée');
    return essai;
  }

  /** Retire la clé de la société. Ce qui a déjà été synchronisé reste dans le dossier. */
  async retirer(societeId: string, compte: Compte, origine: ContexteRequete): Promise<void> {
    const [cles] = await this.prisma.$transaction([
      this.prisma.qontoCle.deleteMany({ where: { societeId } }),
      this.prisma.qontoCompte.deleteMany({ where: { societeId } }),
      this.prisma.qontoEtat.deleteMany({ where: { societeId } }),
    ]);
    if (!cles.count) return;
    await this.journal.noter(
      {
        type: 'qonto',
        motif: 'clé retirée',
        identifiant: compte.identifiant,
        utilisateurId: compte.id,
        societeId,
      },
      origine,
    );
  }
}
