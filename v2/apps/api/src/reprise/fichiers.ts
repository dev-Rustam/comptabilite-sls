import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, realpath, rename, stat, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { TYPES, extension } from '../fichiers/signatures';
import type { FichierV1 } from './lecture-v1';

/**
 * Copie des fichiers déposés (justificatifs, documents) de la v1 vers le
 * dossier de la v2. La copie ne touche jamais aux fichiers de la v1, et peut
 * être refaite : un fichier déjà en place et identique n'est pas recopié.
 */

/** Un fichier repris, prêt à être noté dans la base. */
export interface FichierRepris {
  id: string;
  societeId: string;
  /** Type servi, d'après l'extension (comme en v1). */
  mime: string;
  taille: number;
  /** SHA-256 du contenu. */
  empreinte: string;
}

export interface BilanCopie {
  fichiers: FichierRepris[];
  copies: number;
  dejaEnPlace: number;
  octets: number;
}

/** SHA-256 d'un fichier, lu par morceaux. */
export async function empreinteFichier(chemin: string): Promise<string> {
  const hachage = createHash('sha256');
  await pipeline(createReadStream(chemin), hachage);
  return hachage.digest('hex');
}

const taille = async (chemin: string): Promise<number | null> => {
  const infos = await stat(chemin).catch(() => null);
  return infos?.isFile() ? infos.size : null;
};

/** Copie un fichier sous un nom provisoire, puis le met à sa place d'un coup. */
async function copier(source: string, cible: string): Promise<void> {
  const provisoire = `${cible}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await pipeline(createReadStream(source), createWriteStream(provisoire, { mode: 0o600 }));
    await rename(provisoire, cible);
  } catch (erreur) {
    await unlink(provisoire).catch(() => undefined);
    throw erreur;
  }
}

/**
 * Copie les fichiers de la v1 dans le dossier des fichiers de la v2.
 *
 * @param connus empreinte déjà notée dans la base pour chaque fichier (reprise précédente)
 * @param essai ne copie rien : calcule seulement ce qui serait fait
 */
export async function copierFichiers(
  fichiers: readonly FichierV1[],
  destination: string,
  connus: ReadonlyMap<string, string | null>,
  essai: boolean,
): Promise<BilanCopie> {
  const bilan: BilanCopie = { fichiers: [], copies: 0, dejaEnPlace: 0, octets: 0 };
  if (!fichiers.length) return bilan;
  if (!essai) await mkdir(destination, { recursive: true, mode: 0o700 });
  // la v2 peut être branchée sur le dossier même de la v1 : il n'y a alors rien à copier
  const surPlace =
    (await realpath(destination).catch(() => destination)) ===
    (await realpath(dirname((fichiers[0] as FichierV1).chemin)));
  for (const f of fichiers) {
    const empreinte = await empreinteFichier(f.chemin);
    const cible = join(destination, f.id);
    let enPlace = surPlace;
    if (!enPlace && (await taille(cible)) === f.taille) {
      // même taille : identique si la base le dit déjà, sinon on compare les contenus
      enPlace = connus.get(f.id) === empreinte || (await empreinteFichier(cible)) === empreinte;
    }
    if (enPlace) bilan.dejaEnPlace++;
    else {
      if (!essai) await copier(f.chemin, cible);
      bilan.copies++;
    }
    bilan.octets += f.taille;
    bilan.fichiers.push({
      id: f.id,
      societeId: f.societeId,
      mime: TYPES[extension(f.id)] ?? 'application/octet-stream',
      taille: f.taille,
      empreinte,
    });
  }
  return bilan;
}
