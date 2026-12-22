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
| 3     | API : comptes, sociétés, fichiers, banque, lecture des justificatifs       | faite   |
| 4     | Écrans : les 12 onglets, utilisables sur téléphone                         | à faire |
| 5     | Migration des données de la v1, déploiement et bascule                     | à faire |

## Ce qu'il y a dans ce dossier

```
v2/
  packages/engine/     moteur comptable en TypeScript pur (ni web, ni base de données)
  apps/api/            API : NestJS, Prisma (PostgreSQL), Redis et BullMQ (tâches de fond)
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

## L'API (`apps/api`)

L'API est le seul programme qui touche à la base de données et aux fichiers. Elle vérifie les
droits **à chaque requête**, range les données de chaque société, fait les calculs avec le
moteur et lance les tâches de fond. Le site (étape 4) ne fera que lui parler.

### Ce qu'elle sait faire

| Sujet                      | Adresses                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Connexion                  | `/auth/connexion`, `/auth/code` (double authentification), `/auth/inscription`, `/auth/deconnexion`, `/auth/reglages`           |
| Mon compte                 | `/moi`, `/securite` (double authentification, mot de passe, « déconnecter tous mes autres appareils »)                          |
| Comptes et sociétés        | `/comptes`, `/societes`, `/securite/journal` (réservés aux super administrateurs, sauf la liste de ses propres sociétés)        |
| Données d'une société      | `/societes/:id/dossier`, `…/modifications`, `…/donnees/:liste`, `…/reglages/:reglage`, `…/version`                              |
| Fichiers                   | `/societes/:id/fichiers` (dépôt), `/fichiers/:id` (lecture)                                                                     |
| Calculs et téléchargements | `…/calculs/:nom` (TVA, résultat, bilan, journal…), `…/exports/:document` (PDF ou CSV), factures, devis et bulletins en PDF      |
| Justificatifs              | `…/justificatifs` (lecture au dépôt), `…/relire`, `…/ocr/:fichier`, `…/ia/lire`, `…/banque/releve` (relevé PDF), `…/rapprocher` |
| Banque Qonto               | `…/qonto` (état), `…/qonto/synchroniser`                                                                                        |
| Fiche d'entreprise         | `/entreprise?q=` (recherche par SIRET sur recherche-entreprises.api.gouv.fr)                                                    |
| Surveillance               | `/health`                                                                                                                       |

Toutes les données d'une société passent par `/societes/:id/…` : c'est là que l'accès est
vérifié.

### Les contrôles faits à chaque requête

Dans cet ordre, pour chaque requête (`src/commun/garde.ts`) :

1. pas plus de 900 requêtes par minute et par adresse ;
2. une session valide (sauf connexion, création de compte et surveillance) : le jeton est relu
   dans la base à chaque fois, donc une session fermée ou révoquée est refusée tout de suite ;
3. l'en-tête `X-Compta: 1` sur toute écriture (protection CSRF) ;
4. le rôle, pour ce qui est réservé aux super administrateurs ;
5. la société demandée : il faut y avoir accès, sinon « Tu n'as pas accès à cette société »
   (même réponse si la société n'existe pas : on ne peut pas deviner lesquelles existent) ;
6. pas d'écriture pour un compte en lecture seule.

Et aussi :

- **Mots de passe** en argon2id. Un mot de passe de la v1 (scrypt) est accepté tel quel, puis
  converti à la première connexion réussie. Contrôle de robustesse à chaque choix de mot de
  passe.
- **Limites** tenues dans Redis : 10 essais ratés par adresse et 20 par compte sur 15 minutes,
  une pause à chaque essai raté, 5 créations de compte par heure et par adresse. L'adresse
  retenue est la dernière de `X-Forwarded-For`, celle qu'ajoute le proxy de Coolify.
- **Double authentification** (TOTP et dix codes de secours), proposée seulement avec
  `COMPTA_2FA=1`.
- **Fichiers** : contenu vérifié par sa signature, rangement hors du site (`/data`), chaque
  fichier appartient à une société, images et XML servis en bac à sable, Word et Excel en
  téléchargement. Un fichier d'une autre société est « introuvable », comme s'il n'existait pas.
- **Journal** des connexions et des actions sensibles, lu par les super administrateurs, gardé
  12 mois.
- **Entrées** toutes vérifiées (zod), envois limités à 512 Ko (20 Mo pour un fichier).

`test/acces.spec.ts` relit la liste des adresses **dans le serveur lui-même** et les essaie
toutes : sans connexion, sans l'en-tête anti-CSRF, avec un compte d'une autre société, avec un
compte en lecture seule. Une adresse ajoutée sans être rangée dans ce test le fait échouer.

### Les tâches de fond

Elles passent par BullMQ, dans Redis, et tournent dans le même programme que l'API :

| File            | Ce qu'elle fait                                                                   |
| --------------- | --------------------------------------------------------------------------------- |
| `lecture`       | lit les justificatifs : texte des PDF, factures électroniques, OCR, IA en secours |
| `rapprochement` | rattache factures et paiements après chaque écriture, et toutes les heures        |
| `qonto`         | synchronise la banque toutes les 30 minutes (société principale)                  |
| `entretien`     | chaque jour, efface les sessions expirées et le journal de plus de 12 mois        |

À l'arrêt du serveur, la tâche en cours va au bout avant que la base ne soit fermée.

La lecture par OCR a besoin de `tesseract` (français et anglais), `pdftoppm` et ImageMagick :
ils sont dans l'image Docker de l'API. L'IA (facultative, payante à l'usage) passe par le kit
officiel d'Anthropic avec la clé `ANTHROPIC_API_KEY`.

### Comment l'API est comparée à la v1

Comme pour le moteur, les tests chargent le **vrai `server.js`** de la v1 et comparent, sur des
données inventées :

- le contrôle des fichiers (chaque extension, chaque contenu) ;
- l'OCR : mêmes commandes, dans le même ordre, et même texte retenu ;
- la demande envoyée à l'IA : même consigne, mêmes documents, même réponse comprise ;
- le rapprochement des factures et des paiements ;
- la synchronisation Qonto : 60 scénarios (comptes, opérations, TVA, pièces jointes, factures
  fournisseurs, pannes) donnent le même dossier, le même bilan et les mêmes fichiers ;
- la recherche d'une entreprise par SIRET, les messages d'erreur, les règles des comptes.

### Là où l'API fait volontairement autrement que la v1

1. **Créations de compte** : 5 par heure et par adresse, comme le demande la consigne (la v1
   comptait 5 sur 15 minutes). Le plafond général de 60 comptes en 15 minutes est gardé.
2. **Mot de passe** : deux règles de plus qu'en v1 (pas un mot de ton nom ou de ta société, au
   moins 5 caractères différents).
3. **Administrateur principal** : son mot de passe (`COMPTA_PASSWORD`) est rangé haché dans la
   base, et réappliqué quand la variable change (toutes ses sessions sont alors fermées).
4. **En-tête anti-CSRF** demandé aussi pour se connecter et pour créer un compte.
5. **Fichiers** : la v1 ne vérifiait pas à qui appartenait le fichier pour l'OCR et l'IA ; la
   v2 le vérifie partout. Leur adresse devient `/fichiers/<nom>`.
6. **Lecture des PDF** : faite sur le serveur (la v1 la faisait dans le navigateur), dans un
   fil à part limité en temps et en mémoire : un PDF piégé ne bloque pas le serveur.
7. **IA** : la phrase sur l'activité de la société (propre à la société principale) n'est
   envoyée que pour elle ; la réponse peut être plus longue (4096 jetons au lieu de 600) ;
   messages en français quand l'IA refuse, coupe sa réponse ou ne répond pas.
8. **Anciens justificatifs** : relus en une seule tâche de fond, l'un après l'autre ; l'écran
   n'attend plus.
9. **Écritures** : une modification peut dire sur quelle version du dossier elle se base ; si
   quelqu'un d'autre a écrit entre-temps, elle est refusée (« conflict ») au lieu d'écraser.
   Le caractère nul, que PostgreSQL ne garde pas, est retiré des textes.
10. **Date du jour** : toujours celle de Paris (la v1 prenait celle de l'ordinateur de la
    personne).
11. **Qonto** : un fichier venu de Qonto passe le même contrôle de contenu qu'un fichier
    déposé (un contenu inconnu est refusé, une mauvaise étiquette est corrigée) ; pas plus de
    50 Mo ; lien en HTTPS seulement, et la clé Qonto n'est jamais envoyée ailleurs que chez
    Qonto ; attente de 2 minutes au plus quand Qonto demande de ralentir ; message en français
    quand Qonto ne répond pas ; première synchronisation dès le démarrage.
12. **Égalités parfaites** au rapprochement (deux paiements du même jour et du même montant) :
    la v2 prend le premier dans l'ordre des identifiants, la v1 le premier dans l'ordre de
    saisie.
13. **Journal de sécurité** : effacé au bout de 12 mois (recommandation de la CNIL sur la
    journalisation : entre six mois et un an).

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
cp .env.example .env        # puis remplis POSTGRES_PASSWORD, AUTH_SECRET et COMPTA_PASSWORD
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
export DATABASE_URL="postgresql://compta:TON_MOT_DE_PASSE@localhost:5432/compta"
export REDIS_URL="redis://localhost:6379"
export AUTH_SECRET="$(openssl rand -base64 32)"
export COMPTA_PASSWORD="un mot de passe d'au moins 10 caractères"
npm run db:deploy           # crée les tables
```

Pour lire les photos et les scans, l'API se sert de Tesseract, Poppler et ImageMagick. Ils
sont dans son image Docker ; sans conteneur, sur Debian ou Ubuntu :

```bash
sudo apt-get install tesseract-ocr tesseract-ocr-fra tesseract-ocr-eng poppler-utils imagemagick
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
cp .env.example .env        # puis remplis POSTGRES_PASSWORD, AUTH_SECRET et COMPTA_PASSWORD
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Le site répond sur http://localhost:3000 et l'API sur http://localhost:3001/health. Au
démarrage, l'API met elle-même la base à jour, puis crée la société principale et
l'administrateur principal (identifiant laissé vide, mot de passe `COMPTA_PASSWORD`).

Pour vérifier d'un coup qu'une API lancée marche de bout en bout (connexion, lecture d'une
facture en PDF, calcul de TVA, journal en PDF) :

```bash
cd v2/apps/api
COMPTA_PASSWORD="le mot de passe de l'administrateur" node scripts/essai-api.mjs
```

GitHub Actions lance ce même essai dans l'image Docker, avec en plus la lecture d'une photo par
OCR.

Le déploiement sur Coolify et la bascule depuis la v1 seront décrits pas à pas à l'étape 5.
