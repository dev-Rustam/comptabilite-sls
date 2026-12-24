import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Lecture des photos et des PDF scannés par OCR (Tesseract, sur le serveur,
 * sans IA) : port de `ocrFile` de la v1, mêmes commandes dans le même ordre.
 *
 * Outils attendus sur le serveur : `tesseract` (langues fra et eng), `convert`
 * (ImageMagick) et `pdftoppm` (Poppler). L'image Docker de l'API les installe.
 */

/** Lance un programme et rend ce qu'il écrit. */
export type Lancer = (commande: string, args: string[], delaiMs: number) => Promise<string>;

export const lancer: Lancer = (commande, args, delaiMs) =>
  new Promise((ok, ko) => {
    execFile(
      commande,
      args,
      { timeout: delaiMs, maxBuffer: 8 * 1024 * 1024 },
      (e, sortie, erreurs) => {
        if (e) {
          const erreur: Error = e;
          ko(Object.assign(erreur, { stderr: erreurs }));
        } else ok(sortie);
      },
    );
  });

/** Nombre de montants (« 1 234,56 ») dans un texte. */
export const amountsIn = (t: string): number =>
  (t.match(/\d{1,3}(?:[ .]?\d{3})*[,.]\d{2}\b/g) || []).length;

/** Nombre de mots attendus sur une facture ou un ticket. */
export const kwIn = (t: string): number =>
  (t.match(/total|ttc|tva|montant|payer|facture|ticket|carte/gi) || []).length;

/** Note d'une lecture : plus il y a de montants et de mots de facture, mieux c'est. */
const note = (texte: string): number => amountsIn(texte) * 3 + kwIn(texte);

/** Deux lectures de la même image (colonnes, puis bloc de texte), mises bout à bout. */
async function ocrImage(run: Lancer, img: string): Promise<string> {
  const a = await run('tesseract', [img, 'stdout', '-l', 'fra+eng', '--psm', '4'], 90000).catch(
    () => '',
  );
  const b = await run('tesseract', [img, 'stdout', '-l', 'fra+eng', '--psm', '6'], 90000).catch(
    () => '',
  );
  return a + '\n' + b;
}

/** Les retouches essayées quand la première lecture est pauvre : agrandir, contraster, tourner. */
const ESSAIS: readonly (readonly [string, readonly string[]])[] = [
  ['up', ['-resize', '160%']],
  ['lvl', ['-level', '10%,85%']],
  ['r180', ['-rotate', '180']],
  ['r90', ['-rotate', '90']],
  ['r270', ['-rotate', '270']],
  ['bw', ['-lat', '35x35-6%']],
  ['r180u', ['-rotate', '180', '-resize', '160%']],
  ['r90u', ['-rotate', '90', '-resize', '160%']],
  ['r270u', ['-rotate', '270', '-resize', '160%']],
];

async function ocrPhoto(run: Lancer, f: string, tmp: string): Promise<string> {
  // nettoyage de la photo : orientation du téléphone, gris, taille utile ; puis essais de rotation si besoin
  let base = join(tmp, 'base.png');
  let prepped = false;
  try {
    await run(
      'convert',
      [
        f + '[0]',
        '-auto-orient',
        '-colorspace',
        'Gray',
        '-resize',
        '3000x3000>',
        '-resize',
        '1800x1800<',
        base,
      ],
      60000,
    );
    prepped = true;
  } catch {
    base = f;
  }
  let best = { text: await ocrImage(run, base), score: -1 };
  best.score = note(best.text);
  if (prepped && best.score < 10) {
    for (const [tag, args] of ESSAIS) {
      const out = join(tmp, tag + '.png');
      try {
        await run('convert', [base, ...args, out], 30000);
      } catch {
        continue;
      }
      const text = await ocrImage(run, out);
      const score = note(text);
      if (score > best.score) best = { text, score };
      if (best.score >= 14) break;
    }
  }
  return best.text;
}

/**
 * Lit un fichier par OCR : une photo, ou les 3 premières pages d'un PDF scanné.
 *
 * @param f chemin du fichier
 * @param temporaire dossier où créer les fichiers de travail (celui du système par défaut)
 */
export async function ocrFile(
  run: Lancer,
  f: string,
  temporaire: string = tmpdir(),
): Promise<string> {
  const tmp = await mkdtemp(join(temporaire, 'ocr-'));
  try {
    if (/\.pdf$/i.test(f)) {
      await run('pdftoppm', ['-r', '250', '-png', '-f', '1', '-l', '3', f, join(tmp, 'p')], 60000);
      let text = '';
      const images = (await readdir(tmp)).filter((n) => n.endsWith('.png')).sort();
      for (const im of images) text += (await ocrPhoto(run, join(tmp, im), tmp)) + '\n';
      return text;
    }
    return await ocrPhoto(run, f, tmp);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

/** Pages lues au plus dans un long document scanné (des statuts font rarement plus). */
export const PAGES_DOCUMENT = 20;

/**
 * Lit un long document de texte (des statuts) par OCR, page après page.
 *
 * `ocrFile` est fait pour les factures : il juge sa lecture au nombre de
 * montants et essaie neuf retouches quand il en trouve peu, ce qui prendrait
 * des minutes sur des pages de texte. Ici, une seule lecture par page.
 *
 * @param assez rend vrai dès que le texte lu suffit : les pages suivantes sont laissées
 */
export async function ocrDocument(
  run: Lancer,
  f: string,
  assez: (texte: string) => boolean,
  temporaire: string = tmpdir(),
): Promise<string> {
  const tmp = await mkdtemp(join(temporaire, 'ocr-'));
  const lire = (img: string): Promise<string> =>
    run('tesseract', [img, 'stdout', '-l', 'fra', '--psm', '4'], 60000).catch((erreur: unknown) => {
      if (programmeAbsent(erreur)) throw erreur;
      return '';
    });
  try {
    if (!/\.pdf$/i.test(f)) {
      const base = join(tmp, 'base.png');
      const propre = await run(
        'convert',
        [f + '[0]', '-auto-orient', '-colorspace', 'Gray', '-resize', '3000x3000>', base],
        60000,
      ).then(
        () => true,
        () => false,
      );
      return await lire(propre ? base : f);
    }
    await run(
      'pdftoppm',
      ['-r', '200', '-gray', '-png', '-f', '1', '-l', String(PAGES_DOCUMENT), f, join(tmp, 'p')],
      90000,
    );
    let texte = '';
    for (const im of (await readdir(tmp)).filter((n) => n.endsWith('.png')).sort()) {
      texte += (await lire(join(tmp, im))) + '\n';
      if (assez(texte)) break;
    }
    return texte;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export const MESSAGES_OCR = {
  /** Texte de la v1, sans le conseil propre à son installation. */
  absent: "La lecture des photos n'est pas installée sur le serveur",
  impossible: 'Lecture impossible',
} as const;

/** Vrai si l'erreur vient d'un programme absent du serveur. */
export const programmeAbsent = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'ENOENT';
