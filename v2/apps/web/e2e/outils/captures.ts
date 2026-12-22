import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';

/**
 * Où la visite range ses captures d'écran (hors du dépôt). GitHub Actions les
 * garde à chaque passage, sous le nom « ecrans » : on peut ainsi voir les
 * écrans sans rien installer.
 */
export const DOSSIER_CAPTURES = path.join(__dirname, '..', '..', 'captures');

/** Les trois parties de la visite, dans l'ordre de la page d'index. */
const PARTIES = {
  ordinateur: 'Sur ordinateur',
  fenetres: 'Les fenêtres de saisie',
  telephone: 'Sur téléphone',
  'fenetres-telephone': 'Les fenêtres de saisie sur téléphone',
} as const;

export type PartieVisite = keyof typeof PARTIES;

interface Capture {
  partie: PartieVisite;
  fichier: string;
  titre: string;
}

const prises: Capture[] = [];

/** Vide le dossier des captures avant une nouvelle visite. */
export async function viderCaptures(): Promise<void> {
  prises.length = 0;
  await rm(DOSSIER_CAPTURES, { recursive: true, force: true });
  for (const partie of Object.keys(PARTIES)) {
    await mkdir(path.join(DOSSIER_CAPTURES, partie), { recursive: true });
  }
}

/**
 * Enregistre l'écran dans `partie`, sous `nom` (sans extension), avec son
 * titre pour la page d'index. Par défaut la page entière ; avec `fenetre`,
 * seulement ce qui est visible (une fenêtre ouverte par-dessus).
 */
export async function photographier(
  page: Page,
  partie: PartieVisite,
  nom: string,
  titre: string,
  fenetre = false,
): Promise<void> {
  // les polices du site sont chargées avant la photo
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const fichier = `${partie}/${nom}.png`;
  await page.screenshot({
    path: path.join(DOSSIER_CAPTURES, fichier),
    fullPage: !fenetre,
    animations: 'disabled',
  });
  prises.push({ partie, fichier, titre });
}

const html = (texte: string): string =>
  texte.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Écrit `index.html` : toutes les captures sur une page, à ouvrir dans le navigateur. */
export async function ecrireIndex(date: string): Promise<void> {
  const partie = (cle: PartieVisite): string =>
    `<h2 id="${cle}">${html(PARTIES[cle])}</h2>\n<div class="grille ${cle}">\n` +
    prises
      .filter((c) => c.partie === cle)
      .map(
        (c) =>
          `<figure><figcaption>${html(c.titre)}</figcaption>` +
          `<a href="${html(c.fichier)}"><img loading="lazy" src="${html(c.fichier)}" alt="${html(c.titre)}"></a></figure>`,
      )
      .join('\n') +
    '\n</div>';
  const page = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ma compta v2 · les écrans</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:1320px;padding:24px;color:#0d0d0d;background:#f4f4f2}
h1{font-size:30px;margin:0 0 8px}
h2{font-size:22px;margin:40px 0 12px;padding-top:12px;border-top:2px solid #0d0d0d}
p{max-width:820px;margin:0 0 10px}
nav a{margin-right:18px;color:inherit;font-weight:600}
.grille{display:grid;gap:28px;grid-template-columns:1fr}
.grille.telephone,.grille.fenetres-telephone{grid-template-columns:repeat(auto-fill,minmax(300px,390px));align-items:start}
figure{margin:0}
figcaption{font-weight:600;margin-bottom:6px}
img{display:block;width:100%;height:auto;border:1px solid #cfcfca;background:#fff}
</style>
</head>
<body>
<h1>Ma compta v2 · les écrans</h1>
<p>Captures prises le ${html(date)} par la visite automatique (<code>v2/apps/web/e2e/visite.spec.ts</code>), dans un vrai navigateur, sur le site et l'API construits comme pour l'installation.</p>
<p>La société, ses clients, sa salariée et ses chiffres sont inventés. Clique sur une image pour la voir en grand.</p>
<nav>${(Object.keys(PARTIES) as PartieVisite[])
    .map((cle) => `<a href="#${cle}">${html(PARTIES[cle])}</a>`)
    .join('')}</nav>
${(Object.keys(PARTIES) as PartieVisite[]).map(partie).join('\n')}
</body>
</html>
`;
  await writeFile(path.join(DOSSIER_CAPTURES, 'index.html'), page, 'utf8');
}
