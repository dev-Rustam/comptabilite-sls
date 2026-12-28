import { randomBytes } from 'node:crypto';
import type { Droits } from '@compta/engine';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { nomDuCompte } from '../cabinet/rattachement';
import { invalide } from '../commun/erreurs';
import { type Compte, droitsSur, estSuper, peutVoir } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';

/** Identifiant de la société principale (celle de `db.json` en v1). */
export const SOCIETE_PRINCIPALE = 'main';
/** Nombre maximal de sociétés, comme en v1. */
export const SOCIETES_MAX = 50;

/** Une société dans le sélecteur. */
export interface ResumeSociete {
  id: string;
  nom: string;
  siret: string;
  /** Le nom de son comptable, si elle en a un. */
  comptable?: string;
  /** Ce que ce compte peut y ouvrir, s'il est limité. */
  droits?: Droits;
  /** Qui lui a donné cet accès : le client pour un sous-compte, le comptable pour un collaborateur. */
  donnePar?: string;
}

type Client = PrismaService | Prisma.TransactionClient;

@Injectable()
export class SocietesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Crée une société vide et rend son identifiant (12 caractères
   * hexadécimaux, comme en v1).
   *
   * @param fiche à l'inscription, la fiche reçoit tout de suite le nom et le SIRET
   */
  async creer(
    nom: unknown,
    fiche?: { nom: string; siret: string },
    client: Client = this.prisma,
  ): Promise<string> {
    const id = randomBytes(6).toString('hex');
    await client.societe.create({
      data: {
        id,
        nomProvisoire: (typeof nom === 'string' ? nom : '').slice(0, 120),
        ...(fiche ? { nom: fiche.nom, siret: fiche.siret } : {}),
      },
    });
    return id;
  }

  /**
   * Ajout par un administrateur : 50 sociétés au plus (l'inscription publique n'a
   * pas cette limite, comme en v1). Un administrateur test ne voit que ses
   * sociétés : celle qu'il crée lui est donnée.
   */
  async ajouter(nom: unknown, par: Compte): Promise<string> {
    if ((await this.prisma.societe.count()) >= SOCIETES_MAX) {
      throw invalide(`${SOCIETES_MAX} sociétés au maximum`, 'limit');
    }
    if (estSuper(par)) return this.creer(nom);
    return this.prisma.$transaction(async (tx) => {
      const societeId = await this.creer(nom, undefined, tx);
      await tx.accesSociete.create({ data: { utilisateurId: par.id, societeId } });
      return societeId;
    });
  }

  /** Crée la société principale si elle n'existe pas encore (premier démarrage). */
  async assurerPrincipale(): Promise<void> {
    await this.prisma.societe.upsert({
      where: { id: SOCIETE_PRINCIPALE },
      update: {},
      create: { id: SOCIETE_PRINCIPALE },
    });
  }

  /** Toutes les sociétés : la principale d'abord, puis dans l'ordre de création. */
  async toutes(): Promise<ResumeSociete[]> {
    const liste = await this.prisma.societe.findMany({
      select: {
        id: true,
        nom: true,
        nomProvisoire: true,
        siret: true,
        rattachement: {
          select: {
            acces: { select: { utilisateur: { select: { nom: true, identifiant: true } } } },
          },
        },
      },
      orderBy: [{ creeLe: 'asc' }, { id: 'asc' }],
    });
    return liste
      .sort((a, b) => Number(b.id === SOCIETE_PRINCIPALE) - Number(a.id === SOCIETE_PRINCIPALE))
      .map((s) => ({
        id: s.id,
        nom: s.nom || s.nomProvisoire || 'Société sans nom',
        siret: s.siret ?? '',
        ...(s.rattachement ? { comptable: nomDuCompte(s.rattachement.acces.utilisateur) } : {}),
      }));
  }

  /** Les sociétés que ce compte peut ouvrir. */
  async visibles(compte: Compte): Promise<ResumeSociete[]> {
    return (await this.toutes())
      .filter((s) => peutVoir(compte, s.id))
      .map((s) => {
        const droits = droitsSur(compte, s.id);
        const donnePar = compte.donnePar[s.id];
        return { ...s, ...(droits ? { droits } : {}), ...(donnePar ? { donnePar } : {}) };
      });
  }
}
