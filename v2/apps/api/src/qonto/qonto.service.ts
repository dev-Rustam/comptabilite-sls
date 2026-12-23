import { randomBytes } from 'node:crypto';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ErreurApi } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import { CODE_DOSSIER_CHANGE, DossierService } from '../dossier/dossier.service';
import { FichiersService } from '../fichiers/fichiers.service';
import { TYPES, contenuConforme } from '../fichiers/signatures';
import { PrismaService } from '../prisma/prisma.service';
import { RapprochementService } from '../rapprochement/rapprochement.service';
import { RedisService } from '../redis/redis.service';
import { Taches } from '../taches/taches';
import {
  type BilanQonto,
  type CompteQonto,
  type CompteVu,
  type DonneesQonto,
  type EchecQonto,
  type FactureQonto,
  MESSAGES_QONTO,
  type OperationQonto,
  type ResultatQonto,
  type Telechargement,
  cheminFactures,
  cheminOperations,
  comptesActifs,
  debutHistorique,
  depuis,
  extensionQonto,
  fichierQonto,
  parisDate,
  passageQonto,
} from './qonto';
import { type AppelsQonto, ErreurQonto, QontoClient } from './qonto.client';
import { QontoCles, type SourceCle } from './qonto.cles';

/** Marque des écritures faites par la synchronisation. */
export const ORIGINE_QONTO = 'qonto';

/** Toutes les 30 minutes, comme en v1. */
const INTERVALLE_MS = 30 * 60e3;

/** Le témoin « synchronisation en cours » d'une société, dans Redis. */
const cleEnCours = (societeId: string): string => 'compta:qonto:en-cours:' + societeId;
/** Le témoin s'efface seul au bout de ce délai si le serveur s'arrête en pleine synchronisation. */
const DUREE_TEMOIN_S = 15 * 60;

/** Ce que rend une synchronisation (mêmes noms qu'en v1). */
export type ReponseSynchro = ({ ok: true } & BilanQonto) | { ok: false; error: string };

/** L'état montré à l'écran (mêmes noms qu'en v1). */
export interface EtatQonto {
  configure: boolean;
  enCours: boolean;
  lastSync?: string;
  comptes?: CompteVu[];
  dernier?: BilanQonto;
  error?: string;
  lastTry?: string;
  /** D'où vient la clé : saisie pour la société, ou réglée sur le serveur (société principale). */
  source?: SourceCle;
  /** L'organisation Qonto reliée, et depuis quand (clé saisie dans le logiciel). */
  login?: string;
  depuis?: string;
}

/** Quand le contenu ne correspond pas au type annoncé, les types qu'on sait reconnaître. */
const RECONNUS = ['.pdf', '.png', '.jpg', '.gif', '.webp', '.heic', '.xml'] as const;

/**
 * L'extension sous laquelle ranger un fichier venu de Qonto : celle de la v1
 * si le contenu lui correspond, sinon celle que le contenu révèle. Un contenu
 * qu'on ne reconnaît pas est refusé, comme pour un fichier déposé à la main.
 */
export function extensionVerifiee(annoncee: string, contenu: Buffer): string {
  if (TYPES[annoncee] && contenuConforme(annoncee, contenu)) return annoncee;
  const reelle = RECONNUS.find((ext) => contenuConforme(ext, contenu));
  if (!reelle) throw new Error(MESSAGES_QONTO.typeRefuse);
  return reelle;
}

const echecDe = (erreur: unknown): EchecQonto => ({
  message: erreur instanceof Error ? erreur.message : String(erreur),
  ...(erreur instanceof ErreurQonto && erreur.status !== undefined
    ? { status: erreur.status }
    : {}),
});

/**
 * Synchronisation avec Qonto (API officielle) : opérations, TVA, justificatifs
 * joints et factures fournisseurs, toutes les 30 minutes et à la demande. Chaque
 * société a sa clé, saisie dans Société › Connexions ; la société principale peut
 * garder celle des variables d'environnement, comme en v1.
 */
@Injectable()
export class QontoService implements OnApplicationBootstrap {
  private readonly journal = new Logger(QontoService.name);

  constructor(
    private readonly cles: QontoCles,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly dossiers: DossierService,
    private readonly fichiers: FichiersService,
    private readonly rapprochement: RapprochementService,
    private readonly client: QontoClient,
    private readonly horloge: Horloge,
    private readonly taches: Taches,
  ) {}

  onApplicationBootstrap(): void {
    if (this.taches.automatique) void this.rendezVous();
  }

  /** Le rendez-vous des 30 minutes : pris si une société est reliée à Qonto, retiré sinon. */
  private async rendezVous(): Promise<void> {
    try {
      await ((
        await this.cles.societes()
      ).length
        ? this.taches.programmer('qonto', 'synchro', INTERVALLE_MS, { full: false })
        : this.taches.deprogrammer('qonto', 'synchro'));
    } catch (e) {
      this.journal.warn(`Rendez-vous Qonto : ${String(e)}`);
    }
  }

  /** Une clé vient d'être ajoutée ou retirée : la première synchronisation part tout de suite. */
  async cleChangee(societeId: string, ajoutee: boolean): Promise<void> {
    if (!this.taches.automatique) return;
    await this.rendezVous();
    if (ajoutee) await this.taches.lancer('qonto', 'synchro', { societeId, full: true });
  }

  /** Le passage des 30 minutes : chaque société reliée, l'une après l'autre. */
  async synchroniserTout(full: boolean): Promise<void> {
    for (const societeId of await this.cles.societes()) await this.synchroniser(societeId, full);
  }

  // ───────────── état ─────────────

  async enCours(societeId: string): Promise<boolean> {
    return (await this.redis.client.exists(cleEnCours(societeId))) === 1;
  }

  /** Où en est la connexion à Qonto, pour l'écran Banque. */
  async etat(societeId: string): Promise<EtatQonto> {
    const enCours = await this.enCours(societeId);
    const cle = await this.cles.de(societeId);
    const base = {
      configure: !!cle,
      enCours,
      ...(cle ? { source: cle.source } : {}),
      ...(cle?.source === 'societe' ? { login: cle.login, depuis: cle.depuis } : {}),
    };
    // (sans clé, le dernier état connu reste rendu : celui repris de la v1, par exemple)
    if (cle?.auth === null) return { ...base, error: MESSAGES_QONTO.cleIllisible };
    const etat = await this.prisma.qontoEtat.findUnique({ where: { societeId } });
    if (!etat) return base;
    const reussi = etat.lastSync != null;
    const comptes = reussi
      ? await this.prisma.qontoCompte.findMany({ where: { societeId }, orderBy: { rang: 'asc' } })
      : [];
    return {
      ...base,
      ...(reussi
        ? {
            lastSync: etat.lastSync as string,
            comptes: comptes.map((c) => ({
              ...(c.nom == null ? {} : { nom: c.nom }),
              iban: c.iban ?? '',
              solde: c.solde == null ? null : c.solde.toNumber(),
            })),
            dernier: etat.dernier as unknown as BilanQonto,
          }
        : {}),
      error: etat.error ?? '',
      ...(etat.lastTry == null ? {} : { lastTry: etat.lastTry }),
    };
  }

  // ───────────── synchronisation ─────────────

  /**
   * Synchronise une société.
   *
   * @param full tout relire depuis le 1er janvier de l'année précédente, au lieu des derniers jours
   */
  async synchroniser(societeId: string, full: boolean): Promise<ReponseSynchro> {
    const cle = await this.cles.de(societeId);
    if (!cle) return { ok: false, error: MESSAGES_QONTO.nonConnecte };
    if (cle.auth === null) return { ok: false, error: MESSAGES_QONTO.cleIllisible };
    const jeton = randomBytes(16).toString('hex');
    const temoin = cleEnCours(societeId);
    if ((await this.redis.client.set(temoin, jeton, 'EX', DUREE_TEMOIN_S, 'NX')) !== 'OK') {
      return { ok: false, error: MESSAGES_QONTO.enCours };
    }
    // tant que la synchronisation avance, le témoin reste allumé
    const veille = setInterval(
      () => void this.temoin('expire', temoin, jeton).catch(() => undefined),
      60_000,
    );
    const started = this.horloge.maintenant().toISOString();
    try {
      return await this.passer(
        societeId,
        this.client.avec(cle.auth),
        full,
        started,
        cle.source === 'societe' ? MESSAGES_QONTO.cleSocieteRefusee : MESSAGES_QONTO.cleRefusee,
      );
    } catch (erreur) {
      // un imprévu : il est noté comme une erreur de synchronisation, la suivante réessaiera
      const message = erreur instanceof Error ? erreur.message : String(erreur);
      this.journal.error(`Synchro Qonto en échec : ${message}`);
      await this.noterEchec(societeId, message, started).catch(() => undefined);
      return { ok: false, error: message };
    } finally {
      clearInterval(veille);
      await this.temoin('del', temoin, jeton).catch(() => undefined);
    }
  }

  /** Prolonge ou éteint le témoin, seulement s'il est encore le nôtre. */
  private async temoin(action: 'expire' | 'del', cle: string, jeton: string): Promise<void> {
    const script =
      action === 'del'
        ? "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"
        : "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('expire', KEYS[1], ARGV[2]) else return 0 end";
    await this.redis.client.eval(script, 1, cle, jeton, String(DUREE_TEMOIN_S));
  }

  private async passer(
    societeId: string,
    qonto: AppelsQonto,
    full: boolean,
    started: string,
    cleRefusee: string,
  ): Promise<ReponseSynchro> {
    const maintenant = new Date(started);
    const etat = await this.prisma.qontoEtat.findUnique({
      where: { societeId },
    });
    const since = depuis(etat?.lastSync, full);
    const from = debutHistorique(maintenant);

    // 1. tout ce que Qonto a à dire
    const donnees: DonneesQonto = { comptes: [], operations: [] };
    try {
      donnees.comptes =
        (await qonto.lire<{ bank_accounts?: CompteQonto[] }>('/v2/bank_accounts')).bank_accounts ||
        [];
      for (const compte of comptesActifs(donnees.comptes)) {
        donnees.operations.push(
          await qonto.pages<OperationQonto>(
            cheminOperations(String(compte.id), since, from),
            'transactions',
          ),
        );
      }
    } catch (erreur) {
      donnees.echec = echecDe(erreur);
    }
    if (!donnees.echec) {
      try {
        donnees.factures = await qonto.pages<FactureQonto>(
          cheminFactures(since),
          'supplier_invoices',
        );
      } catch (erreur) {
        donnees.erreurFactures = echecDe(erreur);
      }
    }

    // 2. les pièces jointes qui manquent, puis l'écriture — à refaire si le dossier a changé entre-temps
    const aujourdhui = parisDate(started);
    const telecharges = new Map<string, Telechargement>();
    let resultat: ResultatQonto;
    try {
      resultat = await this.ecrire(societeId, qonto, donnees, telecharges, aujourdhui);
    } catch (erreur) {
      // rien n'a été écrit : les fichiers téléchargés ne servent à rien, le prochain passage les reprendra
      for (const t of telecharges.values()) {
        if (t.ok) await this.fichiers.retirer(societeId, t.fichier.fileId).catch(() => undefined);
      }
      throw erreur;
    }
    // un fichier téléchargé qui ne sert finalement à aucun justificatif n'est pas gardé
    for (const [id, t] of telecharges) {
      if (t.ok && !resultat.utilisees.has(id))
        await this.fichiers.retirer(societeId, t.fichier.fileId);
    }

    // 3. l'état, puis le rapprochement
    if (resultat.echec != null) {
      const message = resultat.echec === MESSAGES_QONTO.cleRefusee ? cleRefusee : resultat.echec;
      await this.noterEchec(societeId, message, started);
      this.journal.error(`Synchro Qonto en échec : ${message}`);
      return { ok: false, error: message };
    }
    const { bilan, comptes } = resultat;
    await this.prisma.$transaction([
      this.prisma.qontoEtat.upsert({
        where: { societeId },
        create: {
          societeId,
          lastSync: started,
          error: '',
          dernier: { ...bilan },
        },
        update: { lastSync: started, lastTry: null, error: '', dernier: { ...bilan } },
      }),
      this.prisma.qontoCompte.deleteMany({ where: { societeId } }),
      this.prisma.qontoCompte.createMany({
        data: comptes.map((c, rang) => ({
          societeId,
          rang,
          nom: c.nom ?? null,
          iban: c.iban,
          solde: c.solde != null && Number.isFinite(c.solde) ? c.solde : null,
        })),
      }),
    ]);
    await this.rapprochement.relierSignales(societeId, resultat.groupes);
    await this.rapprochement.rapprocher(societeId);
    this.journal.log(`Synchro Qonto : ${JSON.stringify(bilan)}`);
    return { ok: true, ...bilan };
  }

  /**
   * Télécharge les pièces jointes qui manquent et écrit dans le dossier ce que
   * Qonto a répondu. Si le dossier a changé pendant les téléchargements, le
   * calcul est refait sur le dossier à jour.
   */
  private async ecrire(
    societeId: string,
    qonto: AppelsQonto,
    donnees: DonneesQonto,
    telecharges: Map<string, Telechargement>,
    aujourdhui: string,
  ): Promise<ResultatQonto> {
    for (let essai = 1; ; essai++) {
      const { version, dossier } = await this.dossiers.lire(societeId);
      // à blanc : quelles pièces jointes faudra-t-il ?
      const besoins: string[] = [];
      passageQonto(dossier, donnees, {
        fichier: (id) => {
          if (!telecharges.has(id) && !besoins.includes(id)) besoins.push(id);
          return telecharges.get(id) ?? { ok: true, fichier: { fileId: '', name: '', mime: '' } };
        },
        idPiece: () => `pq-a-blanc-${besoins.length}-${Math.random()}`,
        aujourdhui,
      });
      for (const id of besoins) telecharges.set(id, await this.telecharger(societeId, qonto, id));
      const resultat = passageQonto(dossier, donnees, {
        fichier: (id) => {
          const t = telecharges.get(id);
          if (!t) throw new Error(`pièce jointe non prévue : ${id}`);
          return t;
        },
        idPiece: () => 'pq' + randomBytes(8).toString('hex'),
        aujourdhui,
      });
      try {
        if (resultat.modifications.length) {
          await this.dossiers.appliquer(societeId, resultat.modifications, {
            siVersion: version,
            origine: ORIGINE_QONTO,
          });
        }
        return resultat;
      } catch (erreur) {
        if (!(erreur instanceof ErreurApi && erreur.code === CODE_DOSSIER_CHANGE) || essai >= 5)
          throw erreur;
      }
    }
  }

  /** Garde le message d'erreur et l'heure de l'essai ; le reste de l'état ne bouge pas. */
  private async noterEchec(societeId: string, message: string, started: string): Promise<void> {
    await this.prisma.qontoEtat.upsert({
      where: { societeId },
      create: { societeId, error: message, lastTry: started },
      update: { error: message, lastTry: started },
    });
  }

  /** Télécharge une pièce jointe et la range parmi les fichiers de la société. */
  private async telecharger(
    societeId: string,
    qonto: AppelsQonto,
    id: string,
  ): Promise<Telechargement> {
    try {
      const { piece, contenu } = await qonto.pieceJointe(id);
      const ext = extensionVerifiee(extensionQonto(piece), contenu);
      const depose = await this.fichiers.deposer(societeId, 'qonto' + ext, contenu, 'qonto');
      return { ok: true, fichier: fichierQonto(piece, depose.id, ext) };
    } catch (erreur) {
      return { ok: false, message: erreur instanceof Error ? erreur.message : String(erreur) };
    }
  }
}
