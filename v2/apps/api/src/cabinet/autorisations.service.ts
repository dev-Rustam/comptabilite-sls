import {
  type Droits,
  MAXIMUM_CABINET,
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
import { nomDuCompte } from './rattachement';

const schemaPour = (maximum: Droits) =>
  z
    .object(
      Object.fromEntries(
        RUBRIQUES.map((r) => [
          r,
          maximum[r] === 'faire' ? z.enum(['rien', 'voir', 'faire']) : z.enum(['rien', 'voir']),
        ]),
      ),
    )
    .strict();
/** Toutes les rubriques, chacune dans la limite de ce qu'un client peut avoir. */
export const schemaDroits = schemaPour(MAXIMUM_CLIENT);
/** Les mêmes pour un collaborateur du cabinet, qui peut aussi préparer la paie. */
export const schemaDroitsCabinet = schemaPour(MAXIMUM_CABINET);

export const MESSAGES_AUTORISATIONS = {
  acces: 'Ce compte n’est pas un client de cette société.',
  seule: 'Cette société n’a pas de comptable : son compte ouvre tous les onglets.',
  sousCompte: (par: string) =>
    `C’est ${par} qui choisit ce que ce sous-compte ouvre, dans la limite de ses propres autorisations.`,
} as const;

export const nomDroits = (droits: Droits | null): string => {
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
        donnePar: { select: { utilisateur: { select: { nom: true, identifiant: true } } } },
        societe: { select: { rattachement: { select: { societeId: true } } } },
      },
    });
    if (!acces) throw introuvable(MESSAGES_AUTORISATIONS.acces);
    if (acces.donnePar) {
      throw invalide(
        MESSAGES_AUTORISATIONS.sousCompte(nomDuCompte(acces.donnePar.utilisateur)),
        'souscompte',
      );
    }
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

  /**
   * Suspend l'accès d'un compte à une société, ou le rend. Rien n'est effacé, et les sous-comptes
   * qu'il a ouverts suivent le sien.
   *
   * @param parmi les accès que cette personne peut bloquer
   */
  async bloquer(
    societeId: string,
    utilisateurId: string,
    bloque: boolean,
    parmi: Prisma.AccesSocieteWhereInput,
    par: Compte,
    origine: ContexteRequete,
  ): Promise<void> {
    const acces = await this.prisma.accesSociete.findFirst({
      where: { AND: [{ societeId, utilisateurId, utilisateur: { role: 'CLIENT' } }, parmi] },
      select: { bloqueLe: true, utilisateur: { select: { identifiant: true } } },
    });
    if (!acces) throw introuvable(MESSAGES_AUTORISATIONS.acces);
    if (!!acces.bloqueLe === bloque) return;
    await this.prisma.accesSociete.updateMany({
      where: { societeId, utilisateurId },
      data: { bloqueLe: bloque ? new Date() : null },
    });
    await this.journal.noter(
      {
        type: 'compte',
        motif: bloque ? 'accès à la société bloqué' : 'accès à la société débloqué',
        identifiant: acces.utilisateur.identifiant,
        utilisateurId,
        societeId,
        details: { par: par.identifiant },
      },
      origine,
    );
  }
}
