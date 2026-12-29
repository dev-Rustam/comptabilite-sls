import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Familles d'événements du journal. */
export type TypeEvenement =
  | 'connexion'
  | 'inscription'
  | 'double_auth'
  | 'sessions'
  /** Écran d'un autre compte regardé (« Voir comme »). */
  | 'voir_comme'
  | 'mot_de_passe'
  | 'compte'
  | 'societe'
  /** Lien d'invitation créé, arrêté ou utilisé. */
  | 'invitation'
  | 'fichier'
  /** Bulletin de paie téléchargé. */
  | 'bulletin'
  /** Clé Qonto d'une société ajoutée ou retirée. */
  | 'qonto'
  /** Réglages du support changés. */
  | 'support'
  /** Reprise des données de la v1 (`scripts/import-v1.ts`). */
  | 'reprise';

export interface Evenement {
  type: TypeEvenement;
  /** Vrai par défaut. */
  succes?: boolean;
  /** Ce qui s'est passé, en clair (« mot de passe », « bloqué », « compte créé »…). */
  motif?: string;
  /** Identifiant de connexion concerné. */
  identifiant?: string;
  utilisateurId?: string;
  societeId?: string;
  details?: Prisma.InputJsonObject;
}

/** Une ligne du journal telle que l'écran la lit (mêmes noms qu'en v1, plus le type). */
export interface LigneJournal {
  t: string;
  type: string;
  ip: string;
  login: string;
  ok: boolean;
  motif?: string;
  ua: string;
}

/**
 * Durée de garde du journal : 12 mois. La CNIL recommande de conserver les
 * journaux entre six mois et un an (délibération n° 2021-122 du 14 octobre 2021
 * portant adoption d'une recommandation relative à la journalisation).
 */
export const GARDE_JOURNAL_MOIS = 12;

/** Les comptes que l'équipe du super administrateur ne voit pas : ni le sien, ni ceux de l'équipe. */
export const ROLES_DU_SUPER = [
  'SUPERADMIN',
  'ADMIN_TEST',
  'AIDE',
] as const satisfies readonly Role[];

/** Journal des connexions et des actions sensibles, lu par les super administrateurs. */
@Injectable()
export class Journal {
  private readonly console = new Logger(Journal.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Écrit une ligne. Une panne du journal ne doit jamais empêcher de se connecter. */
  async noter(e: Evenement, origine: { ip: string; agent: string }): Promise<void> {
    try {
      await this.prisma.journalSecurite.create({
        data: {
          type: e.type,
          succes: e.succes ?? true,
          motif: e.motif ?? null,
          identifiant: e.identifiant ?? null,
          utilisateurId: e.utilisateurId ?? null,
          societeId: e.societeId ?? null,
          ip: origine.ip,
          agent: origine.agent,
          ...(e.details ? { details: e.details } : {}),
        },
      });
    } catch (erreur) {
      this.console.error(
        `Journal de sécurité : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    }
  }

  /**
   * Les derniers événements, du plus récent au plus ancien (300 comme en v1).
   *
   * @param identifiant seulement ceux de ce compte
   * @param pourAide sans ceux du super administrateur ni de son équipe
   */
  async derniers({
    nombre = 300,
    identifiant,
    pourAide = false,
  }: { nombre?: number; identifiant?: string; pourAide?: boolean } = {}): Promise<LigneJournal[]> {
    const caches = pourAide
      ? await this.prisma.utilisateur.findMany({
          where: { role: { in: [...ROLES_DU_SUPER] } },
          select: { identifiant: true },
        })
      : [];
    const lignes = await this.prisma.journalSecurite.findMany({
      where: {
        ...(identifiant ? { identifiant } : {}),
        // (une ligne sans identifiant se lit aussi)
        ...(caches.length
          ? {
              OR: [
                { identifiant: null },
                { identifiant: { notIn: caches.map((c) => c.identifiant) } },
              ],
            }
          : {}),
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: nombre,
    });
    return lignes.map((l) => ({
      t: l.date.toISOString(),
      type: l.type,
      ip: l.ip ?? '',
      login: l.identifiant ?? '',
      ok: l.succes,
      ...(l.motif ? { motif: l.motif } : {}),
      ua: l.agent ?? '',
    }));
  }

  /** Efface les lignes plus vieilles que la durée de garde ; rend le nombre de lignes effacées. */
  async purger(maintenant = new Date()): Promise<number> {
    const limite = new Date(maintenant);
    limite.setMonth(limite.getMonth() - GARDE_JOURNAL_MOIS);
    return (await this.prisma.journalSecurite.deleteMany({ where: { date: { lt: limite } } }))
      .count;
  }
}
