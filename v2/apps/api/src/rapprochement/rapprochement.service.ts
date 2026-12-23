import {
  type Modification,
  relierPaiementsSignales,
  relierPlusieursPaiements,
} from '@compta/engine';
import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import { DossierService } from '../dossier/dossier.service';
import { PrismaService } from '../prisma/prisma.service';
import { Taches } from '../taches/taches';
import { rapprocher } from './rapprochement';

/** Marque des écritures faites par le rapprochement lui-même. */
export const ORIGINE_RAPPROCHEMENT = 'rapprochement';

/** Délai après la dernière écriture, comme en v1. */
const DELAI_MS = 400;
const UNE_HEURE_MS = 3600e3;

/**
 * Le rapprochement automatique : 400 ms après chaque écriture sur les
 * justificatifs ou la banque, toutes les heures pour toutes les sociétés, et à
 * la demande — comme le faisait le serveur de la v1.
 */
@Injectable()
export class RapprochementService implements OnModuleInit, OnApplicationBootstrap {
  private readonly journal = new Logger(RapprochementService.name);

  constructor(
    private readonly dossiers: DossierService,
    private readonly prisma: PrismaService,
    private readonly taches: Taches,
  ) {}

  onModuleInit(): void {
    this.dossiers.apresEcriture((societeId, collections, origine) => {
      if (!this.taches.automatique || origine === ORIGINE_RAPPROCHEMENT) return;
      if (collections.has('pieces') || collections.has('banque')) void this.prevoir(societeId);
    });
  }

  onApplicationBootstrap(): void {
    if (!this.taches.automatique) return;
    void this.taches
      .programmer('rapprochement', 'toutes', UNE_HEURE_MS)
      .catch((e: unknown) => this.journal.warn(`Rendez-vous du rapprochement : ${String(e)}`));
  }

  /** Prévoit un rapprochement 400 ms après la dernière écriture (les écritures rapprochées n'en font qu'un). */
  async prevoir(societeId: string): Promise<void> {
    try {
      await this.taches.lancer(
        'rapprochement',
        'societe',
        { societeId },
        {
          delay: DELAI_MS,
          deduplication: { id: `societe-${societeId}`, ttl: DELAI_MS, extend: true, replace: true },
        },
      );
    } catch (erreur) {
      // le passage de l'heure suivante rattrapera
      this.journal.warn(
        `Rapprochement non prévu : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    }
  }

  /**
   * Rapproche les factures et les paiements d'une société. Rend le nombre de
   * factures rattachées. Les factures payées en plusieurs fois passent d'abord :
   * sinon une facture qui détaille ses échéances serait rattachée à une seule.
   */
  async rapprocher(societeId: string): Promise<number> {
    const plusieurs = await this.dossiers.transformer(
      societeId,
      (d) => {
        const R = relierPlusieursPaiements(d);
        return { modifications: R.modifications, resultat: R.reliees };
      },
      ORIGINE_RAPPROCHEMENT,
    );
    const n = await this.dossiers.transformer(
      societeId,
      (d) => {
        const R = rapprocher(d);
        return { modifications: R.modifications, resultat: R.rattachees };
      },
      ORIGINE_RAPPROCHEMENT,
    );
    const total = plusieurs + n;
    if (total)
      this.journal.log(
        `Rapprochement : ${total} facture(s) rattachée(s) à la banque (${societeId})`,
      );
    return total;
  }

  /** Relie les factures que la banque dit payées en plusieurs fois. */
  async relierSignales(
    societeId: string,
    groupes: readonly { pieceId: string; lignes: readonly string[] }[],
  ): Promise<void> {
    for (const g of groupes) {
      await this.dossiers.transformer(
        societeId,
        (d) => {
          const p = d.pieces.find((x) => x.id === g.pieceId);
          const R = p ? relierPaiementsSignales(d, p, g.lignes) : null;
          const modifications: Modification[] = R?.ok ? R.modifications : [];
          return { modifications, resultat: null };
        },
        ORIGINE_RAPPROCHEMENT,
      );
    }
  }

  /** Toutes les sociétés, l'une après l'autre. */
  async toutes(): Promise<number> {
    let n = 0;
    for (const { id } of await this.prisma.societe.findMany({
      select: { id: true },
      orderBy: { id: 'asc' },
    })) {
      try {
        n += await this.rapprocher(id);
      } catch (erreur) {
        this.journal.error(
          `Rapprochement de ${id} : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
        );
      }
    }
    return n;
  }
}
