import {
  type Droits,
  MAXIMUM_CLIENT,
  PROFILS_CLIENT,
  RUBRIQUES,
  lireDroits,
  profilDe,
} from '@compta/engine';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { introuvable, invalide } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';

/** Toutes les rubriques, chacune dans la limite de ce qu'un client peut avoir. */
export const schemaDroits = z
  .object(
    Object.fromEntries(
      RUBRIQUES.map((r) => [
        r,
        MAXIMUM_CLIENT[r] === 'faire'
          ? z.enum(['rien', 'voir', 'faire'])
          : z.enum(['rien', 'voir']),
      ]),
    ),
  )
  .strict();

export const MESSAGES_AUTORISATIONS = {
  acces: 'Ce compte n’est pas un client de cette société.',
  seule: 'Cette société n’a pas de comptable : son compte ouvre tous les onglets.',
} as const;

const nomDroits = (droits: Droits | null): string => {
  if (!droits) return 'tous les onglets';
  const p = profilDe(droits);
  return p ? PROFILS_CLIENT[p].nom : 'choix à la carte';
};

/** Les autorisations lues dans la base ; `null` : le compte ouvre tout. */
export const droitsEnBase = (brut: Prisma.JsonValue): Droits | null =>
  brut === null ? null : lireDroits(brut);

/** Ce qu'un client peut ouvrir : choisi par son comptable, ou par un super administrateur. */
@Injectable()
export class AutorisationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: Journal,
  ) {}

  /**
   * Change les autorisations d'un client sur une société. Elles valent dès sa demande suivante :
   * il n'a pas besoin de se reconnecter.
   *
   * @param droits `null` : tous les onglets
   */
  async changer(
    societeId: string,
    utilisateurId: string,
    droits: Droits | null,
    par: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const acces = await this.prisma.accesSociete.findFirst({
      where: { societeId, utilisateurId, utilisateur: { role: 'CLIENT' } },
      select: {
        droits: true,
        utilisateur: { select: { identifiant: true } },
        societe: { select: { rattachement: { select: { societeId: true } } } },
      },
    });
    if (!acces) throw introuvable(MESSAGES_AUTORISATIONS.acces);
    if (droits && !acces.societe.rattachement) throw invalide(MESSAGES_AUTORISATIONS.seule);
    await this.prisma.accesSociete.updateMany({
      where: { societeId, utilisateurId },
      data: { droits: droits ?? Prisma.DbNull },
    });
    const avant = droitsEnBase(acces.droits);
    await this.journal.noter(
      {
        type: 'compte',
        motif: `autorisations : ${nomDroits(avant)} → ${nomDroits(droits)}`,
        identifiant: acces.utilisateur.identifiant,
        utilisateurId,
        societeId,
        details: { par: par.identifiant, avant, apres: droits },
      },
      origine,
    );
  }
}
