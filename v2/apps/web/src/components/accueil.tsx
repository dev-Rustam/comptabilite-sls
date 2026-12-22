import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const ETAPES = [
  {
    titre: 'Fondations',
    texte: 'Le socle technique, la base de données et les tests automatiques.',
  },
  { titre: 'Moteur comptable', texte: 'Tous les calculs de la version actuelle, au centime près.' },
  { titre: 'API', texte: 'Les comptes, les sociétés, les fichiers et la banque.' },
  { titre: 'Écrans', texte: 'Tous les onglets, utilisables aussi sur téléphone.' },
  { titre: 'Migration et bascule', texte: 'La reprise de tes données, puis le passage à la v2.' },
] as const;

/** Page provisoire : les vrais écrans arrivent à l'étape 4. */
export function Accueil() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-8 px-5 py-10">
      <header className="bg-accent rounded-3xl p-8">
        <p className="text-sm font-semibold">Ma compta · version 2</p>
        <h1 className="font-display mt-2 text-4xl leading-tight font-bold sm:text-5xl">
          La nouvelle version est en construction
        </h1>
        <p className="mt-4 max-w-xl text-base">
          Ta comptabilité continue de fonctionner comme avant. Cette page sera remplacée par les
          écrans de la nouvelle version.
        </p>
      </header>
      <ol className="grid gap-4 sm:grid-cols-2">
        {ETAPES.map((etape, i) => (
          <li key={etape.titre}>
            <Card className="h-full">
              <CardHeader>
                <CardDescription>Étape {i + 1}</CardDescription>
                <CardTitle>{etape.titre}</CardTitle>
              </CardHeader>
              <CardContent>{etape.texte}</CardContent>
            </Card>
          </li>
        ))}
      </ol>
    </main>
  );
}
