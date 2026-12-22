// Lance le site comme dans son image Docker : le serveur autonome que
// `next build` prépare dans .next/standalone, avec ses fichiers statiques
// copiés à côté (ce que fait aussi apps/web/Dockerfile). Les parcours
// vérifient ainsi exactement ce qui sera installé.
//
// Lancé par Playwright (apps/web/playwright.config.ts), après `npm run build`.
import { cp, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const autonome = path.join(web, '.next', 'standalone', 'apps', 'web');
const serveur = path.join(autonome, 'server.js');

try {
  await stat(serveur);
} catch {
  process.stderr.write(
    'Le site n’est pas construit : lance d’abord « npm run build » depuis le dossier v2.\n',
  );
  process.exit(1);
}

await cp(path.join(web, '.next', 'static'), path.join(autonome, '.next', 'static'), {
  recursive: true,
});
await cp(path.join(web, 'public'), path.join(autonome, 'public'), { recursive: true });

await import(pathToFileURL(serveur).href);
