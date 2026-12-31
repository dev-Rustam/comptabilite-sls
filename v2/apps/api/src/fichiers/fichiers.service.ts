import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { type Droits, factureLisiblePdf, lireFactureXml } from '@compta/engine';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Configuration } from '../config/configuration';
import { introuvable, invalide } from '../commun/erreurs';
import { type Compte, droitsSur, peutVoir } from '../commun/requete';
import { disposition, nouveauPdf } from '../commun/telechargement';
import { DossierService } from '../dossier/dossier.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CSP_FICHIER,
  EN_TELECHARGEMENT,
  ID_FICHIER,
  TYPES,
  contenuConforme,
  extension,
} from './signatures';

export const MESSAGES_FICHIERS = {
  type: 'Seuls les PDF, les images et les factures électroniques XML sont acceptés.',
  contenu: 'Le contenu du fichier ne correspond pas à son extension.',
  introuvable: 'Fichier introuvable',
} as const;

/** Ce que le dépôt rend (mêmes noms qu'en v1). */
export interface FichierDepose {
  id: string;
  url: string;
  sizeBytes: number;
}

/** Un fichier prêt à être servi, avec ses en-têtes. */
export interface FichierServi {
  flux: Readable;
  taille: number;
  entetes: Record<string, string>;
}

/**
 * Fichiers déposés (justificatifs, documents). Le contenu est sur disque, dans
 * un dossier à part qui n'est servi par aucun serveur web ; la base dit à
 * quelle société chaque fichier appartient.
 */
@Injectable()
export class FichiersService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configuration: Configuration,
    private readonly dossiers: DossierService,
  ) {}

  async onModuleInit(): Promise<void> {
    await mkdir(this.configuration.dossierFichiers, { recursive: true, mode: 0o700 });
  }

  private chemin(id: string): string {
    return join(this.configuration.dossierFichiers, id);
  }

  /** Refuse tout de suite un nom dont l'extension n'est pas acceptée ; rend l'extension. */
  extensionAcceptee(nom: string): string {
    const ext = extension(nom);
    if (!TYPES[ext]) throw invalide(MESSAGES_FICHIERS.type, 'unsupported_type');
    return ext;
  }

  /** Enregistre un fichier pour une société, après contrôle de son contenu. */
  async deposer(
    societeId: string,
    nom: string,
    contenu: Buffer,
    deposePar: string,
  ): Promise<FichierDepose> {
    const ext = this.extensionAcceptee(nom);
    if (!contenuConforme(ext, contenu))
      throw invalide(MESSAGES_FICHIERS.contenu, 'unsupported_type');
    const id = randomBytes(16).toString('hex') + ext;
    await writeFile(this.chemin(id), contenu, { mode: 0o600, flag: 'wx' });
    try {
      await this.prisma.fichier.create({
        data: {
          id,
          societeId,
          mime: TYPES[ext] as string,
          taille: contenu.length,
          empreinte: createHash('sha256').update(contenu).digest('hex'),
          deposePar,
        },
      });
    } catch (erreur) {
      await unlink(this.chemin(id)).catch(() => undefined);
      throw erreur;
    }
    return { id, url: '/fichiers/' + id, sizeBytes: contenu.length };
  }

  /**
   * La société d'un fichier, si ce compte a le droit de le voir.
   *
   * Fichier inconnu ou fichier d'une autre société : même réponse « introuvable »,
   * pour ne pas révéler qu'il existe. De même pour un fichier que les écrans ouverts à
   * ce compte ne montrent pas, sauf s'il vient de l'envoyer lui-même.
   */
  async societeDe(id: string, compte: Compte): Promise<string> {
    const f = ID_FICHIER.test(id) ? await this.prisma.fichier.findUnique({ where: { id } }) : null;
    if (!f || !peutVoir(compte, f.societeId)) throw introuvable(MESSAGES_FICHIERS.introuvable);
    await this.exigerVisible(f, compte, droitsSur(compte, f.societeId));
    return f.societeId;
  }

  private async exigerVisible(
    f: { id: string; societeId: string; deposePar: string | null },
    compte: Compte,
    droits: Droits | null,
  ): Promise<void> {
    if (f.deposePar === compte.identifiant) return;
    const ouverts = await this.dossiers.fichiersOuverts(f.societeId, droits, compte.situation);
    if (ouverts && !ouverts.has(f.id)) throw introuvable(MESSAGES_FICHIERS.introuvable);
  }

  /**
   * Pour un compte limité, refuse de faire lire ou de ranger un fichier qu'il ne peut pas ouvrir. Que
   * le fichier soit bien celui de la société est vérifié plus loin, pour tout le monde.
   */
  async exiger(societeId: string, id: string, compte: Compte): Promise<void> {
    if (!droitsSur(compte, societeId) && compte.situation !== 'seule') return;
    if ((await this.societeDe(id, compte)) !== societeId)
      throw introuvable(MESSAGES_FICHIERS.introuvable);
  }

  /** Ouvre un fichier pour l'envoyer, avec les en-têtes de la v1. */
  async servir(id: string, compte: Compte): Promise<FichierServi> {
    await this.societeDe(id, compte);
    const infos = await stat(this.chemin(id)).catch(() => null);
    if (!infos?.isFile()) throw introuvable(MESSAGES_FICHIERS.introuvable);
    const ext = extension(id);
    const entetes: Record<string, string> = {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Content-Length': String(infos.size),
      'Content-Disposition': EN_TELECHARGEMENT.has(ext) ? 'attachment' : 'inline',
      'Cache-Control': 'private, max-age=86400',
    };
    // images et XML : bac à sable, rien ne s'exécute. Les PDF en sont dispensés,
    // comme en v1 (la visionneuse du navigateur ne marche pas dans un bac à sable).
    if (ext !== '.pdf') entetes['Content-Security-Policy'] = CSP_FICHIER;
    return { flux: createReadStream(this.chemin(id)), taille: infos.size, entetes };
  }

  /**
   * Un fichier sous une forme qu'on peut lire : une facture électronique (XML)
   * devient un PDF, dessiné à la demande. Tout autre fichier est servi tel quel,
   * comme un XML qui n'est pas une facture.
   */
  async servirLisible(id: string, compte: Compte): Promise<FichierServi> {
    await this.societeDe(id, compte);
    if (extension(id) !== '.xml') return this.servir(id, compte);
    const octets = await readFile(this.chemin(id)).catch(() => null);
    if (!octets) throw introuvable(MESSAGES_FICHIERS.introuvable);
    const facture = lireFactureXml(new TextDecoder('utf-8').decode(octets));
    const R = facture && factureLisiblePdf(nouveauPdf, facture);
    if (!R?.ok) return this.servir(id, compte);
    const pdf = Buffer.from(R.pdf.output('arraybuffer'));
    return {
      flux: Readable.from([pdf]),
      taille: pdf.length,
      entetes: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdf.length),
        'Content-Disposition': disposition(R.nom, 'inline'),
        'Cache-Control': 'private, max-age=3600',
      },
    };
  }

  /**
   * Le contenu d'un fichier d'une société donnée (pour la lecture automatique).
   * Refuse un fichier qui appartient à une autre société.
   */
  async contenu(societeId: string, id: string): Promise<Buffer> {
    const f = ID_FICHIER.test(id) ? await this.prisma.fichier.findUnique({ where: { id } }) : null;
    if (!f || f.societeId !== societeId) throw introuvable(MESSAGES_FICHIERS.introuvable);
    return readFile(this.chemin(id));
  }

  /** Retire un fichier d'une société (un téléchargement resté sans emploi). Sans effet s'il n'est pas à elle. */
  async retirer(societeId: string, id: string): Promise<void> {
    if (!ID_FICHIER.test(id)) return;
    const { count } = await this.prisma.fichier.deleteMany({ where: { id, societeId } });
    if (count) await unlink(this.chemin(id)).catch(() => undefined);
  }

  /** Le chemin sur disque d'un fichier d'une société (pour les outils de lecture). */
  async cheminDe(societeId: string, id: string): Promise<string> {
    const f = ID_FICHIER.test(id) ? await this.prisma.fichier.findUnique({ where: { id } }) : null;
    if (!f || f.societeId !== societeId) throw introuvable(MESSAGES_FICHIERS.introuvable);
    return this.chemin(id);
  }
}
