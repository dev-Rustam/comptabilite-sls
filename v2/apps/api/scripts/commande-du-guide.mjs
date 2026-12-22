// Affiche un bloc de commandes du guide v2/BASCULE.md.
//
// GitHub Actions s'en sert (à travers jouer-le-guide.sh) pour taper exactement les
// commandes que le guide donne à copier : si le guide change, c'est la nouvelle
// commande qui est essayée.
//
//   node apps/api/scripts/commande-du-guide.mjs reperes
//
// Dans le guide, chaque bloc est précédé d'un repère invisible : <!-- commandes : nom -->
import { readFileSync } from 'node:fs';

const nom = process.argv[2] ?? '';
const guide = readFileSync(new URL('../../../BASCULE.md', import.meta.url), 'utf8');
const morceaux = guide.split(`<!-- commandes : ${nom} -->`);
const bloc = morceaux.length === 2 ? /^\s*```bash\n([\s\S]*?)\n\s*```/.exec(morceaux[1]) : null;
if (!nom || !bloc) {
  process.stderr.write(
    `Bloc de commandes « ${nom} » introuvable (ou en double) dans BASCULE.md.\n`,
  );
  process.exit(1);
}
// dans une liste numérotée, le bloc est décalé vers la droite : on retire ce décalage
const lignes = bloc[1].split('\n');
const retrait = Math.min(
  ...lignes.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length),
);
process.stdout.write(lignes.map((l) => l.slice(retrait)).join('\n') + '\n');
