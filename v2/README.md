# Ma compta — version 2

Ce dossier contient la reconstruction de « Ma compta ». Tant que la bascule n'est pas faite,
**la version actuelle (v1) continue de tourner sans changement** : `server.js`, `public/` et le
`Dockerfile` à la racine du dépôt ne sont pas touchés, et rien de ce dossier n'est utilisé en
production.

## Où en est-on

| Étape | Contenu                                                                    | État    |
| ----- | -------------------------------------------------------------------------- | ------- |
| 1     | Fondations : monorepo, base de données, Docker, vérifications automatiques | faite   |
| 2     | Moteur comptable : tous les calculs de la v1, au centime près              | faite   |
| 3     | API : comptes, sociétés, fichiers, banque, lecture des justificatifs       | à faire |
| 4     | Écrans : les 12 onglets, utilisables sur téléphone                         | à faire |
| 5     | Migration des données de la v1, déploiement et bascule                     | à faire |

## Ce qu'il y a dans ce dossier

```
v2/
  packages/engine/     moteur comptable en TypeScript pur (ni web, ni base de données)
  apps/api/            API : NestJS, Prisma (PostgreSQL), Redis
  apps/web/            site : Next.js, Tailwind CSS, shadcn/ui
  docker-compose.yml   base, Redis, API et site, déployables par Coolify
  .env.example         la liste des variables d'environnement
```

Les vérifications automatiques sont dans `.github/workflows/v2.yml` (à la racine du dépôt).
Elles tournent à chaque pull request : types, lint, tests, puis construction et démarrage des
images Docker.

## Le moteur comptable (`packages/engine`)

C'est le cœur de l'application : tout ce que la v1 calculait dans le navigateur, réécrit en
TypeScript strict, sans aucune dépendance (ni web, ni base de données, ni bibliothèque).
L'API et le site s'en serviront tous les deux.

| Sujet                     | Fichiers de `src/`                                                    |
| ------------------------- | --------------------------------------------------------------------- |
| Nombres, dates, textes    | `nombres`, `dates`, `texte`, `listes` (tri, recherche, filtres)       |
| Plan de comptes 2026      | `pcg26`, `plan-comptable` (classement, propositions, apprentissage)   |
| Ventes et achats          | `totaux`, `ventes`, `encaissements`, `achats`, `stock`                |
| Banque                    | `banque`, `banque-import` (CSV, PDF), `rapprochement`                 |
| Justificatifs             | `lecture`, `xml` (factures électroniques), `justificatifs`            |
| TVA                       | `tva`                                                                 |
| Paie et social            | `paie`, `salaires`, `social`, `dsn`, `conventions`                    |
| Comptabilité              | `ecritures` (journal, grand livre, balance, FEC), `resultat`, `bilan` |
| Fin d'année               | `immobilisations`, `inventaire`, `fin-annee`, `comptes-annuels`       |
| Documents de la société   | `documents`, `societe`, `entreprise` (recherche par SIRET), `zip`     |
| Téléchargements           | `exports` (CSV), `pdf/` (factures, bulletins, liasse, plaquette…)     |
| Accueil                   | `accueil`                                                             |
| Ce qu'il faut enregistrer | `modifications`                                                       |

Trois principes :

- **Le moteur ne lit et n'écrit rien.** On lui donne le dossier d'une société (ses factures,
  sa banque, sa paie…), il rend des chiffres, des listes prêtes à afficher, ou la liste des
  modifications à enregistrer (`modifications`). C'est l'API qui lira et écrira dans la base.
- **Mêmes noms et mêmes résultats que la v1** partout où une fonction de la v1 existe, pour
  pouvoir comparer directement.
- **La date du jour, l'année et le trimestre sont toujours donnés en paramètre** : un même
  calcul donne toujours le même résultat.

### Comment la v2 est comparée à la v1

Les tests de `packages/engine/test/v1/` chargent les **vrais fichiers de la v1**
(`public/assets/*.js`) dans une page simulée, leur donnent des dossiers d'essai inventés,
puis exigent que la v2 rende exactement la même chose : les écritures, la TVA, le résultat, le
bilan, la liasse, les bulletins de paie, les amortissements, les écritures de fin d'année, mais
aussi les listes affichées, les messages, ce que chaque formulaire enregistre et le contenu des
PDF (les deux versions dessinent avec la même bibliothèque, et chaque trait est comparé).

Le bulletin de référence y est : **24 h à 12,31 € donnent un net de 233,03 €**
(`test/v1/bulletin-reference.spec.ts`).

```bash
cd v2
npm test -w @compta/engine
```

### Là où la v2 fait volontairement autrement que la v1

Ce sont des corrections de défauts de la v1, toutes couvertes par un test :

1. **Import d'une DSN** : un salarié présent deux fois dans le fichier est reconnu la seconde
   fois (la v1 pouvait créer deux fiches).
2. **Facture électronique dans un PDF** : un XML non compressé est relu avec ses accents.
3. **Lecture d'un XML** : aucune entité déclarée par le fichier n'est suivie (sécurité).
4. **Bulletin en PDF** : les anciens bulletins, enregistrés sous un autre format, s'ouvrent.
5. **Listes** : « Effacer » remet tout de suite l'ordre d'origine.
6. **Import de ventes** : un nouveau client n'est créé qu'une fois (la v1 pouvait le créer deux
   fois pendant le même import).
7. **Enregistrer une vente ou une fiche de salarié** : l'avertissement (stock insuffisant,
   salaire sous le SMIC) est rendu à part du message de réussite, pour que l'écran puisse
   montrer les deux (en v1 le second effaçait le premier).
8. **Fiche d'un salarié** : un type de contrat venu d'une DSN et absent de la liste (par
   exemple « Mandataire social ») est gardé. La v1 affichait « CDI » et l'enregistrait à la
   place.
9. **Écriture de fin d'année de type inconnu** : elle est affichée. La v1 bloquait tout l'écran.

Les limites d'inscription suivront la consigne (5 inscriptions par heure et par adresse IP) à
l'étape 3 : la v1 comptait sur 15 minutes.

## Les règles du projet

- **La v1 est la référence.** Chaque calcul de la v2 doit donner le même résultat que la v1, au
  centime près, sur les mêmes données. Les tests du moteur exécutent le code de la v1
  (`public/assets/`) et comparent.
- **Aucun taux, seuil ou numéro de ligne fiscal inventé** : ils viennent de la v1. Toute valeur
  légale ajoutée cite sa source officielle en commentaire.
- **Montants** : des décimaux exacts dans la base (`Decimal`), jamais de flottants. Le moteur,
  lui, calcule comme la v1 (mêmes opérations, même arrondi `r2`) : c'est ce qui garantit les
  mêmes centimes, y compris sur les demi-centimes. Un nombre va vers la base par
  `versDecimal` (`apps/api/src/prisma/decimal.ts`), jamais directement.
- **Les identifiants de la v1 sont gardés** : les numéros de pièce du journal en dépendent.
- **Dates** : du texte `AAAA-MM-JJ`, comme en v1 (une date lue sur un justificatif peut être
  incomplète).
- **Secrets** : jamais dans le dépôt, seulement dans les variables d'environnement.
- **Données d'essai** : toujours inventées (le dépôt est public).

## Travailler sur la v2

Il faut Node.js 22 et, pour les tests de l'API, PostgreSQL 16 et Redis 7 (par exemple avec
Docker).

```bash
cd v2
npm ci                      # installe les paquets
npm run db:generate         # prépare l'accès à la base (client Prisma)
```

Lancer la base et Redis en local, puis dire à l'API où ils sont :

```bash
cp .env.example .env        # puis choisis POSTGRES_PASSWORD dans .env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
export DATABASE_URL="postgresql://compta:TON_MOT_DE_PASSE@localhost:5432/compta"
export REDIS_URL="redis://localhost:6379"
npm run db:deploy           # crée les tables
```

Les commandes de tous les jours :

| Commande            | Ce qu'elle fait                                                        |
| ------------------- | ---------------------------------------------------------------------- |
| `npm run typecheck` | vérifie les types (TypeScript strict)                                  |
| `npm run lint`      | vérifie le style et les erreurs courantes                              |
| `npm test`          | lance tous les tests (ceux de l'API ont besoin de la base et de Redis) |
| `npm run verifier`  | mise en forme, types, lint et tests d'un coup                          |
| `npm run dev:api`   | lance l'API sur http://localhost:3001                                  |
| `npm run dev:web`   | lance le site sur http://localhost:3000                                |
| `npm run build`     | construit le moteur, l'API et le site                                  |
| `npm run format`    | remet le code en forme                                                 |

Les tests de l'API ne salissent pas la base : ils créent un schéma PostgreSQL à part, y
appliquent les migrations, et le suppriment à la fin.

### Changer la base de données

1. Modifier `apps/api/prisma/schema.prisma`.
2. `npm run db:migrate -- --name ce_qui_change` crée la migration dans
   `apps/api/prisma/migrations/`.
3. Un test vérifie que les migrations donnent exactement le schéma : une migration oubliée fait
   échouer les vérifications.

## Tout lancer avec Docker

```bash
cd v2
cp .env.example .env        # puis choisis POSTGRES_PASSWORD dans .env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Le site répond sur http://localhost:3000 et l'API sur http://localhost:3001/health. Au
démarrage, l'API met elle-même la base à jour.

Le déploiement sur Coolify et la bascule depuis la v1 seront décrits pas à pas à l'étape 5.
