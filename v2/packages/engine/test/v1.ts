import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Dossier des scripts de la v1, qui restent la référence de tous les calculs. */
export const DOSSIER_V1 = join(__dirname, '..', '..', '..', '..', 'public', 'assets');

/**
 * Lit un script de la v1 d'après le début de son nom (par exemple `01-base`),
 * sans dépendre de l'empreinte ajoutée au nom du fichier.
 */
export function lireScriptV1(debut: string): string {
  const nom = readdirSync(DOSSIER_V1).find((f) => f.startsWith(debut + '.') && f.endsWith('.js'));
  if (!nom) throw new Error(`Script v1 introuvable : ${debut}`);
  return readFileSync(join(DOSSIER_V1, nom), 'utf8');
}

/**
 * Extrait une fonction fléchée déclarée sur une seule ligne dans un script v1
 * (`const nom=...;`) et la rend exécutable, pour comparer v1 et v2.
 */
export function fonctionV1<T>(source: string, nom: string, dependances: string[] = []): T {
  const lignes = [...dependances, nom].map((n) => {
    const ligne = source.split('\n').find((l) => l.startsWith(`const ${n}=`));
    if (!ligne) throw new Error(`Fonction v1 introuvable : ${n}`);
    return ligne;
  });
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- on exécute volontairement le code de la v1
  const fabrique = new Function(`${lignes.join('\n')}\nreturn ${nom};`) as () => T;
  return fabrique();
}
