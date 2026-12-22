import { Worker } from 'node:worker_threads';
import { PAGES_LUES, texteDePage } from '@compta/engine';

/**
 * Lecture des PDF déposés : texte des pages (avec pdf.js, le lecteur que la v1
 * chargeait dans le navigateur) et facture électronique jointe (Factur-X).
 *
 * En v1, ce travail se faisait dans le navigateur de la personne. Ici il se
 * fait sur le serveur, avec des fichiers venus de l'extérieur : il tourne donc
 * dans un fil à part, avec une durée et une mémoire limitées. Un PDF piégé ou
 * énorme est abandonné sans bloquer l'API.
 */

/** Un morceau de texte d'une page, avec sa place (`transform[4]` = x, `transform[5]` = y). */
export interface MorceauPage {
  str: string;
  transform: number[];
  width: number;
}

export interface AnalysePdf {
  /** Les morceaux de texte, page par page (`null` si les pages n'ont pas pu être lues). */
  pages: MorceauPage[][] | null;
  /** Pourquoi les pages n'ont pas pu être lues. */
  erreur: string;
  /** La facture électronique (XML) trouvée dans le PDF, si on l'a cherchée. */
  xml: string | null;
}

/** Durée laissée à la lecture d'un PDF. */
export const DELAI_PDF_MS = 30_000;
/** Mémoire laissée au fil de lecture, en Mo. */
const MEMOIRE_MO = 512;
/** Taille maximale d'un bloc décompressé : un bloc piégé ne peut pas remplir la mémoire. */
const BLOC_MAX = 16 * 1024 * 1024;

export const MESSAGE_PDF_TROP_LONG = 'lecture du PDF trop longue';

/**
 * Le programme du fil de lecture. Il ne fait qu'ouvrir le PDF et en sortir le
 * texte brut et la pièce jointe XML ; tout le reste (lignes, montants,
 * opérations) est fait par le moteur, hors du fil.
 *
 * `inflate` est celui de la v1 (`DecompressionStream`), avec une taille limite.
 */
const PROGRAMME = `
const { parentPort, workerData } = require('node:worker_threads');
const { pathToFileURL } = require('node:url');
const { octets, pagesMax, avecXml, pdfjs, moteur, blocMax } = workerData;
const inflate = async (u8) => {
  try {
    const ds = new DecompressionStream('deflate');
    const w = ds.writable.getWriter();
    w.write(u8).catch(() => {});
    w.close().catch(() => {});
    const lecteur = ds.readable.getReader();
    const morceaux = [];
    let total = 0;
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      total += value.length;
      if (total > blocMax) { await lecteur.cancel().catch(() => {}); return null; }
      morceaux.push(value);
    }
    return new Uint8Array(Buffer.concat(morceaux));
  } catch (e) { return null; }
};
(async () => {
  const lib = await import(pathToFileURL(pdfjs).href);
  const ouvrir = () => lib.getDocument({
    data: new Uint8Array(octets),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
    verbosity: 0,
  }).promise;
  const rendu = { pages: null, erreur: '', xml: null };
  let doc = null;
  try {
    doc = await ouvrir();
    const n = pagesMax == null ? doc.numPages : Math.min(doc.numPages, pagesMax);
    const pages = [];
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const contenu = await page.getTextContent();
      pages.push(contenu.items.filter((it) => typeof it.str === 'string').map((it) => ({ str: it.str, transform: Array.from(it.transform), width: it.width || 0 })));
    }
    rendu.pages = pages;
  } catch (e) {
    rendu.erreur = String((e && e.message) || e || 'erreur');
  }
  if (avecXml) {
    try {
      if (!doc) doc = await ouvrir();
      const jointes = await doc.getAttachments();
      if (jointes) {
        const liste = jointes instanceof Map ? [...jointes.values()] : Object.values(jointes);
        const a = liste.find((x) => /\\.xml$/i.test(x.filename || x.rawFilename || ''));
        if (a && a.content) rendu.xml = new TextDecoder('utf-8').decode(a.content);
      }
    } catch (e) {}
    if (rendu.xml == null) rendu.xml = await require(moteur).rawPdfXml(new Uint8Array(octets), inflate);
  }
  if (doc) await doc.destroy().catch(() => {});
  parentPort.postMessage(rendu);
})().catch((e) => parentPort.postMessage({ pages: null, erreur: String((e && e.message) || e || 'erreur'), xml: null }));
`;

/**
 * Ouvre un PDF dans un fil à part et rend son texte brut.
 *
 * @param pagesMax nombre de pages lues au plus (`null` : toutes)
 * @param avecXml chercher aussi la facture électronique jointe
 * @param delaiMs durée laissée à la lecture
 */
export function analyserPdf(
  octets: Uint8Array,
  pagesMax: number | null,
  avecXml: boolean,
  delaiMs: number = DELAI_PDF_MS,
): Promise<AnalysePdf> {
  return new Promise((ok, ko) => {
    const fil = new Worker(PROGRAMME, {
      eval: true,
      workerData: {
        octets,
        pagesMax,
        avecXml,
        pdfjs: require.resolve('pdfjs-dist/legacy/build/pdf.mjs'),
        moteur: require.resolve('@compta/engine'),
        blocMax: BLOC_MAX,
      },
      resourceLimits: { maxOldGenerationSizeMb: MEMOIRE_MO },
      // rien de ce que le fil écrit ne doit se mêler aux journaux de l'API
      stdout: true,
      stderr: true,
    });
    let fini = false;
    const finir = (action: () => void): void => {
      if (fini) return;
      fini = true;
      clearTimeout(minuterie);
      void fil.terminate();
      action();
    };
    const minuterie = setTimeout(() => finir(() => ko(new Error(MESSAGE_PDF_TROP_LONG))), delaiMs);
    fil.once('message', (rendu: AnalysePdf) => finir(() => ok(rendu)));
    fil.once('error', (erreur) => finir(() => ko(erreur)));
    fil.once('exit', () => finir(() => ko(new Error('lecture du PDF interrompue'))));
  });
}

/**
 * Les morceaux de texte d'un PDF, page par page.
 *
 * @param max nombre de pages lues au plus (toutes si absent)
 */
export async function pagesPdf(octets: Uint8Array, max?: number): Promise<MorceauPage[][]> {
  const a = await analyserPdf(octets, max ?? null, false);
  if (!a.pages) throw new Error(a.erreur || 'erreur');
  return a.pages;
}

/** Le texte des pages lues, ligne par ligne (vide pour un scan), comme `pdfText` de la v1. */
export const texteDesPages = (pages: readonly MorceauPage[][]): string =>
  pages.map((items) => texteDePage(items)).join('');

/** Ce qu'il faut pour lire un justificatif en PDF : le texte des 6 premières pages et la facture jointe. */
export const analyserJustificatif = (octets: Uint8Array): Promise<AnalysePdf> =>
  analyserPdf(octets, PAGES_LUES, true);
