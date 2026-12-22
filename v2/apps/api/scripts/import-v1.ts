/**
 * Reprise des données de la v1 (« Ma compta » en production) dans la v2.
 *
 * Lit le dossier de données de la v1 — `db.json`, `societes/*.json`,
 * `utilisateurs.json`, `securite.json`, `fichiers-societes.json`,
 * `justificatifs/*`, `connexions.log` — et l'importe dans PostgreSQL sans rien
 * perdre. La commande est rejouable (jamais de doublon) et affiche un rapport :
 * nombre d'éléments par type et par société, contrôle des totaux (chiffre
 * d'affaires, TVA, banque) avant et après.
 *
 * Elle se lance là où tourne l'API de la v2, une fois celle-ci construite :
 *
 *   node dist/scripts/import-v1.js --source <dossier de la v1> --essai
 *   node dist/scripts/import-v1.js --source <dossier de la v1>
 *
 * Toutes les options : `--aide`. Le pas-à-pas complet est dans `v2/BASCULE.md`.
 *
 * Le travail est fait par `src/reprise/` : ce code est compilé avec l'API et
 * range les données avec les fonctions mêmes de l'API. Ce fichier ne fait que
 * le lancer.
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

interface Commande {
  executer: (args: readonly string[]) => Promise<number>;
}

async function lancer(): Promise<void> {
  const commande = join(__dirname, '..', 'reprise', 'commande.js');
  const { executer } = (await import(pathToFileURL(commande).href)) as Commande;
  process.exitCode = await executer(process.argv.slice(2));
}

lancer().catch((erreur: unknown) => {
  process.stderr.write(
    `Impossible de lancer la reprise : ${erreur instanceof Error ? erreur.message : String(erreur)}\n` +
      "Le script se lance après la construction de l'API (npm run build), depuis son dossier.\n",
  );
  process.exitCode = 1;
});
