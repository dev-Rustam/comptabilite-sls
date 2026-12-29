import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JOINTS_SUPPORT } from '@compta/engine';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ErreurApi, introuvable, invalide } from '../commun/erreurs';
import { type Compte, estAide, estSuper } from '../commun/requete';
import { disposition } from '../commun/telechargement';
import { Configuration } from '../config/configuration';
import { type FichierServi, MESSAGES_FICHIERS } from '../fichiers/fichiers.service';
import { CSP_FICHIER, ID_FICHIER, TYPES, contenuConforme, extension } from '../fichiers/signatures';
import { PrismaService } from '../prisma/prisma.service';
import { LIMITES, Limites } from '../securite/limites.service';
import { MESSAGES_SUPPORT } from './messages';

const UN_JOUR_MS = 24 * 3600e3;
const ACCEPTES: ReadonlySet<string> = new Set(JOINTS_SUPPORT);

/** Répondre au support : les super administrateurs, et ceux de leur équipe à qui c'est confié. */
export const estDuSupport = (c: Compte): boolean => estSuper(c) || estAide(c, 'support');

/** Une capture ou un PDF, tel que l'écran l'affiche. */
export interface JointVu {
  id: string;
  nom: string;
  taille: number;
}

/**
 * Les captures jointes aux messages du support. Elles ne sont d'aucune société : elles sont rangées
 * à part des justificatifs, et seuls l'auteur de la question et le support peuvent les ouvrir.
 */
@Injectable()
export class JointsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configuration: Configuration,
    private readonly limites: Limites,
  ) {}

  async onModuleInit(): Promise<void> {
    await mkdir(this.configuration.dossierSupport, { recursive: true, mode: 0o700 });
  }

  private chemin(id: string): string {
    return join(this.configuration.dossierSupport, id);
  }

  /** Ce qui se vérifie avant de lire l'envoi : qui, combien, et l'extension du nom annoncé. */
  async accepter(compte: Compte, nom: string): Promise<void> {
    if (compte.role === 'AIDE' && !estDuSupport(compte))
      throw new ErreurApi(403, 'forbidden', MESSAGES_SUPPORT.repondsLaBas);
    if (!ACCEPTES.has(extension(nom))) throw invalide(MESSAGES_SUPPORT.type, 'unsupported_type');
    if (estDuSupport(compte)) return;
    const cle = 'support:joints:' + compte.id;
    if (await this.limites.atteinte(cle, LIMITES.jointsSupport, LIMITES.fenetreSupport))
      throw new ErreurApi(429, 'rate', MESSAGES_SUPPORT.trop);
    await this.limites.noter(cle, LIMITES.fenetreSupport);
  }

  async deposer(compte: Compte, nom: string, contenu: Buffer): Promise<JointVu> {
    const ext = extension(nom);
    if (!ACCEPTES.has(ext)) throw invalide(MESSAGES_SUPPORT.type, 'unsupported_type');
    if (!contenuConforme(ext, contenu))
      throw invalide(MESSAGES_FICHIERS.contenu, 'unsupported_type');
    const id = randomBytes(16).toString('hex') + ext;
    await writeFile(this.chemin(id), contenu, { mode: 0o600, flag: 'wx' });
    try {
      const f = await this.prisma.fichierSupport.create({
        data: { id, deposeParId: compte.id, nom: nom.slice(-200), taille: contenu.length },
      });
      return { id: f.id, nom: f.nom, taille: f.taille };
    } catch (erreur) {
      await unlink(this.chemin(id)).catch(() => undefined);
      throw erreur;
    }
  }

  /** Attache à un message une capture que ce compte vient d'envoyer, et qui n'a pas encore servi. */
  async attacher(
    tx: Prisma.TransactionClient,
    id: string,
    messageId: string,
    compte: Compte,
  ): Promise<void> {
    const { count } = await tx.fichierSupport.updateMany({
      where: { id, messageId: null, deposeParId: compte.id },
      data: { messageId },
    });
    if (!count) throw invalide(MESSAGES_SUPPORT.joint, 'joint');
  }

  /** Sert une capture à l'auteur de la question ou au support. Pour tout autre compte : introuvable. */
  async servir(id: string, compte: Compte): Promise<FichierServi> {
    const f = ID_FICHIER.test(id)
      ? await this.prisma.fichierSupport.findUnique({
          where: { id },
          include: { message: { select: { conversation: { select: { auteurId: true } } } } },
        })
      : null;
    const permis =
      !!f &&
      (f.message
        ? estDuSupport(compte) || f.message.conversation.auteurId === compte.id
        : f.deposeParId === compte.id);
    const infos = permis ? await stat(this.chemin(id)).catch(() => null) : null;
    if (!f || !infos?.isFile()) throw introuvable(MESSAGES_FICHIERS.introuvable);
    const ext = extension(id);
    return {
      flux: createReadStream(this.chemin(id)),
      taille: infos.size,
      entetes: {
        'Content-Type': TYPES[ext] ?? 'application/octet-stream',
        'Content-Length': String(infos.size),
        'Content-Disposition': disposition(f.nom, 'inline'),
        'Cache-Control': 'private, max-age=86400',
        // comme pour les justificatifs : la visionneuse de PDF ne marche pas dans un bac à sable
        ...(ext === '.pdf' ? {} : { 'Content-Security-Policy': CSP_FICHIER }),
      },
    };
  }

  /**
   * Efface les captures envoyées depuis plus d'un jour sans jamais servir, et les fichiers restés sur
   * le disque après la suppression d'un compte.
   */
  async purger(maintenant: Date): Promise<number> {
    const avant = new Date(maintenant.getTime() - UN_JOUR_MS);
    await this.prisma.fichierSupport.deleteMany({
      where: { messageId: null, creeLe: { lt: avant } },
    });
    const surDisque = (await readdir(this.configuration.dossierSupport)).filter((n) =>
      ID_FICHIER.test(n),
    );
    const connus = new Set(
      (await this.prisma.fichierSupport.findMany({ select: { id: true } })).map((f) => f.id),
    );
    let effaces = 0;
    for (const id of surDisque) {
      if (connus.has(id)) continue;
      const infos = await stat(this.chemin(id)).catch(() => null);
      // un envoi en cours est sur le disque un instant avant d'être dans la base
      if (!infos || infos.mtime >= avant) continue;
      await unlink(this.chemin(id)).catch(() => undefined);
      effaces++;
    }
    return effaces;
  }
}
