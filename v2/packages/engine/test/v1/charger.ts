import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { JSDOM } from 'jsdom';

/**
 * Banc de comparaison : charge la vraie v1 (les scripts de `public/assets`)
 * dans un navigateur simulé, pour appeler ses fonctions depuis les tests et
 * comparer leurs résultats à ceux du moteur de la v2.
 *
 * - Les scripts sont lus dans l'ordre de `public/index.html`, sans dépendre de
 *   l'empreinte ajoutée à leur nom.
 * - L'horloge est figée : la v1 lit la date du jour à plusieurs endroits.
 * - Les minuteries et le réseau sont coupés : aucun appel ne sort des tests.
 * - Les tris de texte se font en français, comme dans le navigateur de
 *   l'utilisateur.
 */

const DOSSIER_PUBLIC = join(__dirname, '..', '..', '..', '..', '..', 'public');

/** Date du jour par défaut des tests : 15 juin 2026 (2e trimestre). */
export const AUJOURDHUI = '2026-06-15';

/** Les données d'une société, telles que la v1 les tient en mémoire (objet `S`). */
export interface EtatV1 {
  factures?: unknown[];
  achats?: unknown[];
  banque?: unknown[];
  clients?: unknown[];
  devis?: unknown[];
  paie?: unknown[];
  produits?: unknown[];
  pieces?: unknown[];
  salaries?: unknown[];
  documents?: unknown[];
  immos?: unknown[];
  odinv?: unknown[];
  cfg?: unknown;
  taux?: unknown;
  ouv?: unknown;
  soc?: unknown;
  /** Année et trimestre affichés (0 = année complète). */
  Y?: number;
  Q?: number;
}

/** Un enregistrement demandé par la v1 : action, fiche ou collection visée, contenu. */
export type Ecriture = [
  action: 'set' | 'update' | 'add' | 'delete',
  cible: string,
  contenu?: unknown,
];

export interface V1 {
  /** Évalue une expression dans la page de la v1 (pour lire une constante, par exemple). */
  lire<T = unknown>(expression: string): T;
  /**
   * Appelle une fonction de la v1 avec des données (passées en JSON, comme si
   * elles venaient du serveur) et rend une copie locale de son résultat.
   */
  appeler<T = unknown>(fonction: string, ...args: unknown[]): T;
  /** Appelle une fonction de la v1 avec des valeurs simples passées telles quelles (undefined, NaN…). */
  appelerBrut<T = unknown>(fonction: string, ...args: unknown[]): T;
  /** Remplace les données en mémoire de la v1. Ce qui n'est pas donné est vidé. */
  definir(etat: EtatV1): void;
  /** Exécute du code dans la page de la v1 et rend sa valeur telle quelle. */
  executer(code: string): unknown;
  /** La fenêtre du navigateur simulé (pour y poser un générateur de PDF, par exemple). */
  fenetre: Record<string, unknown>;
  /** Fichiers que la v1 a voulu faire télécharger depuis le dernier appel, puis les oublie. */
  telechargements(): { filename: string; data: unknown }[];
  /**
   * Ce que la v1 a voulu enregistrer sur le serveur depuis le dernier appel
   * (`set` remplace une fiche, `update` change quelques champs, `add` crée une
   * fiche, `delete` la supprime), puis l'oublie.
   * Une fiche créée reçoit l'identifiant `<collection>-<rang>`.
   */
  ecritures(): Ecriture[];
  /** Dernier message affiché par la v1 dans son bandeau, puis l'efface. */
  message(): string;
  /** Ferme le navigateur simulé. */
  fermer(): void;
}

function scriptsV1(): { html: string; scripts: { nom: string; code: string }[] } {
  const page = readFileSync(join(DOSSIER_PUBLIC, 'index.html'), 'utf8');
  const noms = [...page.matchAll(/<script src="\/assets\/([^"]+)"><\/script>/g)]
    .map((m) => m[1] ?? '')
    // `shim` relie la page au serveur : inutile ici, on appelle les calculs directement
    .filter((nom) => nom !== '' && !nom.startsWith('shim.'));
  if (noms.length !== 12) {
    throw new Error(`La v1 devrait avoir 12 scripts de calcul, trouvé ${noms.length}`);
  }
  return {
    html: page.replace(/<script[^>]*>[\s\S]*?<\/script>/g, ''),
    scripts: noms.map((nom) => ({
      nom,
      code: readFileSync(join(DOSSIER_PUBLIC, 'assets', nom), 'utf8'),
    })),
  };
}

/** Charge la v1. `aujourdhui` (AAAA-MM-JJ) fige la date du jour vue par la v1. */
export function chargerV1(aujourdhui: string = AUJOURDHUI): V1 {
  const { html, scripts } = scriptsV1();
  const dom = new JSDOM(html, { url: 'https://compta.test/', runScripts: 'outside-only' });
  const contexte = dom.getInternalVMContext();
  const executer = (code: string, filename: string): unknown =>
    new Script(code, { filename }).runInContext(contexte);

  // outils présents dans tout navigateur mais pas dans le simulateur
  Object.assign(dom.window, { TextEncoder, TextDecoder, DecompressionStream, Response });
  // `CSS.escape` : protège un identifiant placé dans un sélecteur (algorithme de la norme CSSOM)
  executer(
    `globalThis.CSS = { escape(valeur) {
      const s = String(valeur), B = String.fromCharCode(92); let r = '';
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c === 0) r += String.fromCharCode(0xfffd);
        else if ((c >= 1 && c <= 31) || c === 127 || (i === 0 && c >= 48 && c <= 57) ||
          (i === 1 && c >= 48 && c <= 57 && s.charCodeAt(0) === 45)) r += B + c.toString(16) + ' ';
        else if (i === 0 && s.length === 1 && c === 45) r += B + s.charAt(i);
        else if (c >= 128 || c === 45 || c === 95 || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) r += s.charAt(i);
        else r += B + s.charAt(i);
      }
      return r;
    } };`,
    'css-escape.js',
  );

  const [annee, mois, jour] = aujourdhui.split('-').map(Number);
  executer(
    `(() => {
      const VraieDate = Date;
      // midi, heure locale : le jour reste le même quel que soit le fuseau
      const fixe = new VraieDate(${annee}, ${mois} - 1, ${jour}, 12, 0, 0).getTime();
      class DateFigee extends VraieDate {
        constructor(...a) { if (a.length === 0) super(fixe); else super(...a); }
        static now() { return fixe; }
      }
      globalThis.Date = DateFigee;
      globalThis.setTimeout = () => 0;
      globalThis.setInterval = () => 0;
      globalThis.fetch = () => new Promise(() => {});
      const comparer = String.prototype.localeCompare;
      String.prototype.localeCompare = function (autre, langue, options) {
        return comparer.call(this, autre, langue ?? 'fr', options);
      };
    })();`,
    'preparation-v1.js',
  );
  for (const { nom, code } of scripts) executer(code, nom);
  executer(
    `globalThis.__definir = (json) => {
      const d = JSON.parse(json);
      S.inv = d.factures || []; S.buy = d.achats || []; S.bank = d.banque || [];
      S.cli = d.clients || []; S.dev = d.devis || []; S.pay = d.paie || [];
      S.prod = d.produits || []; S.pieces = d.pieces || []; S.sal = d.salaries || [];
      S.docs = d.documents || []; S.immos = d.immos || []; S.odinv = d.odinv || [];
      S.cfg = d.cfg || {}; S.taux = d.taux || {}; S.ouv = d.ouv || {}; S.soc = d.soc || {};
      if (d.Y != null) S.Y = d.Y;
      if (d.Q != null) S.Q = d.Q;
    };
    // les téléchargements sont gardés en mémoire au lieu d'être proposés à l'utilisateur
    globalThis.__telechargements = [];
    downloads = { save: async (fichier) => { globalThis.__telechargements.push(fichier); } };
    // le serveur est remplacé par un carnet : chaque enregistrement y est noté en JSON,
    // comme il partirait sur le réseau
    globalThis.__ecritures = [];
    const rangs = {};
    db = {
      doc: (chemin) => ({
        set: async (contenu) => { globalThis.__ecritures.push(JSON.stringify(['set', chemin, contenu])); },
        update: async (contenu) => { globalThis.__ecritures.push(JSON.stringify(['update', chemin, contenu])); },
        delete: async () => { globalThis.__ecritures.push(JSON.stringify(['delete', chemin])); },
      }),
      collection: (nom) => ({
        add: async (contenu) => {
          globalThis.__ecritures.push(JSON.stringify(['add', nom, contenu]));
          rangs[nom] = (rangs[nom] || 0) + 1;
          return { id: nom + '-' + rangs[nom] };
        },
      }),
    };
    // applique une fonction de la v1 à chaque valeur d'une liste
    globalThis.__map = (nom, liste, ...suite) => {
      const f = (0, eval)(nom);
      return liste.map((x) => f(x, ...suite));
    };`,
    'acces-v1.js',
  );

  const fenetre = dom.window as unknown as {
    __definir(json: string): void;
    __telechargements: { filename: string; data: unknown }[];
    __ecritures: string[];
    JSON: JSON;
    document: Document;
  };
  type Fonction = (...args: unknown[]) => unknown;
  const fonctions = new Map<string, Fonction>();
  // les `const` de la v1 ne sont pas des propriétés de la fenêtre : on les lit par un script
  const fonction = (nom: string): Fonction => {
    let f = fonctions.get(nom);
    if (!f) {
      f = executer(`(${nom})`, 'appel-v1.js') as Fonction;
      if (typeof f !== 'function') throw new Error(`La v1 n'a pas de fonction « ${nom} »`);
      fonctions.set(nom, f);
    }
    return f;
  };

  return {
    lire<T>(expression: string): T {
      return structuredClone(executer(`(${expression})`, 'lecture-v1.js')) as T;
    },
    appeler<T>(nom: string, ...args: unknown[]): T {
      // en JSON : la v1 reçoit ses propres objets et ne peut pas modifier les nôtres
      const copies = fenetre.JSON.parse(JSON.stringify(args)) as unknown[];
      return structuredClone(fonction(nom)(...copies)) as T;
    },
    appelerBrut<T>(nom: string, ...args: unknown[]): T {
      return fonction(nom)(...args) as T;
    },
    definir(etat: EtatV1): void {
      fenetre.__definir(JSON.stringify(etat));
    },
    executer(code: string): unknown {
      return executer(code, 'essai-v1.js');
    },
    fenetre: dom.window,
    telechargements(): { filename: string; data: unknown }[] {
      return fenetre.__telechargements.splice(0);
    },
    ecritures(): Ecriture[] {
      return fenetre.__ecritures.splice(0).map((ligne) => JSON.parse(ligne) as Ecriture);
    },
    message(): string {
      const bandeau = fenetre.document.querySelector('#toast');
      const texte = bandeau?.textContent ?? '';
      if (bandeau) bandeau.textContent = '';
      return texte;
    },
    fermer(): void {
      // la v1 lance une tâche à son chargement : on la laisse finir avant de fermer la page
      setImmediate(() => dom.window.close());
    },
  };
}
