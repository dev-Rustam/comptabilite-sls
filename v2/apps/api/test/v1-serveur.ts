import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';

/**
 * Accès au vrai code du serveur de la v1 (`server.js` à la racine du dépôt),
 * pour comparer la v2 à ce qui tourne en production.
 *
 * `server.js` démarre un serveur dès qu'on le charge : on n'en exécute donc que
 * des morceaux choisis (une constante ou une fonction par son nom).
 */
const SOURCE = readFileSync(join(__dirname, '..', '..', '..', '..', 'server.js'), 'utf8');
const LIGNES = SOURCE.split('\n');

/** Le texte d'une déclaration de premier niveau : `const nom = …` ou `function nom(…) { … }`. */
export function declarationV1(nom: string): string {
  const debut = LIGNES.findIndex((l) =>
    new RegExp(`^(?:const|let|async function|function) ${nom}\\b`).test(l),
  );
  if (debut < 0) throw new Error(`« ${nom} » est introuvable dans server.js`);
  const premiere = LIGNES[debut] as string;
  // une déclaration sur plusieurs lignes se termine par une accolade en début de ligne
  if (/^(async )?function /.test(premiere) && !/\}\s*;?\s*$/.test(premiere)) {
    const fin = LIGNES.findIndex((l, i) => i > debut && /^\}/.test(l));
    return LIGNES.slice(debut, fin + 1).join('\n');
  }
  if (/[{[(,]\s*$/.test(premiere)) {
    const fin = LIGNES.findIndex((l, i) => i > debut && /^[}\])]/.test(l));
    return LIGNES.slice(debut, fin + 1).join('\n');
  }
  return premiere;
}

/**
 * Exécute des déclarations de la v1 dans un bac à sable et rend celles qu'on
 * demande.
 *
 * @param noms les déclarations à charger, dans l'ordre où la v1 les écrit
 * @param globales ce que le code de la v1 attend autour de lui (`crypto`, `db`…)
 */
export function chargerV1<T extends Record<string, unknown>>(
  noms: readonly string[],
  globales: Record<string, unknown> = {},
): T {
  const contexte = createContext({ Buffer, console, Date, Math, JSON, ...globales });
  const code =
    noms.map(declarationV1).join('\n') + `\n;({ ${noms.join(', ')} })`;
  return runInContext(code, contexte) as T;
}
