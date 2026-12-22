import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Configuration } from '../config/configuration';
import { DossierService } from '../dossier/dossier.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { Secrets } from '../securite/secrets';
import { ErreurReprise } from './lecture-v1';
import { codeDeSortie, texteRapport } from './rapport';
import { Reprise } from './reprise';

/**
 * La commande de reprise des données de la v1 (`scripts/import-v1.ts`).
 *
 * Elle se lance là où tourne l'API de la v2, avec les mêmes variables
 * d'environnement qu'elle (DATABASE_URL, REDIS_URL, AUTH_SECRET) : les
 * données sont rangées par les fonctions mêmes de l'API.
 */

export const AIDE = `Reprise des données de la v1 dans la v2.

Utilisation :
  node dist/scripts/import-v1.js --source <dossier> [--essai] [--remplacer] [--rapport <fichier>]

  --source <dossier>   Le dossier des données de la v1 (celui qui contient db.json,
                       utilisateurs.json, societes/, justificatifs/…). Il est seulement lu.
  --essai              Essai à blanc : dit ce qui serait fait, sans rien écrire.
  --remplacer          Remplace par les données de la v1 les sociétés et les comptes
                       qui ont été modifiés dans la v2. Sans cette option, la reprise
                       s'arrête sans rien écrire dès qu'elle en trouve un.
  --rapport <fichier>  Garde aussi le rapport dans ce fichier.
  --aide               Affiche cette aide.

La commande peut être relancée autant de fois que tu veux : elle ne crée jamais de
doublon. Elle écrit tout d'un seul coup, relit ce qu'elle a écrit et le compare à la
v1 : à la moindre différence, rien n'est gardé.

Résultat (code de sortie) : 0 tout va bien ; 1 erreur ; 2 reprise refusée (la v2 a été
modifiée, voir --remplacer) ; 3 différences trouvées, ou des éléments n'ont pas pu être repris.
`;

interface Options {
  source: string;
  essai: boolean;
  remplacer: boolean;
  rapport: string | null;
}

/** Lit les options de la ligne de commande ; `null` si l'aide est demandée. */
export function lireOptions(args: readonly string[]): Options | null {
  const o: Options = { source: '', essai: false, remplacer: false, rapport: null };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    const [nom = '', ...suite] = arg.split('=');
    const valeur = (): string => {
      const v = suite.length ? suite.join('=') : args[++i];
      if (v === undefined || v === '')
        throw new ErreurReprise(`Il manque une valeur après ${nom}.`);
      return v;
    };
    switch (nom) {
      case '--aide':
      case '--help':
      case '-h':
        return null;
      case '--source':
        o.source = valeur();
        break;
      case '--rapport':
        o.rapport = valeur();
        break;
      case '--essai':
        o.essai = true;
        break;
      case '--remplacer':
        o.remplacer = true;
        break;
      default:
        throw new ErreurReprise(`Option inconnue : ${arg}. Lance la commande avec --aide.`);
    }
  }
  if (!o.source) {
    throw new ErreurReprise(
      'Indique le dossier des données de la v1 : --source <dossier>. Lance la commande avec --aide.',
    );
  }
  return o;
}

export interface Sorties {
  /** Le rapport. */
  ecrire: (texte: string) => void;
  /** Les erreurs. */
  erreur: (texte: string) => void;
}

const SORTIES: Sorties = {
  ecrire: (texte) => void process.stdout.write(texte),
  erreur: (texte) => void process.stderr.write(texte),
};

/**
 * Lance la commande.
 *
 * @param args les options, sans `node` ni le nom du script
 * @returns le code de sortie
 */
export async function executer(args: readonly string[], sorties = SORTIES): Promise<number> {
  let options: Options | null;
  try {
    options = lireOptions(args);
  } catch (erreur) {
    sorties.erreur(`${erreur instanceof Error ? erreur.message : String(erreur)}\n`);
    return 1;
  }
  if (!options) {
    sorties.ecrire(AIDE);
    return 0;
  }

  let configuration: Configuration;
  try {
    configuration = new Configuration();
  } catch (erreur) {
    sorties.erreur(
      `${erreur instanceof Error ? erreur.message : String(erreur)}\n` +
        "La commande a besoin des mêmes variables que l'API (DATABASE_URL, REDIS_URL, AUTH_SECRET) : lance-la là où tourne l'API de la v2.\n",
    );
    return 1;
  }
  const prisma = new PrismaService(configuration);
  const redis = new RedisService(configuration);
  try {
    const reprise = new Reprise({
      prisma,
      redis,
      dossiers: new DossierService(prisma, redis),
      secrets: new Secrets(configuration),
      dossierFichiers: configuration.dossierFichiers,
    });
    const rapport = await reprise.lancer({
      source: resolve(options.source),
      essai: options.essai,
      remplacer: options.remplacer,
    });
    const texte = texteRapport(rapport);
    sorties.ecrire(texte);
    if (options.rapport) {
      try {
        // le rapport nomme les sociétés et les comptes : lisible par son propriétaire seulement
        writeFileSync(options.rapport, texte, { mode: 0o600 });
        sorties.ecrire(`Rapport gardé dans ${resolve(options.rapport)}\n`);
      } catch (erreur) {
        sorties.erreur(
          `Le rapport n'a pas pu être gardé dans ${options.rapport} : ${erreur instanceof Error ? erreur.message : String(erreur)}\n`,
        );
      }
    }
    return codeDeSortie(rapport);
  } catch (erreur) {
    if (erreur instanceof ErreurReprise) {
      sorties.erreur(`Reprise impossible : ${erreur.message}\n`);
    } else {
      // tout est écrit d'un seul coup : une erreur en cours de route laisse la base comme elle était
      sorties.erreur(
        `La reprise s'est arrêtée sur une erreur : la base est restée comme elle était.\n${erreur instanceof Error ? (erreur.stack ?? erreur.message) : String(erreur)}\n`,
      );
    }
    return 1;
  } finally {
    await prisma.$disconnect().catch(() => undefined);
    redis.client.disconnect();
  }
}
