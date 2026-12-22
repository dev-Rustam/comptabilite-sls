import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Collection } from '@compta/engine';
import { type Fiche, type Json, ValeurRefusee, egal, nettoyer } from '../dossier/champs';
import { ID_FICHE } from '../dossier/dossier.service';
import { COLLECTIONS } from '../dossier/tables';
import { ID_FICHIER } from '../fichiers/signatures';

/**
 * Lecture du dossier de données de la v1, tel que `server.js` l'écrit :
 *
 * - `db.json` : la société principale (`main`) ;
 * - `societes/<identifiant>.json` : les autres sociétés ;
 * - `utilisateurs.json` : les comptes, rangés par identifiant de connexion ;
 * - `securite.json` : l'état de l'administrateur principal ;
 * - `fichiers-societes.json` : la société de chaque fichier déposé ;
 * - `justificatifs/` : les fichiers déposés ;
 * - `connexions.log` (et `connexions.log.1`) : le journal des connexions.
 *
 * Rien n'est écrit ici : ce module ne fait que lire.
 */

/** Une erreur à montrer telle quelle à la personne qui lance la reprise. */
export class ErreurReprise extends Error {}

/** Identifiant d'une société de la v1 (règle `SOC_RE` de `server.js`). */
const FICHIER_SOCIETE = /^([a-z0-9]{6,24})\.json$/;
/** Identifiant de connexion de la v1 (règle `LOGIN_RE` de `server.js`). */
export const IDENTIFIANT_V1 = /^[a-z0-9][a-z0-9._@-]{2,60}$/;

/** Les quatre réglages d'une société que les écrans de la v1 écrivent dans `config`. */
export const REGLAGES_V1 = ['societe', 'taux', 'ouverture', 'social'] as const;
export type ReglageV1 = (typeof REGLAGES_V1)[number];

export const SOCIETE_PRINCIPALE_V1 = 'main';

/** Une société de la v1. Les fiches sont déjà nettoyées (voir `nettoyer`). */
export interface SocieteV1 {
  id: string;
  /** Fichier lu, pour les messages (`db.json`, `societes/….json`). */
  fichier: string;
  /** SHA-256 du fichier ; vide si la société n'a pas encore de fichier. */
  empreinte: string;
  /** Compteur de modifications de la v1. */
  version: number;
  /** Nom donné à la création, avant que la fiche soit remplie. */
  nomProvisoire: string | null;
  /** Les douze listes : identifiant → fiche. */
  listes: Record<Collection, Record<string, Fiche>>;
  reglages: Partial<Record<ReglageV1, Fiche>>;
  /** État de la synchronisation Qonto (`config/qonto`), écrit par le serveur de la v1. */
  qonto: Fiche | null;
  /** Nombre de fiches où un caractère que la base ne sait pas garder a été retiré. */
  nettoyees: number;
  /** Nombre de fiches dont l'identifiant n'est pas de ceux que la v1 accepte (fichier modifié à la main). */
  inhabituelles: number;
}

/** Un fichier déposé dans la v1. */
export interface FichierV1 {
  /** 32 caractères hexadécimaux et l'extension. */
  id: string;
  chemin: string;
  taille: number;
  /** Société propriétaire ; un fichier sans propriétaire connu est à la société principale. */
  societeId: string;
}

/** Une ligne du journal des connexions de la v1. */
export interface LigneJournalV1 {
  /** Date ISO. */
  t: string;
  ip: string | null;
  login: string | null;
  ok: boolean;
  motif: string | null;
  ua: string | null;
}

export interface DonneesV1 {
  dossier: string;
  /** La société principale d'abord, puis les autres dans l'ordre de leur identifiant. */
  societes: SocieteV1[];
  /** `utilisateurs.json` : identifiant → fiche du compte. `null` si le fichier n'existe pas. */
  comptes: Record<string, Fiche> | null;
  /** `securite.json`, partie `admin` : l'état de l'administrateur principal. */
  admin: Fiche;
  fichiers: FichierV1[];
  /** Fichiers notés dans `fichiers-societes.json` et absents de `justificatifs/`. */
  fichiersAbsents: string[];
  journal: LigneJournalV1[];
  /** Les fichiers de la v1 trouvés dans le dossier (un fichier qui disparaît d'une reprise à l'autre trahit une copie incomplète). */
  presents: { db: boolean; utilisateurs: boolean; securite: boolean };
  /** Ce qui est normal mais bon à savoir. */
  remarques: string[];
  /** Ce qui n'a pas pu être repris : à regarder avant de basculer. */
  nonRepris: string[];
}

export const estFiche = (v: unknown): v is Fiche =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const sha256 = (contenu: Buffer | string): string =>
  createHash('sha256').update(contenu).digest('hex');

const message = (erreur: unknown): string =>
  erreur instanceof Error ? erreur.message : String(erreur);

/** Lit un fichier JSON. Un fichier illisible arrête tout : mieux vaut ne rien reprendre que reprendre à moitié. */
function lireJson(chemin: string, nom: string): { valeur: unknown; empreinte: string } {
  let contenu: Buffer;
  try {
    contenu = readFileSync(chemin);
  } catch (erreur) {
    throw new ErreurReprise(`Impossible de lire ${nom} : ${message(erreur)}`);
  }
  try {
    return { valeur: JSON.parse(contenu.toString('utf8')) as unknown, empreinte: sha256(contenu) };
  } catch {
    throw new ErreurReprise(
      `${nom} n'est pas lisible (ce n'est pas du JSON valide). Rien n'a été repris : vérifie que la copie du dossier de la v1 est complète.`,
    );
  }
}

function listesVides(): Record<Collection, Record<string, Fiche>> {
  return Object.fromEntries(COLLECTIONS.map((c) => [c, {}])) as Record<
    Collection,
    Record<string, Fiche>
  >;
}

/** Une société sans fichier : tout est vide, comme au premier démarrage de la v1. */
function societeVide(id: string, fichier: string): SocieteV1 {
  return {
    id,
    fichier,
    empreinte: '',
    version: 0,
    nomProvisoire: null,
    listes: listesVides(),
    reglages: {},
    qonto: null,
    nettoyees: 0,
    inhabituelles: 0,
  };
}

/** Un identifiant de fiche que la base peut garder tel quel. */
const idGardable = (id: string): boolean => id.length <= 500 && nettoyer(id) === id;

/** Lit la base d'une société (`db.json` ou `societes/<id>.json`). */
function lireSociete(
  id: string,
  chemin: string,
  fichier: string,
  nonRepris: string[],
  remarques: string[],
): SocieteV1 {
  const { valeur, empreinte } = lireJson(chemin, fichier);
  if (!estFiche(valeur)) {
    throw new ErreurReprise(`${fichier} n'a pas la forme attendue (ce n'est pas un objet JSON).`);
  }
  const societe = { ...societeVide(id, fichier), empreinte };
  const { version, nomProvisoire, config, ...reste } = valeur;
  if (typeof version === 'number' && Number.isInteger(version) && version >= 0) {
    societe.version = Math.min(version, 2_000_000_000);
  } else if (version !== undefined) {
    remarques.push(`${fichier} : compteur de modifications illisible, remis à zéro.`);
  }
  if (typeof nomProvisoire === 'string') societe.nomProvisoire = nomProvisoire;
  else if (nomProvisoire != null) nonRepris.push(`${fichier} : nom provisoire illisible.`);

  /** Nettoie une fiche ; `null` (et une ligne dans « non repris ») si elle ne peut pas être gardée. */
  const propre = (brute: Json | undefined, ou: string): Fiche | null => {
    if (!estFiche(brute)) {
      nonRepris.push(`${fichier}, ${ou} : ce n'est pas une fiche.`);
      return null;
    }
    try {
      const nettoyee = nettoyer(brute) as Fiche;
      if (!egal(nettoyee, brute)) societe.nettoyees++;
      return nettoyee;
    } catch (erreur) {
      if (!(erreur instanceof ValeurRefusee)) throw erreur;
      nonRepris.push(`${fichier}, ${ou} : ${erreur.message}.`);
      return null;
    }
  };

  for (const collection of COLLECTIONS) {
    const liste = reste[collection];
    delete reste[collection];
    if (liste === undefined) continue;
    if (!estFiche(liste)) {
      nonRepris.push(`${fichier} : la liste « ${collection} » est illisible.`);
      continue;
    }
    for (const [ficheId, brute] of Object.entries(liste)) {
      if (!idGardable(ficheId)) {
        nonRepris.push(
          `${fichier}, ${collection} : une fiche a un identifiant que la base ne peut pas garder (${JSON.stringify(ficheId).slice(0, 60)}).`,
        );
        continue;
      }
      const fiche = propre(brute, `${collection}/${ficheId}`);
      if (!fiche) continue;
      societe.listes[collection][ficheId] = fiche;
      if (!ID_FICHE.test(ficheId)) societe.inhabituelles++;
    }
  }

  if (config !== undefined && !estFiche(config)) {
    nonRepris.push(`${fichier} : les réglages (« config ») sont illisibles.`);
  } else if (config) {
    for (const [nom, brute] of Object.entries(config)) {
      if (nom === 'qonto') {
        societe.qonto = propre(brute, 'config/qonto');
      } else if ((REGLAGES_V1 as readonly string[]).includes(nom)) {
        const fiche = propre(brute, `config/${nom}`);
        if (fiche) societe.reglages[nom as ReglageV1] = fiche;
      } else {
        nonRepris.push(`${fichier} : réglage inconnu « config/${nom} ».`);
      }
    }
  }
  for (const cle of Object.keys(reste)) {
    nonRepris.push(`${fichier} : donnée inconnue « ${cle} ».`);
  }
  if (societe.inhabituelles) {
    remarques.push(
      `${fichier} : fiches dont l'identifiant n'est pas accepté par la v1 (fichier modifié à la main ?) : ${societe.inhabituelles}. Elles sont reprises telles quelles, mais ne peuvent pas être modifiées, comme dans la v1.`,
    );
  }
  return societe;
}

/** Lit un journal des connexions : une ligne JSON par événement. */
function lireJournal(chemin: string): { lignes: LigneJournalV1[]; illisibles: number } {
  const lignes: LigneJournalV1[] = [];
  let illisibles = 0;
  const texte = (v: Json | undefined): string | null => (typeof v === 'string' ? v : null);
  for (const brute of readFileSync(chemin, 'utf8').split('\n')) {
    if (!brute.trim()) continue;
    let v: unknown;
    try {
      v = JSON.parse(brute);
    } catch {
      illisibles++;
      continue;
    }
    if (!estFiche(v) || typeof v.t !== 'string' || Number.isNaN(Date.parse(v.t))) {
      illisibles++;
      continue;
    }
    lignes.push({
      t: v.t,
      ip: texte(v.ip),
      login: texte(v.login),
      ok: v.ok === true,
      motif: texte(v.motif),
      ua: texte(v.ua),
    });
  }
  return { lignes, illisibles };
}

/** Ce que la v1 range dans son dossier et que la reprise connaît. */
const CONNUS = new Set([
  'db.json',
  'societes',
  'utilisateurs.json',
  'securite.json',
  'fichiers-societes.json',
  'justificatifs',
  'connexions.log',
  'connexions.log.1',
  // copies automatiques et secret des sessions de la v1 : ils restent dans la v1
  'sauvegardes',
  '.secret',
]);

/**
 * Lit tout le dossier de données de la v1.
 *
 * @throws ErreurReprise si le dossier n'est pas celui de la v1 ou si un fichier est illisible
 */
export function lireV1(dossier: string): DonneesV1 {
  if (!existsSync(dossier) || !statSync(dossier).isDirectory()) {
    throw new ErreurReprise(`Le dossier « ${dossier} » n'existe pas.`);
  }
  const remarques: string[] = [];
  const nonRepris: string[] = [];
  const present = (nom: string): boolean => existsSync(join(dossier, nom));
  if (!['db.json', 'utilisateurs.json', 'societes', 'justificatifs'].some(present)) {
    throw new ErreurReprise(
      `Le dossier « ${dossier} » ne ressemble pas aux données de la v1 : il n'y a ni db.json, ni utilisateurs.json, ni societes/, ni justificatifs/.`,
    );
  }

  // ── les sociétés ──
  const societes: SocieteV1[] = [];
  if (present('db.json')) {
    societes.push(
      lireSociete(SOCIETE_PRINCIPALE_V1, join(dossier, 'db.json'), 'db.json', nonRepris, remarques),
    );
  } else {
    societes.push(societeVide(SOCIETE_PRINCIPALE_V1, 'db.json'));
    remarques.push("db.json n'existe pas : la société principale est vide dans la v1.");
  }
  if (present('societes')) {
    for (const nom of readdirSync(join(dossier, 'societes')).sort()) {
      const m = FICHIER_SOCIETE.exec(nom);
      if (!m) {
        remarques.push(`societes/${nom} : ce n'est pas une société, fichier laissé de côté.`);
        continue;
      }
      societes.push(
        lireSociete(
          m[1] as string,
          join(dossier, 'societes', nom),
          `societes/${nom}`,
          nonRepris,
          remarques,
        ),
      );
    }
  }
  const connues = new Set(societes.map((s) => s.id));

  // ── les comptes ──
  let comptes: Record<string, Fiche> | null = null;
  if (present('utilisateurs.json')) {
    const { valeur } = lireJson(join(dossier, 'utilisateurs.json'), 'utilisateurs.json');
    if (!estFiche(valeur)) {
      throw new ErreurReprise("utilisateurs.json n'a pas la forme attendue.");
    }
    comptes = {};
    for (const [identifiant, fiche] of Object.entries(valeur)) {
      if (!estFiche(fiche)) nonRepris.push(`Compte « ${identifiant} » : fiche illisible.`);
      else comptes[identifiant] = fiche;
    }
  }
  let admin: Fiche = { gen: 1 };
  if (present('securite.json')) {
    const { valeur } = lireJson(join(dossier, 'securite.json'), 'securite.json');
    if (!estFiche(valeur)) throw new ErreurReprise("securite.json n'a pas la forme attendue.");
    if (estFiche(valeur.admin)) admin = valeur.admin;
    for (const cle of Object.keys(valeur)) {
      if (cle !== 'admin') nonRepris.push(`securite.json : donnée inconnue « ${cle} ».`);
    }
  }

  // ── les fichiers ──
  let proprietaires: Fiche = {};
  if (present('fichiers-societes.json')) {
    const { valeur } = lireJson(join(dossier, 'fichiers-societes.json'), 'fichiers-societes.json');
    if (!estFiche(valeur)) {
      throw new ErreurReprise("fichiers-societes.json n'a pas la forme attendue.");
    }
    proprietaires = valeur;
  }
  const fichiers: FichierV1[] = [];
  const trouves = new Set<string>();
  let ecartes = 0;
  if (present('justificatifs')) {
    const racine = join(dossier, 'justificatifs');
    for (const entree of readdirSync(racine, { withFileTypes: true })) {
      // un vrai fichier seulement : ni dossier, ni lien vers ailleurs
      if (!entree.isFile()) continue;
      if (!ID_FICHIER.test(entree.name)) {
        // la v1 ne sait pas servir un fichier qui n'a pas ce nom-là
        ecartes++;
        continue;
      }
      trouves.add(entree.name);
      const proprietaire = proprietaires[entree.name];
      const societeId =
        typeof proprietaire === 'string' && proprietaire ? proprietaire : SOCIETE_PRINCIPALE_V1;
      const chemin = join(racine, entree.name);
      if (!connues.has(societeId)) {
        nonRepris.push(
          `Fichier ${entree.name} : il appartient à la société « ${societeId} », qui n'existe plus.`,
        );
        continue;
      }
      fichiers.push({ id: entree.name, chemin, taille: statSync(chemin).size, societeId });
    }
    fichiers.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  // la v1 n'efface jamais un fichier : un fichier noté et introuvable manque à la copie
  const fichiersAbsents = Object.keys(proprietaires)
    .filter((id) => !trouves.has(id))
    .sort();
  if (ecartes) {
    remarques.push(
      `Fichiers de justificatifs/ qui n'ont pas un nom de la v1 (restes de copie ?), laissés de côté : ${ecartes}.`,
    );
  }

  // ── le journal des connexions (l'ancien fichier d'abord) ──
  const journal: LigneJournalV1[] = [];
  let illisibles = 0;
  for (const nom of ['connexions.log.1', 'connexions.log']) {
    if (!present(nom)) continue;
    const lu = lireJournal(join(dossier, nom));
    journal.push(...lu.lignes);
    illisibles += lu.illisibles;
  }
  if (illisibles) {
    remarques.push(`Journal des connexions : lignes illisibles, laissées de côté : ${illisibles}.`);
  }

  for (const nom of readdirSync(dossier).sort()) {
    if (!CONNUS.has(nom) && !nom.endsWith('.tmp')) {
      remarques.push(`« ${nom} » n'est pas un fichier de la v1 : laissé de côté.`);
    }
  }
  return {
    dossier,
    societes,
    comptes,
    admin,
    fichiers,
    fichiersAbsents,
    journal,
    presents: {
      db: present('db.json'),
      utilisateurs: present('utilisateurs.json'),
      securite: present('securite.json'),
    },
    remarques,
    nonRepris,
  };
}
