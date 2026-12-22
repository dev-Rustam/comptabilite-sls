import type { Dossier, Modification } from '@compta/engine';
import { copieJson } from '../../../packages/engine/test/v1/jeux';
import { COLLECTIONS } from '../src/dossier/tables';
import type { Visiteur } from './appli';

export {
  copieJson,
  hasard,
  jeu,
  jeuComplet,
  jeuVentes,
} from '../../../packages/engine/test/v1/jeux';

/** Les modifications qui écrivent un dossier entier (identifiants gardés). */
export function ecritureDe(d: Dossier): Modification[] {
  const modifs: Modification[] = [
    { op: 'regler', reglage: 'societe', donnees: d.cfg },
    { op: 'regler', reglage: 'taux', donnees: d.taux },
    { op: 'regler', reglage: 'ouverture', donnees: d.ouv },
    { op: 'regler', reglage: 'social', donnees: d.soc },
  ];
  for (const collection of COLLECTIONS) {
    for (const fiche of d[collection] as { id: string }[]) {
      const { id, ...donnees } = fiche;
      modifs.push({ op: 'remplacer', collection, id, donnees });
    }
  }
  return modifs;
}

const parId = <T extends { id: string }>(liste: T[]): T[] =>
  [...liste].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** Le dossier tel que la v1 le montre : chaque liste dans l'ordre des identifiants. */
export function range(d: Dossier): Dossier {
  const copie = copieJson(d);
  for (const collection of COLLECTIONS) {
    (copie[collection] as { id: string }[]) = parId(copie[collection] as { id: string }[]);
  }
  return copie;
}

/** Envoie des modifications par paquets (un envoi fait 512 Ko au plus). */
export async function envoyer(
  visiteur: Visiteur,
  societeId: string,
  modifs: Modification[],
): Promise<void> {
  for (let i = 0; i < modifs.length; i += 150) {
    const r = await visiteur.post(`/societes/${societeId}/modifications`, {
      modifications: modifs.slice(i, i + 150),
    });
    if (r.status !== 200)
      throw new Error(`Écriture refusée : ${r.status} ${JSON.stringify(r.body)}`);
  }
}

/** Écrit un dossier entier dans une société. */
export const ecrireDossier = (visiteur: Visiteur, societeId: string, d: Dossier): Promise<void> =>
  envoyer(visiteur, societeId, ecritureDe(d));

/** Ce que devient une valeur une fois passée en JSON (ce que le site reçoit). */
export const enJson = <T>(v: T): T =>
  v === undefined ? (null as T) : (JSON.parse(JSON.stringify(v)) as T);

/**
 * Cherche dans un résultat ce que le JSON abîmerait sans le dire (nombre non
 * fini, `Map`, `Set`, date, fonction) et rend les chemins trouvés.
 */
export function valeursPerdues(v: unknown, chemin = '$', trouves: string[] = []): string[] {
  if (typeof v === 'number' && !Number.isFinite(v)) trouves.push(`${chemin} = ${v}`);
  else if (typeof v === 'function' || typeof v === 'bigint' || typeof v === 'symbol')
    trouves.push(`${chemin} : ${typeof v}`);
  else if (v instanceof Map || v instanceof Set || v instanceof Date || v instanceof RegExp)
    trouves.push(`${chemin} : objet spécial`);
  else if (Array.isArray(v)) v.forEach((x, i) => valeursPerdues(x, `${chemin}[${i}]`, trouves));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) valeursPerdues(x, `${chemin}.${k}`, trouves);
  }
  return trouves;
}
