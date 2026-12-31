# Ma compta — version 2

Ce dossier contient la reconstruction de « Ma compta ». Tant que la bascule n'est pas faite,
**la version actuelle (v1) continue de tourner sans changement** : `server.js`, `public/` et le
`Dockerfile` à la racine du dépôt ne sont pas touchés, et rien de ce dossier n'est utilisé en
production.

## Où en est-on

| Étape | Contenu                                                                    | État  |
| ----- | -------------------------------------------------------------------------- | ----- |
| 1     | Fondations : monorepo, base de données, Docker, vérifications automatiques | faite |
| 2     | Moteur comptable : tous les calculs de la v1, au centime près              | faite |
| 3     | API : comptes, sociétés, fichiers, banque, lecture des justificatifs       | faite |
| 4     | Écrans : les 12 onglets, utilisables sur téléphone                         | faite |
| 5     | Migration des données de la v1, déploiement et bascule                     | faite |

Le code des cinq étapes est écrit et vérifié. **La bascule elle-même reste à faire, par toi,
quand tu le décides** : le guide [BASCULE.md](BASCULE.md) t'y emmène pas à pas.

## Ce qu'il y a dans ce dossier

```
v2/
  packages/engine/     moteur comptable en TypeScript pur (ni web, ni base de données)
  apps/api/            API : NestJS, Prisma (PostgreSQL), Redis et BullMQ (tâches de fond)
  apps/web/            site : Next.js, Tailwind CSS, shadcn/ui, Auth.js, Recharts
  apps/web/e2e/        parcours de bout en bout, joués dans un vrai navigateur (Playwright)
  docker-compose.yml   base (et sa copie quotidienne), Redis, API et site, déployables par Coolify
  .env.example         la liste des variables d'environnement
  BASCULE.md           le guide pas à pas : adresse de test, reprise des données, bascule, retour
```

Les vérifications automatiques sont dans `.github/workflows/v2.yml` (à la racine du dépôt).
Elles tournent à chaque pull request : types, lint, tests, parcours dans un vrai navigateur,
puis construction et démarrage des images Docker, et répétition complète de la bascule depuis
la v1.

## Le moteur comptable (`packages/engine`)

C'est le cœur de l'application : tout ce que la v1 calculait dans le navigateur, réécrit en
TypeScript strict, sans aucune dépendance (ni web, ni base de données, ni bibliothèque).
L'API et le site s'en servent tous les deux.

| Sujet                     | Fichiers de `src/`                                                    |
| ------------------------- | --------------------------------------------------------------------- |
| Nombres, dates, textes    | `nombres`, `dates`, `texte`, `listes` (tri, recherche, filtres)       |
| Plan de comptes 2026      | `pcg26`, `plan-comptable` (classement, propositions, apprentissage)   |
| Ventes et achats          | `totaux`, `ventes`, `encaissements`, `achats`, `stock`                |
| Articles des factures     | `lecture-articles` (les lire), `articles` (les ranger dans le stock)  |
| Banque                    | `banque`, `banque-import` (CSV, PDF), `rapprochement`                 |
| Justificatifs             | `lecture`, `xml` (factures électroniques), `justificatifs`            |
| TVA                       | `tva`                                                                 |
| Ventilation et suivi      | `ventilation` (plusieurs comptes par document), `tva-achats`, `suivi` |
| Paie et social            | `paie`, `salaires`, `social`, `dsn`, `conventions`                    |
| Comptabilité              | `ecritures` (journal, grand livre, balance, FEC), `resultat`, `bilan` |
| Fin d'année               | `immobilisations`, `inventaire`, `fin-annee`, `comptes-annuels`       |
| Documents de la société   | `documents`, `societe`, `entreprise` (recherche par SIRET), `zip`     |
| Téléchargements           | `exports` (CSV), `pdf/` (factures, bulletins, liasse, plaquette…)     |
| Situation                 | `banque-bis`, `tva-proposee`, `situation` (la compta sans documents)  |
| Accueil                   | `accueil`, `cashflow` (le camembert du mois)                          |
| Support                   | `support` (horaires, états, réponse automatique)                      |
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
   fois (la v1 pouvait créer deux fiches). Un salarié qui n'a pas encore de numéro de Sécurité
   sociale a sa propre fiche (la v1 le versait dans celle de la personne d'avant, ou le sautait),
   et importer de nouveau la même DSN remet chacun à sa place. Le matricule et le taux accident du
   travail sont ceux de la DSN quand elle les donne : un matricule déjà enregistré n'est remplacé
   que par un administrateur, et une DSN plus ancienne ne change pas les taux enregistrés.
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
10. **Numéro d'une facture lue** : un mot ou une date n'est plus pris pour un numéro. La v1 lisait
    souvent « Date » ou « Client » : deux factures du même modèle avaient alors le même numéro, et
    la seconde était refusée à l'import. Sans numéro sûr, il reste vide.
11. **Facture électronique dans une autre monnaie que l'euro** : ses montants ne sont plus pris
    pour des euros (la v1 enregistrait 1 200 USD comme 1 200 €, sans rien dire). Aucun taux de
    change n'est deviné.
    - **Justificatif** : les montants restent vides, et le document est « À réviser » avec un
      message qui donne la monnaie, le total écrit sur la facture, et demande les montants en euros.
      Déposé depuis un paiement, il prend le montant payé en euros et reste à vérifier.
    - **Import de ventes** : la facture n'est créée qu'une fois son HT et sa TVA tapés en euros,
      dans un encadré affiché après l'import. Si tu quittes la page avant, il faut refaire l'import.
    - Un justificatif enregistré par la v1 avec de mauvais montants n'est pas corrigé tout seul :
      « Relire » vide ses montants et les redemande en euros. Une vente se corrige avec « Modifier ».
12. **Facture de vente payée en partie** : l'accueil, les clients, les relances et la trésorerie
    comptent ce qui reste à payer (la v1 comptait toujours la facture entière). Sans paiement
    partiel, les montants sont ceux de la v1, au centime près.
13. **Supprimer une facture ou un achat** enlève aussi son justificatif, et ses opérations de banque
    redeviennent à classer. La v1 laissait l'opération sur « Facture supprimée » ; « Changer » et
    « Ventiler » étaient alors refusés par le serveur (erreur 400).
14. **Marge d'un produit vendu sans coût d'achat connu** : l'écran Stock demande le coût et ne
    compte pas ce produit dans la marge totale. La v1 comptait tout son prix de vente en marge.
15. **Avoir reçu d'un fournisseur** : la v1 le prenait pour une facture. Une dépense du même montant
    pouvait lui être rattachée, et sa TVA était annoncée « à déduire ». La v2 le reconnaît et le
    compte en moins. Sans avoir, les nombres sont ceux de la v1, au centime près. La consigne de
    lecture par l'IA a une phrase de plus, pour qu'elle distingue un avoir d'une facture.
16. **TVA d'un paiement qui ne se récupère pas en entier** : avec sa facture, la v1 déduisait toute la TVA
    d'un billet de train, d'une nuit d'hôtel ou d'un plein. La v2 ne déduit rien sur le transport de
    personnes et l'hébergement, et 80 % sur le carburant (100 % si la société règle ses véhicules sur
    « utilitaires » dans Banque › Règles) ; le reste va dans la charge. Les sources sont en tête de
    `tva-proposee.ts`. La TVA tapée dans « Ventiler » passe avant la règle. Un test vérifie que c'est le
    seul écart avec la v1 : elle donne les mêmes nombres avec des factures qui ne portent que la part
    permise. **Achats et notes de frais** (`tva-achats.ts`) : la même règle s'applique quand la fiche est
    créée ou change de compte. Un achat repris de la v1 garde sa TVA ; l'onglet Achats propose de la
    corriger. Un avoir ne rend que la part de TVA que sa facture avait déduite.
17. **Deux catégories du même compte** (« Voyages et déplacements » et « Péages et parking », « Électricité
    et énergie » et « Carburant ») : la v2 garde celle qui est choisie, la v1 enregistrait toujours la
    même. Le compte ne change pas.

## L'API (`apps/api`)

L'API est le seul programme qui touche à la base de données et aux fichiers. Elle vérifie les
droits **à chaque requête**, range les données de chaque société, fait les calculs avec le
moteur et lance les tâches de fond. Le site ne fait que lui parler.

### Ce qu'elle sait faire

| Sujet                      | Adresses                                                                                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connexion                  | `/auth/connexion`, `/auth/code` (double authentification), `/auth/inscription`, `/auth/deconnexion`, `/auth/voir-comme`, `/auth/reglages`                                                                                  |
| Mon compte                 | `/moi`, `/securite` (double authentification, mot de passe, « déconnecter tous mes autres appareils »)                                                                                                                     |
| Comptes et sociétés        | `/comptes`, `/societes`, `/securite/journal` (réservés aux super administrateurs, sauf la liste de ses propres sociétés)                                                                                                   |
| Tableau de bord            | `/administration` (chiffres), `…/recherche`, `…/comptes/:id`, `…/comptes/:id/blocage`, `…/comptes/:id/code`, `…/societes/:id`, `…/invitations`, `…/equipe` (super administrateurs, et leur équipe pour les gestes confiés) |
| Comptable et clients       | `/cabinet` (ses clients), `…/clients`, `…/clients/:id/etat`, `…/clients/:id/acces/:compte` (autorisations, blocage), `…/invitations` ; `/invitation` pour la personne invitée                                              |
| Équipes                    | `/cabinet/equipe`, `…/invitations`, `…/:compte` (collaborateurs du comptable) ; `/societes/:id/sous-comptes`, `…/invitations`, `…/:compte` (gens de l'entreprise d'un client)                                              |
| Support                    | `/support` (ses questions), `…/conversations`, `…/fichiers`, `…/direct` ; `/administration/support` (toutes, pour qui répond), `…/:id`, `…/:id/messages`, `…/direct`, `…/reglages`                                         |
| Données d'une société      | `/societes/:id/dossier`, `…/modifications`, `…/donnees/:liste`, `…/reglages/:reglage`, `…/version`, `…/historique/:liste/:id`                                                                                              |
| Écran simple d'un client   | `/societes/:id/espace` (sa TVA, ses factures à encaisser, ses tickets, ses bulletins)                                                                                                                                      |
| Fichiers                   | `/societes/:id/fichiers` (dépôt), `/fichiers/:id` (lecture)                                                                                                                                                                |
| Calculs et téléchargements | `…/calculs/:nom` (TVA, résultat, bilan, journal…), `…/exports/:document` (PDF ou CSV), factures, devis et bulletins en PDF                                                                                                 |
| Situation                  | `…/situation/reprise` (de Banque à Banque bis), `…/situation/exports/:document`, `…/situation/liste?mois=` ; `/administration/comptes/:id/situation` (l'ouvrir)                                                            |
| Justificatifs              | `…/justificatifs` (lecture au dépôt), `…/relire`, `…/ocr/:fichier`, `…/ia/lire`, `…/banque/releve` (relevé PDF), `…/rapprocher`                                                                                            |
| Articles d'une facture     | `…/articles/lire` (les lit et les rend, sans rien enregistrer)                                                                                                                                                             |
| Banque Qonto               | `…/qonto` (état), `…/qonto/synchroniser`, `…/qonto/cle` (ajouter, retirer), `…/qonto/tester`                                                                                                                               |
| Fiche d'entreprise         | `/entreprise?q=` (recherche par SIRET sur recherche-entreprises.api.gouv.fr)                                                                                                                                               |
| Surveillance               | `/health`                                                                                                                                                                                                                  |

Toutes les données d'une société passent par `/societes/:id/…` : c'est là que l'accès est
vérifié.

### Les contrôles faits à chaque requête

Dans cet ordre, pour chaque requête (`src/commun/garde.ts`) :

1. pas plus de 900 requêtes par minute et par adresse ;
2. une session valide (sauf connexion, création de compte, liens temporaires et surveillance) : le jeton est relu
   dans la base à chaque fois, donc une session fermée ou révoquée est refusée tout de suite ;
3. l'en-tête `X-Compta: 1` sur toute écriture (protection CSRF) ;
4. aucune écriture pendant « Voir comme », et rien d'autre que sa propre sécurité tant que le code à la
   connexion, quand il est obligatoire, n'est pas installé ;
5. le rôle, pour ce qui est réservé aux super administrateurs (et à leur équipe), aux administrateurs
   ou aux comptables ;
6. la société demandée : il faut y avoir accès, sinon « Tu n'as pas accès à cette société »
   (même réponse si la société n'existe pas : on ne peut pas deviner lesquelles existent) ;
7. pas d'écriture pour un compte en lecture seule, sauf un message au support ;
8. la rubrique demandée, pour un compte limité (client, sous-compte, collaborateur) : elle doit être
   ouverte à voir, ou à faire (voir « Ce qu'un client peut ouvrir » et « Les équipes ») ;
9. l'onglet Situation : fermé, ses adresses sont refusées ; en « Situation seule », toutes les autres le
   sont (voir « La situation »).

Et aussi :

- **Mots de passe** en argon2id. Un mot de passe de la v1 (scrypt) est accepté tel quel, puis
  converti à la première connexion réussie. Contrôle de robustesse à chaque choix de mot de
  passe.
- **Limites** tenues dans Redis : 10 essais ratés par adresse et 20 par compte sur 15 minutes,
  une pause à chaque essai raté, 5 créations de compte par heure et par adresse. L'adresse
  retenue est la dernière de `X-Forwarded-For`, celle qu'ajoute le proxy de Coolify.
- **Double authentification** (TOTP et dix codes de secours), seulement avec `COMPTA_2FA=1` :
  obligatoire pour les super administrateurs, leur équipe, les comptables et leurs collaborateurs,
  proposée aux clients.
- **Fichiers** : contenu vérifié par sa signature, rangement hors du site (`/data`), chaque
  fichier appartient à une société, images et XML servis en bac à sable, Word et Excel en
  téléchargement. Un fichier d'une autre société est « introuvable », comme s'il n'existait pas.
- **Journal** des connexions et des actions sensibles, lu par les super administrateurs, gardé
  12 mois.
- **Entrées** toutes vérifiées (zod), envois limités à 512 Ko (20 Mo pour un fichier).

`test/acces.spec.ts` relit la liste des adresses **dans le serveur lui-même** et les essaie
toutes : sans connexion, sans l'en-tête anti-CSRF, avec un compte d'une autre société, avec un
compte en lecture seule, avec l'administrateur test, avec un client à qui tout est fermé, puis une
rubrique à la fois, avec l'équipe du super administrateur, avec chaque mode de la Situation, puis
pendant « Voir comme ». Une adresse ajoutée sans être rangée dans ce test le fait échouer.

### Les tâches de fond

Elles passent par BullMQ, dans Redis, et tournent dans le même programme que l'API :

| File            | Ce qu'elle fait                                                                             |
| --------------- | ------------------------------------------------------------------------------------------- |
| `lecture`       | lit les justificatifs : texte des PDF, factures électroniques, OCR, IA en secours           |
| `rapprochement` | rattache factures et paiements après chaque écriture, et toutes les heures                  |
| `qonto`         | synchronise la banque de chaque société reliée, toutes les 30 minutes                       |
| `entretien`     | chaque jour, efface les sessions expirées, les liens finis et le journal de plus de 12 mois |
| `courrier`      | prévient par mail quand un message du support n'est pas lu au bout de deux minutes          |

À l'arrêt du serveur, la tâche en cours va au bout avant que la base ne soit fermée.

La lecture par OCR a besoin de `tesseract` (français et anglais), `pdftoppm` et ImageMagick :
ils sont dans l'image Docker de l'API. L'IA (facultative, payante à l'usage) passe par le kit
officiel d'Anthropic avec la clé `ANTHROPIC_API_KEY`.

### Comment l'API est comparée à la v1

Comme pour le moteur, les tests chargent le **vrai `server.js`** de la v1 et comparent, sur des
données inventées :

- le contrôle des fichiers (chaque extension, chaque contenu) ;
- l'OCR : mêmes commandes, dans le même ordre, et même texte retenu ;
- la demande envoyée à l'IA : même consigne (à la phrase sur les avoirs près), mêmes documents, même réponse comprise ;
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
   base, et réappliqué quand la variable change (toutes ses sessions sont alors fermées, et il
   redevient super admin s'il ne l'était plus).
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
    quand Qonto ne répond pas ; première synchronisation dès le démarrage. Chaque société a sa
    clé (la v1 n'en avait qu'une, pour la société principale) : voir « Société, page par page ».
12. **Égalités parfaites** au rapprochement (deux paiements du même jour et du même montant) :
    la v2 prend le premier dans l'ordre des identifiants, la v1 le premier dans l'ordre de
    saisie.
13. **Journal de sécurité** : effacé au bout de 12 mois (recommandation de la CNIL sur la
    journalisation : entre six mois et un an).
14. **Facture UBL avec la TVA dans deux monnaies** : le montant lu est celui de la monnaie de la
    facture. La v1 lisait toujours le premier écrit, parfois dans la mauvaise monnaie. Si aucun
    n'est dans la monnaie de la facture, le premier est gardé, comme en v1.
15. **Facture fournisseur Qonto dans une autre monnaie que l'euro** : ses montants ne sont plus pris
    pour des euros. Reliée dans Qonto à une seule opération, qui ne paie qu'elle, elle prend le
    montant payé, en euros, et reste à vérifier. Sinon, ses montants sont à taper en euros, comme
    pour une facture électronique déposée à la main (moteur, n° 11). Les synchronisations suivantes
    n'effacent pas les euros tapés. Une facture déjà enregistrée en euros par erreur est redemandée
    quand Qonto la renvoie : si elle change dans Qonto, ou en relisant tout (`?full=1`, sans bouton
    sur le site) ; si tu l'avais corrigée à la main, tes montants sont gardés, à vérifier une fois. Un
    achat déjà créé à partir d'elle reste à corriger à la main.

## Le site (`apps/web`)

Ce sont les écrans : la connexion, la création de compte et les 12 onglets de la v1 (Accueil,
Ventes, Achats et imports, Stock, Banque, Justificatifs, Social, Documents, TVA, Résultat,
Comptabilité, Société), avec les mêmes mots, les mêmes couleurs et les mêmes chiffres.

- **Chaque onglet a son adresse** : `/s/<société>/<onglet>`. On peut donc garder un onglet en
  favori ou revenir en arrière. Choisir une autre société l'ouvre dans un nouvel onglet du
  navigateur, comme en v1.
- **Les écrans calculent avec le moteur**, dans le navigateur, sur le dossier que l'API leur
  donne : c'est immédiat, comme en v1, et ce sont exactement les mêmes calculs que ceux de l'API.
  Ce qui est enregistré (et les PDF, les archives zip, la lecture des justificatifs) passe
  toujours par l'API.
- **Sur téléphone** (moins de 600 px de large), chaque liste devient une suite de fiches où
  chaque valeur garde son titre, les onglets défilent sous le doigt et rien ne dépasse en
  largeur.
- **Partout** : tri en cliquant sur un titre de colonne, recherche sans accents ni majuscules,
  filtre « montant minimum / maximum » sur la colonne choisie (`src/components/liste.tsx`).

### L'argent du mois et les montants cachés (nouveau, absent de la v1)

**Le camembert** ouvre l'accueil. Le cercle entier est l'argent du mois : ce que la société avait en banque
au 1er, plus ce qui est rentré depuis. C'est une vue de trésorerie : on compte l'argent quand il sort de
la banque, toutes taxes comprises.

| Couleur                            | Ce qu'elle compte                                                                                               | Estimé d'ici la fin du mois                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Rouge, **charges fixes**           | salaires, cotisations, loyers, énergie, assurances, téléphone, abonnements, honoraires, emprunts, impôts et TVA | dépense par dépense                            |
| Orange, **charges flexibles**      | carburant, déplacements, hôtels, repas, entretien, publicité, fournitures, notes de frais, autres dépenses      | sur le total : la médiane des six mois d'avant |
| Noir, **stock et investissements** | achats de marchandises, immobilisations ; la part n'existe que les mois où il y en a                            | rien                                           |
| Gris, **à classer**                | les paiements sans compte dans Banque                                                                           | rien                                           |
| Vert, **surplus**                  | ce qui reste ; s'il n'y en a pas, l'écran dit combien il manque                                                 |                                                |

- **L'estimation d'une charge fixe** est la médiane des six mois d'avant (moins si la banque est plus
  récente). Une charge payée tous les trois mois ou une fois par an est retrouvée le mois où elle revient.
  Les salaires viennent des bulletins du mois dès qu'ils sont tous faits, et la TVA d'un trimestre est
  comptée le mois qui le suit, comme dans la trésorerie de l'onglet Résultat.
- **Hors du cercle** : les virements entre ses comptes, l'argent rendu à un client et les comptes
  d'associés (leur montant est dit sous le camembert). Ce que les clients doivent et les factures
  fournisseurs pas encore payées ne sont pas comptés.
- **Une dépense dans la mauvaise couleur** passe de rouge à orange, ou l'inverse, dans le détail. Le choix
  est gardé dans la fiche de la société (`couleurs`) ; il faut pouvoir modifier la banque.
- **L'électricité et le carburant** ont le même compte (6061) : le libellé du paiement les sépare.
- **Un mois passé** montre ce qui s'est vraiment passé, sans estimation.
- **Les salaires y sont** : il faut voir la paie, la banque, les ventes et les achats pour que le camembert
  s'affiche.

**Les montants cachés.** L'accueil, simple ou complet, arrive toujours avec ses montants remplacés par
« •••• € » et ses graphiques cachés : un montant caché n'est pas dans la page. Un bouton affiche ou masque
tout, un œil sur chaque bloc n'en montre qu'un. Rien n'est retenu : à la visite suivante, tout est de
nouveau caché. Les autres onglets ne changent pas.

### Les boîtes de documents et la ventilation (nouveau, absent de la v1)

Ventes, Achats, Banque et Justificatifs ont un menu à gauche, et chacun de leurs documents a sa
page : `/s/<société>/ventes/facture/<id>`, `…/achats/achat/<id>`, `…/justificatifs/piece/<id>`.

- **La page d'un document** (`src/components/boite/`) : le PDF ou la photo à gauche, dessiné dans
  la page ; à droite les informations, la **ventilation** (un ou plusieurs comptes), l'aperçu des
  écritures comptables, une note et l'historique (qui a fait quoi, et quand).
- **La ventilation est remplie d'avance** avec le compte déjà choisi, ou celui que le moteur
  propose. Une ventilation dont le total ne tombe pas juste est refusée, par l'écran et par l'API.
  Tant qu'on ne ventile rien, **tous les calculs restent ceux de la v1, au centime près** (sauf les
  différences voulues, listées dans « Le moteur comptable »).
- **Les états** (à réviser, prêt, à valider, archivé) servent à s'organiser : ils ne changent
  aucun calcul. Un document archivé reste compté dans la comptabilité et dans la TVA.
- **La TVA d'une dépense** : sur un train, un hôtel ou un plein, la page du paiement ou de l'achat montre la
  TVA de la facture, ce qui en est déduit et pourquoi, avec « Tout récupérer » et « Suivre la règle » pour
  décider autrement. Dans la fiche d'un achat, on tape les montants de la facture ; « TVA à déduire » suit
  la règle tant qu'on n'y touche pas. Réparti sur plusieurs comptes, un achat garde la TVA choisie.
- **Banque** : les transactions se classent sur place, avec « Ventiler » sur chaque ligne ; les
  relevés sont résumés par mois ; une règle (« si le libellé contient… ») propose un compte.

### La fiche de paie complète (nouveau, absent de la v1)

- **Sur le bulletin** : numéro du bulletin, adresse, matricule, statut, date d'ancienneté, congés
  acquis, pris et restants, cumuls de l'année (brut, net payé, net imposable, heures). Les calculs
  du bulletin restent ceux de la v1. L'identité du salarié est gardée avec chaque bulletin : un
  ancien bulletin garde l'adresse de l'époque.
- **Numéro, congés et cumuls** se recalculent d'après les bulletins enregistrés
  (`packages/engine/src/suivi-paie.ts`) ; rien n'est stocké en double. Pour un salarié déjà payé
  ailleurs, la partie « Avant ce logiciel » de sa fiche donne les valeurs de départ.
- **Congés** : 2,5 jours ouvrables par mois (Code du travail, L3141-3), modifiables sur chaque
  bulletin ; la période part du 1er juin, ou du 1er avril avec une caisse de congés (R3141-4).
  Avec une caisse (bâtiment), le compteur est seulement indicatif.
- **Champs définitifs** : matricule, date d'entrée, date de naissance et n° de Sécurité sociale ne
  changent plus une fois remplis. L'API le vérifie (403 `definitif`) ; seul un super
  administrateur corrige une faute de frappe.
- **Matricule** : son modèle (`EMP000`, ou le numéro seul) se choisit dans Société › Paie.
- **Virement du salaire** : s'il n'est pas retrouvé tout seul, « Chercher le virement » propose les
  paiements du même montant ou au nom du salarié. On peut en relier plusieurs ; l'écart est
  affiché.

### Société, page par page, et un Qonto par société (nouveau, absent de la v1)

- **Sept pages** : Infos, Bilan et liasse, Comptes bancaires, Connexions, Paie, Facturation, Utilisateurs et
  sécurité. Chacune n'enregistre que ses champs. Un relevé s'importe aussi depuis Comptes
  bancaires.
- **Connexions** : chaque société saisit sa propre clé API Qonto. Elle est essayée auprès de Qonto
  avant d'être enregistrée ; la première synchronisation part aussitôt. On peut la tester, la
  changer ou la retirer (les opérations déjà reçues restent).
- **La clé est chiffrée** dans la base (AES-256-GCM, avec une clé dérivée d'`AUTH_SECRET` et propre
  à la société) et l'API ne la rend jamais : elle dit seulement quelle organisation est reliée. Si
  `AUTH_SECRET` change, la clé est à remettre, et l'écran le dit.
- **Garde-fous** : pas de clé pour un compte en lecture seule ; 10 essais par quart d'heure ; une
  organisation Qonto n'est reliée qu'à une société ; ajouts, refus et retraits sont dans le
  journal de sécurité.
- **La société principale** peut garder `QONTO_LOGIN` et `QONTO_SECRET_KEY` dans les variables
  d'environnement ; une clé saisie dans l'écran passe devant.

### Société › Bilan et liasse (nouveau, absent de la v1)

Une seule page pour tout ce que la liasse demande et que la comptabilité ne donne pas toute seule.
Elle dit ce qui est rempli, d'où ça vient (lu, calculé, tapé) et ce qui manque ; chaque point ouvre
la fenêtre qui le complète.

- **Les statuts** (PDF, photo ou scan) : forme, capital, nombre de parts, associés, date de clôture
  (`packages/engine/src/statuts.ts`). Le texte du PDF d'abord ; puis l'IA si elle est réglée et
  qu'il manque quelque chose ; puis l'OCR pour un scan (20 pages au plus, une lecture par page).
- **Le bilan de départ** (`packages/engine/src/depart.ts`), au choix : le **FEC** (lu dans le
  navigateur, jamais envoyé au serveur ; il donne aussi ce que devait chaque client et ce qui était
  dû à chaque fournisseur), la **liasse** en PDF (tableau 2033-A, ancien formulaire ou millésime
  2026), « Ma société vient d'être créée », ou les montants à la main.
- **Rien n'est enregistré sans accord** : `POST /societes/:id/dossier-fiscal/lire` rend ce qui a été
  lu, l'écran le montre avec l'ancienne valeur, et c'est la personne qui enregistre. Le document est
  alors aussi rangé dans Documents (sauf le FEC).
- **Le capital ne se tape qu'une fois** : il est repris sur les factures (« SAS au capital de… ») et
  dans le bilan de départ, dans les deux sens.
- **Société créée dans l'année** : le capital attendu sur le compte est « à verser » (456) au départ
  et se solde avec l'opération de banque ; il n'est donc pas compté deux fois.
- **Les apports des associés** (`packages/engine/src/apports.ts`) : parts, argent et biens de chacun,
  comparés au capital, dans la fiche d'un associé, dans la liste des associés et dans « Taper les
  montants ».
  - L'**argent** (numéraire) est attendu en banque.
  - Un **bien** (nature : véhicule, matériel…) est une fiche d'immobilisation qui porte la clé de
    l'associé (`apporteur`). Pour une société créée dans l'année, il entre à sa date d'apport par une
    écriture au compte 2… en face du 45611, sans passer par la banque, et s'amortit sur sa valeur
    d'apport ; dans la liasse, c'est une augmentation de l'année (2033-C).
  - Un **stock** apporté est le stock de départ des fiches produits : la page le vérifie.
  - Société plus ancienne : les apports sont déjà dans son bilan de départ, aucun montant ne change.
  - Pas couverts : la prime d'apport et l'augmentation de capital en cours de route.
- **Limites** : régime simplifié seulement (une liasse au réel normal est refusée, avec le conseil
  de déposer le FEC) ; les exercices vont du 1er janvier au 31 décembre, et la page prévient si les
  statuts disent autre chose.
- **Les calculs de la v1 ne changent pas** : les nouveaux champs (`capitalNonVerse`, `nouvelle`,
  `tiers`, `apporteur`, et le réglage `fiscal`) sont vides pour un dossier repris de la v1.

### La liasse complète, tableau par tableau (nouveau, absent de la v1)

Société › Bilan et liasse a deux côtés : **Ce qu'il faut remplir**, avec quelques questions, et
**Ta liasse**, les sept tableaux 2033-A à 2033-G du millésime 2026. Le téléchargement PDF ou CSV
donne ces sept tableaux ; Comptabilité › Bilan montre les mêmes.

- **Le calcul** (`packages/engine/src/liasse.ts`) part du même bilan et du même compte de résultat
  que la v1 : même résultat avant impôt, même écart de bilan (comparés à la v1 dans
  `test/liasse.spec.ts`). Chaque case garde son montant, son détail et d'où elle vient.
- **Les questions** (`liasse-questions.ts`) : amendes, dépenses personnelles, dons, taxe sur les
  voitures, voitures de tourisme, pertes à reporter, sociétés détenues… Elles n'apparaissent que si
  le dossier les rend utiles. Quand les comptes donnent un indice, une réponse est **proposée** ; elle
  ne compte qu'une fois acceptée. Les textes de loi sont cités en commentaire à côté de chaque règle.
- **Corriger une case** : un clic sur un montant montre le calcul et permet de le remplacer, ou de
  revenir au montant calculé. Un total ne se corrige pas : ce sont ses cases qui se corrigent. Un
  avertissement apparaît si une correction déséquilibre le bilan.
- **Repris des documents** : la dernière liasse (2033-C et 2033-D) et le FEC donnent aussi les
  immobilisations par nature, et les pertes à reporter, quand leurs totaux tombent juste.
- **Ce qui diffère de Comptabilité › Résultat** : l'impôt tient compte des réponses et des pertes à
  reporter (la v1 fait une estimation sans elles ; l'écran le dit quand les deux diffèrent), et
  les montants sont en euros entiers, l'arrondi étant réparti pour que l'actif égale le passif.
- **Limites** : la liasse est préparée, pas envoyée ; les régimes particuliers (taxation au tonnage,
  zones exonérées, report en arrière…) se remplissent à la main, case par case.

### Les comptes clients et fournisseurs (nouveau, absent de la v1)

Ventes › **Comptes clients** et Achats › **Comptes fournisseurs** : pour chacun, ce qui restait au
1er janvier, ce qui a été facturé, ce qui a été payé et ce qui reste dû. Un clic ouvre le compte,
ligne par ligne. C'est le détail par client et par fournisseur que demande l'article L123-19 du code
de commerce (pas de compensation entre ce qu'on doit et ce qu'on nous doit).

- **Mêmes écritures que le bilan** (`packages/engine/src/comptes-tiers.ts` et `tiers.ts`) : la somme
  des comptes est celle des comptes 41 et 40, et un test le vérifie sur tous les jeux d'essai.
- **Soldes de départ** : qui devait quoi au bilan d'ouverture. Le FEC les remplit tout seul, sinon ils
  se tapent, sans pouvoir dépasser le total du bilan.
- **Une facture d'avant payée maintenant** : si le montant et le nom correspondent, le logiciel
  propose de solder le compte. C'est la personne qui dit oui ou non ; le paiement ne compte alors
  plus une seconde fois en ventes ou en charges.
- **Paiement sans nom** (classé en 411 ou 401) : le nom se choisit, et il est gardé dans la nouvelle
  colonne `tiers` de la table `banque`.
- **Le bilan ne change que si le détail de départ existe** : clients, avances clients, fournisseurs et
  avances fournisseurs sont alors comptés compte par compte. Sans ce détail (toujours le cas d'un
  dossier repris de la v1), le calcul est celui de la v1, au centime près.

### La situation : Banque bis et Comptabilité bis (nouveau, absent de la v1)

Pour un comptable qui travaille sur papier : les factures restent dans le classeur, il tape ou importe les
paiements, les ventile, et le bilan sort. L'onglet **Situation** a deux pages.

**Qui le voit.** Personne au départ. Le super admin l'ouvre sur le profil d'un comptable, pour tous ses
dossiers :

| Choix                 | Ce que voit le comptable                                        |
| --------------------- | --------------------------------------------------------------- |
| **Fermée**            | rien de plus qu'avant                                           |
| **Situation en plus** | ses onglets, et Situation                                       |
| **Situation seule**   | Situation et Société, rien d'autre : l'API refuse tout le reste |

Ses clients et ses collaborateurs ne le voient jamais. Les administrateurs l'ont toujours, pour l'essayer.

**Banque bis** se remplit de trois façons : la saisie au clavier (date, nom, montant, Entrée, ligne
suivante), un relevé CSV ou PDF, et les opérations déjà dans Banque ou chez Qonto. À la première
ouverture, Banque est reprise avec son classement ; ensuite, seulement avec « Récupérer les opérations ».
Banque et Banque bis ne se changent jamais l'une l'autre.

- **La TVA compte sans document.** Chaque paiement est présumé avoir sa facture en papier.
- **Le logiciel propose, le comptable décide.** Le compte, le taux et la part récupérée viennent, dans
  l'ordre : de son dernier choix pour ce nom, de ses règles, du nom de l'enseigne, puis du compte. Chaque
  règle de TVA de `tva-proposee.ts` cite sa source (code général des impôts, BOFiP) : pas de TVA récupérée
  sur le transport de personnes et l'hôtel, 80 % sur le carburant, aucune sur un loyer sans option…
- **Quatre états** : validée, sûr, à vérifier, inconnu (compte d'attente 471). Une ligne pas encore validée
  compte avec sa proposition, et Comptabilité bis dit combien il en reste.
- **Valider vite** : toutes les lignes sûres, ou toutes celles du même nom. « Ventiler » partage une ligne
  entre plusieurs comptes ou plusieurs taux, et montre ses écritures.
- **Les numéros de pièce**, à recopier sur le papier : `BQ-2026-0001` pour la banque, `CA-2026-0001` pour la
  caisse. L'API les donne dans la transaction qui enregistre la ligne (table `compteurs_bis`) : un numéro
  ne change plus et n'est jamais redonné, même si sa ligne est retirée. Le comptable peut taper le sien ; il
  est prévenu s'il existe déjà. C'est ce numéro qui sort dans le journal, le grand livre et le FEC.
- **Le papier** : « papier manquant », la liste d'un mois à imprimer, et « Joindre » si on a quand même le
  document.

**Comptabilité bis** sort les mêmes documents que Comptabilité, FEC et liasse compris. `dossierSituation`
fabrique un dossier dont la banque est Banque bis ; tous les calculs habituels passent ensuite dessus, sans
copie des règles. S'y ajoutent la TVA de la période taux par taux et le stock compté à la main. Les fichiers
s'appellent `situation-…`, sauf le FEC, dont le nom est imposé.

- **Une ligne, une pièce** : la charge ou la vente, sa TVA, et la banque (512) ou la caisse (530), à la date
  du paiement. Les factures du dossier n'y sont pas : leurs paiements y sont déjà.
- **En commun avec Comptabilité** : la société, le bilan de départ, les immobilisations, la paie, les
  écritures de fin d'année et les réponses de la liasse.
- **Salaires et cotisations** : avec des bulletins de paie dans l'année, leur paiement solde la dette ; sans
  bulletin, il devient la charge.

**« Passer au dossier complet »** copie Banque bis dans Banque, le jour où le client se met aux documents
scannés. Une opération déjà classée dans Banque ne change pas, et les lignes de caisse restent.

Limites : les sociétés qui clôturent le 31 décembre, et la liasse du régime simplifié, comme le reste du
logiciel.

### Ce qui ne concorde pas, élément par élément (nouveau, absent de la v1)

- **Justificatifs › À vérifier** : chaque ligne ouvre une fenêtre qui dit ce qui ne va pas, quoi
  faire, et montre les éléments concernés avec le bouton qui les corrige (joindre la facture,
  classer, chercher le paiement, relancer…). La liste se met à jour après chaque correction.
- **Les nombres restent ceux de la v1**, aux avoirs près : `checks` rend toujours la même chose ;
  `controlesDetailles` (`packages/engine/src/rapprochement.ts`) y ajoute les éléments, et
  `packages/engine/src/controles.ts` les textes.
- **Paiements et encaissements** (`packages/engine/src/liens-paiements.ts` pour les achats,
  `reglements-ventes.ts` pour les ventes) : on peut relier
  plusieurs lignes de banque à un achat ou à une facture de vente ; l'écart est affiché. Un acompte
  ne rend pas la facture payée : il doit manquer au plus l'écart accepté par la v1 (0,2 %, 1 € au
  plus).
- **Une opération en double** ne se supprime que si elle vient d'un relevé et n'est reliée à rien.
  Deux opérations Qonto identiques sont deux vrais paiements.
- La v1 compte aussi, dans « marquées payées sans encaissement », les factures payées ensemble par
  un seul virement. Le nombre est gardé, mais la fenêtre dit qu'elles sont en règle.

### Une facture d'achat payée en plusieurs fois (nouveau, absent de la v1)

- **Total exact : tout seul.** À la lecture d'une facture, et à chaque nouvelle opération de banque,
  2 à 4 paiements au nom du fournisseur qui font exactement le total sont reliés ensemble
  (`packages/engine/src/paiements-facture.ts`). Rien au moindre doute : deux groupes possibles, ou
  des paiements classés dans des comptes différents. La période (120 jours avant, 180 après) est
  celle des ventes payées en plusieurs fois dans la v1.
- **Total différent : proposé.** Même pour 0,03 €, c'est à toi de confirmer. « Chercher le
  paiement » montre les groupes qui s'en approchent, l'écart, et le paiement qui « complète le
  total ».
- **Qonto** : quand plusieurs opérations y sont rapprochées d'une même facture, elles sont toutes
  reliées (la v1 ne gardait que la première).
- **La comptabilité** : la facture garde son montant et devient un achat relié à chaque paiement. La
  charge et la TVA comptent une seule fois, et le reste dû se lit au compte 401. Avec un seul
  paiement du bon montant, rien ne change par rapport à la v1.
- **Facture jointe depuis un paiement plus petit** : si son total est sûr (PDF, facture électronique,
  montant corrigé à la main), il est gardé et l'écran dit ce qui manque. Sinon, comme en v1, le
  montant payé fait foi.
- **Un paiement décoché à la main ne revient pas tout seul** : ton choix est retenu (champ `ecartes`
  de la facture et de l'achat) jusqu'à ce que tu le recoches.
- **Supprimer un achat** enlève aussi son justificatif et remet ses paiements à classer, au lieu de
  les laisser sur « Achat supprimé ». Supprimer un justificatif seul ne supprime pas l'achat.

### Une facture de vente et ses paiements (nouveau, absent de la v1)

- **Depuis la facture** : le bloc « Paiement » montre le total, ce qui est arrivé en banque et ce qui
  reste à payer, avec les virements reliés. « Relier un paiement » les fait choisir ; les plus
  probables sont en haut, avec la raison (même montant, nom du client, n° de la facture). « Payée
  sans virement » sert aux espèces ou à un autre compte.
- **Depuis le compte client** : l'état de chaque facture, et la facture que paie chaque virement. Un
  virement peut en payer plusieurs : elles sont servies par date, et le surplus est affiché.
- **« Paiements à relier »** (Ventes › Comptes clients) : les virements qui ressemblent au paiement
  d'une facture, sans certitude. C'est la personne qui dit oui ou non.
- **Tout seul, quand c'est sûr** (`packages/engine/src/rapprochement-ventes.ts`) : même montant au
  centime avec le numéro de la facture ou le nom du client, puis la règle de la v1, puis le solde
  exact d'une facture déjà payée en partie.
- **Un lien retiré ne revient pas** : le virement est noté dans `ecartes`, sur la facture.
- **Supprimer une facture** enlève son justificatif ; son virement reste en banque, à reclasser. Elle
  peut être rajoutée avec le même numéro, et retrouve alors son virement. Une opération restée sur
  « Facture supprimée » redevient à classer à l'ouverture de la société.

### Les articles des factures dans le stock (nouveau, absent de la v1)

Une facture importée n'avait que son total : rien n'arrivait dans le stock. Maintenant, le
logiciel lit ses articles (nom, référence, quantité, montant) et propose de les ranger.

**Rien n'est enregistré avant la vérification.** Une fenêtre montre chaque article et ce que le
logiciel propose :

- **un produit déjà en stock** : la quantité sort du stock ;
- **un nouveau produit** : il est créé avec sa référence et son prix de vente ;
- **déjà vendu** (case à cocher) : la vente et sa marge sont gardées, le stock ne bouge pas. C'est
  ce qui est proposé quand le stock n'en a pas assez : il ne devient pas négatif tout seul ;
- **pas un article** (pose, transport, remise) : la ligne reste sur la facture, sans toucher au
  stock.

Pour un achat, les articles entrent en stock avec leur coût. Le transport et la douane s'ajoutent
à ce coût ; l'outillage et les prestations en sont retirés.

Où le trouver :

- **Ventes** et **Achats** : une carte apparaît après l'ajout d'une facture ;
- **Stock** : la même carte reprend toutes les anciennes factures, sans les rajouter. « Aucune ne
  concerne le stock » les écarte d'un coup ;
- **la page d'une facture ou d'un achat** : le bloc « Articles et stock » montre où va chaque
  ligne, et permet de changer ;
- **la page d'un produit** (clic sur son nom dans Stock) : toutes ses ventes, avec la date, le
  client, la quantité, le prix et la marge, puis ses entrées.

Ce qu'il faut savoir :

- **le total d'une facture ne change jamais** : si les articles n'en font pas le compte, une ligne
  « Reste de la facture, sans détail » garde la différence ;
- **la lecture n'est pas parfaite** : exacte sur une facture électronique, bonne sur un PDF net,
  moins sûre sur une photo. L'IA, si elle est réglée, n'est appelée que quand le total lu n'est pas
  celui de la facture ;
- **un doute donne « nouveau produit »** : « Vanne 93 °C » n'est pas prise pour « Vanne 68 °C ».
  Le choix fait une fois est repris pour les factures suivantes ;
- **un achat arrive après des ventes « déjà vendu »** : l'onglet Stock demande s'il faut les
  retirer du stock, sinon il compterait des articles déjà partis ;
- **une facture en dollars** : ses lignes sont réparties sur le montant en euros déjà enregistré ;
- la marge est calculée au coût moyen d'aujourd'hui, comme en v1.

### Une facture reçue sans paiement : avoir ou note de frais (nouveau, absent de la v1)

**Justificatifs › À vérifier › « factures reçues sans paiement »** dit d'abord si le document est une
facture ou un **avoir**. Il est reconnu au type de la facture électronique, à son titre (« Facture
d'avoir », « Avoir n° … », « Annulation de la facture … »), à son numéro (AV…) ou à un montant
négatif. « Ce n'est pas un avoir » et « C'est un avoir » corrigent une erreur de lecture.

**Un avoir** (`packages/engine/src/avoirs.ts`) se règle de deux façons. Le logiciel en conseille une,
mais rien n'est enregistré sans un clic :

- **l'argent est revenu** : les virements reçus du même montant ou au nom du fournisseur sont
  proposés. Un virement déjà classé en vente n'est jamais conseillé sur son seul montant ;
- **il annule une facture** : celle qu'il cite, ou une facture du même fournisseur. Si aucune des
  deux n'était dans les achats, elles s'annulent sans écriture. Sinon l'avoir devient un achat en
  moins : il baisse la charge, la TVA déduite et ce qui reste à payer. Si la facture était déjà payée,
  il reste « Remboursement attendu ».

La TVA déduite baisse à la date de l'avoir. Le client doit « atténuer le montant de cette
déduction » de la taxe de la note d'avoir
([BOI-TVA-DED-40-10-20, § 80](https://bofip.impots.gouv.fr/bofip/1100-PGP.html/identifiant=BOI-TVA-DED-40-10-20-20170405)) ;
la date retenue est notre choix, cette page n'en donne pas.

**Une note de frais** (`packages/engine/src/notes-frais.ts`) : la facture a été payée par un salarié,
le gérant ou un associé. « Créer une note de frais » propose les noms connus : salariés de l'onglet
Social, dirigeant et associés de l'onglet Société, ou une autre personne. **Social › Notes de frais**
montre ensuite ce que la société doit à chacun, ses notes, et les virements qui le remboursent. Un
virement peut rembourser plusieurs notes.

- La dépense est comptée une fois, à la date de la note. Le remboursement n'est pas une charge.
- La dette va au compte de la personne : **4286** pour un salarié, **455** (compte courant) pour un
  associé, **468** pour un gérant non associé ou une autre personne. Les intitulés sont ceux du plan
  comptable ; le choix de ces comptes est le nôtre, **à confirmer avec le comptable**.
- La TVA n'est reprise que si la facture est au nom de la société : les factures déductibles sont
  celles « régulièrement délivrées à l'entreprise par ses fournisseurs »
  ([BOI-TVA-DED-40-10-10, § 40](https://bofip.impots.gouv.fr/bofip/1111-PGP.html)). La case est cochée
  d'avance si le nom, le SIREN ou le SIRET de la société se lit sur le document. Même à son
  nom, un train, un hôtel ou un plein ne se récupère pas en entier : « TVA à déduire » suit la règle de
  `tva-proposee.ts`, et la personne est toujours remboursée de tout ce qu'elle a payé (hôtel :
  [BOI-TVA-DED-50-20-30-20, § 10](https://bofip.impots.gouv.fr/bofip/1430-PGP.html)).
- **Trajet en voiture** (`packages/engine/src/trajets.ts`) : une note sans facture, égale à la distance
  × l'indemnité par kilomètre, au compte 6251. L'indemnité est toujours **tapée** : le logiciel n'en
  propose aucune, car le barème officiel dépend de la puissance du véhicule et de la distance de
  l'année ([BOI-BAREME-000001](https://bofip.impots.gouv.fr/bofip/2185-PGP.html), lien affiché dans la
  fenêtre). Le trajet suivant reprend l'indemnité et le véhicule du dernier.

**La note de frais en PDF, par personne** (`packages/engine/src/feuille-frais.ts`,
`packages/engine/src/pdf/note-frais.ts`) : « Note de frais en PDF », dans Social › Notes de frais, ouvre
une feuille à imprimer et à signer.

- On choisit les dépenses : celles à rembourser, celles d'un mois, toutes, ou cochées à la main.
- Elles sont rangées en quatre tableaux (déplacement, repas, hébergement, autres) d'après le
  fournisseur, le libellé et le compte. Le tableau et la quantité se changent ; ce choix est gardé avec
  la note. Il ne change aucun montant.
- Poste, véhicule, objet, départ et retour se tapent dans la fenêtre et ne sont pas enregistrés. Un champ
  vide n'est pas imprimé.
- Le logo, la couleur et la police sont ceux de Ventes › Modèle de facture. L'aperçu est le PDF lui-même.
- Le total est la somme des notes enregistrées : rien n'est recalculé.

**Un lien de 24 heures pour les salariés** (`packages/engine/src/depot-lien.ts`,
`apps/api/src/depots/`) : « Créer un lien de 24 h », dans Justificatifs, donne une adresse et un code
à scanner. Un salarié en déplacement l'ouvre sur son téléphone, sans compte : il envoie la photo du
ticket, tape le montant, et dit qui a payé.

- **Carte de la société** : le justificatif cherche son paiement en banque, comme les autres. Si le
  ticket est illisible, le montant tapé et le jour de l'envoi servent à le chercher.
- **Son argent** : aucun paiement de la banque n'est cherché. Une note de frais est proposée dans
  Justificatifs › À vérifier et dans Social › Notes de frais. Rien n'est compté ni dû tant qu'elle
  n'est pas validée.
- **Ce que le lien permet** : déposer, rien d'autre. La page ne montre que le nom de la société, et le
  nom de la personne si le lien est pour elle. Un lien reçoit 50 justificatifs au plus.
- **Sécurité** : le jeton (256 bits) est après le « # » de l'adresse, donc dans aucun journal de
  serveur ; la base n'en garde que l'empreinte SHA-256. Un lien faux, expiré ou arrêté donne la même
  réponse, et 20 essais ratés bloquent l'adresse un quart d'heure. Les fichiers passent les mêmes
  contrôles que les autres. Les liens éteints sont effacés après 30 jours.

### Qui est relié à quoi (nouveau, absent de la v1)

Le moteur (`packages/engine/src/connexions.ts`) lit les liens posés par les autres écrans. Il
n'enregistre rien et ne change aucun calcul.

- **« Relié à »**, en haut de la page de chaque facture, achat, justificatif et opération de banque :
  la chaîne du document (justificatif → achat → paiement → stock → comptabilité et TVA). Chaque étape
  s'ouvre d'un clic, et ce qui manque est en rouge. Elle est la même vue de n'importe lequel de ses
  documents.
- **La page d'une opération de banque** est nouvelle (`/banque/operation/…`) : sa facture à côté de son
  compte, sa ventilation, sa note et son historique. On l'ouvre en cliquant sur son libellé.
- **Accueil › Schéma des connexions** : les parties du logiciel et neuf traits entre elles. Chaque trait
  dit combien d'éléments restent à relier ; un clic les montre. Sur téléphone, le dessin devient une
  liste.
- **Ce qui est compté** : l'année choisie en haut de la page. Un document sans date est toujours montré,
  et ce qui manque dans les autres années est annoncé. Pour les factures, les dépenses, les achats et
  les opérations à classer, les règles sont celles de Justificatifs › À vérifier.
- **Le total en haut** compte chaque lien une seule fois : une facture déposée et son achat attendent le
  même paiement.
- « En attente » n'est pas une erreur : un achat de moins de 30 jours, ou une vente pas encore due.

### Le modèle de facture (nouveau, absent de la v1)

Dans **Ventes › Modèle de facture**, chaque société choisit l'allure de ses factures et de ses devis :

- **Importer une facture** (PDF ou photo) : `lib/client/facture-importee.ts` la lit dans le navigateur, puis
  le moteur (`packages/engine/src/modele-lecture.ts`) propose un modèle : couleur, police, bandeau, place des
  blocs, titres des colonnes, phrases. Un cadre se pose sur le logo pour le découper. Le fichier n'est pas
  envoyé. Une photo ne donne que ses couleurs et son logo.
- **Créer mon modèle** : une page simple ou un des quatre exemples, puis tous les réglages.
- **Garder la présentation actuelle** : celle de la v1, inchangée.

À droite des réglages, l'aperçu est le vrai PDF : le même dessin
(`packages/engine/src/pdf/facture-modele.ts`) sert au navigateur et à l'API. Un clic sur une partie de la
facture ouvre son réglage.

Les cinq phrases (conditions de paiement, IBAN, pénalités de retard, escompte, message de fin) sont demandées une
par une à la création, puis gardent un bouton activer / désactiver. Les pénalités et l'escompte sont obligatoires
entre professionnels (article L441-9 du Code de commerce) : les désactiver affiche un avertissement rouge. Elles
ne sont pas écrites pour un **particulier**, genre qui se choisit sur la fiche du client ou sur la facture. Sans
réponse, un client est un professionnel, comme le supposait la v1. Le numéro, la date, le SIRET et la TVA ne se
désactivent pas.

Un modèle ne change aucun montant. Chaque document retient sa version (`Facture.modele`, `Devis.modele`) : changer
de modèle crée une nouvelle version si l'ancienne a déjà servi, et les documents déjà faits ne bougent pas, sauf
si on coche « Prendre le modèle de facture actuel » en les modifiant. L'API n'accepte comme logo qu'un PNG ou un
JPEG rangé dans la même société, reconnu à son contenu, de 2 Mo et 1 600 points de côté au plus ; sinon la facture
sort sans logo.

### Les factures électroniques, lisibles (nouveau, absent de la v1)

Une facture reçue en XML (UBL ou CII, les deux formats de la norme EN 16931) s'affiche comme une
vraie facture à côté de sa ventilation : vendeur, client, lignes, TVA, totaux, paiement et notes.

- Le moteur lit le fichier en entier (`facture-lisible.ts`) et le dessine en PDF
  (`pdf/facture-lisible.ts`) ; rien n'est recalculé, on montre ce qui est écrit. Les montants de la
  comptabilité viennent toujours de la lecture de la v1, et un test compare les deux. Si la facture
  n'est pas en euros, la version lisible montre sa monnaie, et la comptabilité demande les euros.
- Si une facture donne sa TVA dans deux monnaies, la comptabilité et la version lisible prennent
  toutes les deux celle de la monnaie de la facture.
- L'API le sert à la demande : `GET /fichiers/:id/lisible`, avec les mêmes droits que le fichier. Un
  XML qui n'est pas une facture est servi tel quel, en texte.
- Le fichier d'origine n'est jamais modifié : « Télécharger le fichier d'origine (XML) » rend celui
  qui a été reçu, à l'octet près.
- Un fichier piégé ne charge rien, n'exécute rien et ne bloque pas le serveur (entités refusées,
  éléments emboîtés sans fin refusés, 2 000 lignes montrées au plus).

### Super admin, administrateur test et comptes classiques (nouveau, absent de la v1)

La v1 n'avait qu'un compte pour tout faire. La v2 sépare celui qui **gère** de celui qui **essaie** :

| Rôle                      | Ce qu'il voit                                         | Ce qu'il peut faire                                                                  |
| ------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Super admin**           | tous les comptes, toutes les sociétés                 | tout, depuis son tableau de bord (`/admin`)                                          |
| **Équipe du super admin** | les comptes et les sociétés, sauf ceux du super admin | les gestes que le super admin lui confie (`/admin`)                                  |
| **Administrateur test**   | ses sociétés seulement                                | toutes les fonctions : ajouter une société, corriger un champ définitif d'un salarié |
| **Client**                | ses sociétés seulement                                | tenir sa comptabilité                                                                |
| **Comptable**             | les dossiers de ses clients                           | la même chose, plus créer un dossier et inviter ses clients (`/cabinet`)             |
| **Collaborateur**         | les clients que son comptable lui confie              | ce que son comptable a choisi (`/cabinet`)                                           |

Un client ou un comptable peut aussi être mis en lecture seule.

Le tableau de bord montre les chiffres, puis une recherche unique : e-mail, nom, SIREN ou SIRET
(avec ou sans espaces), n° de TVA, ville, dirigeant. Chaque compte mène aux sociétés qu'il gère,
chaque société aux comptes qui la gèrent.

- Une société est **active** si quelque chose y a été enregistré, ou si un de ses comptes s'est
  connecté, dans les 90 derniers jours (`JOURS_ACTIVE`). Les connexions de l'administrateur
  test ne comptent pas : il passe pour vérifier.
- La recherche part en `POST` : une adresse mail n'apparaît jamais dans l'adresse d'une page ni dans
  les journaux du serveur.
- Ni mot de passe, ni clé, ni IBAN ne sortent de ces pages.

**Mise en place**, dans cet ordre (le tableau de bord montre l'étape suivante) :

1. connecté avec `admin`, ouvre **Super admin** en haut de l'écran, puis **Créer mon compte super
   admin**, avec ton adresse mail et un mot de passe à toi ;
2. déconnecte-toi et reconnecte-toi avec ce compte, puis installe le code à la connexion ;
3. clique sur **En faire l'administrateur test** et choisis les sociétés que `admin` garde. Celles
   d'un client ou d'un comptable ne sont pas cochées.

`admin` garde tous ses droits jusqu'à l'étape 3 : à aucun moment tu ne peux te retrouver dehors.

**Garde-fous** : personne ne change son propre rôle, il reste toujours au moins un super admin (même
si deux d'entre eux se retirent au même instant), et `admin` ne peut pas être supprimé.

**Clé de secours** : si tu perds le compte super admin, change `COMPTA_PASSWORD` sur le serveur et
redéploie. `admin` retrouve tous ses droits, sans son ancien code à la connexion, et le journal le note.

**Repérer un compte qui ne sert plus.** Au-dessus de la liste des comptes, « Inactifs » montre ceux où
personne ne s'est connecté depuis 90 jours, et « Bloqués » ceux qui sont fermés.

### « Voir comme » et l'équipe du super admin (nouveau, absent de la v1)

**« Voir comme »** ouvre l'écran exact d'un client, d'un comptable ou d'un collaborateur, depuis son
profil. Un bandeau noir reste en haut de chaque page, avec le bouton « Quitter ».

- **On regarde, on ne modifie rien.** L'API refuse toute écriture pendant une vue, quel que soit le
  bouton : « Tu regardes. Pour corriger, tu ouvres le dossier avec ton propre compte. » Les tâches que
  l'écran lance d'habitude tout seul (rapprochement, relecture des anciens justificatifs) ne partent pas.
- **C'est une session à part**, rattachée à celle de la personne qui regarde (`sessions.parentId`), en
  plus de la sienne : une seule vue à la fois, une heure au plus. Elle se ferme avec la sienne, ou si le
  compte regardé est bloqué. Elle ne compte ni dans les connexions, ni dans les appareils de ce compte.
- **Chaque passage est noté au journal**, au nom de la personne qui regarde, tout comme un bulletin
  téléchargé pendant ce temps.
- **Une page restée ouverte n'agit jamais avec un autre compte** : chaque demande du navigateur dit quel
  écran elle montre (`X-Compta-Vue`), et le site refuse si ce n'est plus celui-là. Les pages `/admin`
  restent toujours celles de son propre compte.
- On ne regarde pas l'écran d'un super admin, d'un administrateur test, ni de l'équipe.

**L'équipe** se gère dans **Mon équipe** (`/admin/equipe`) : le super admin invite une personne par un
lien, et coche ce qu'il lui confie.

| Geste                      | Ce qu'il permet                                                    |
| -------------------------- | ------------------------------------------------------------------ |
| (aucun)                    | voir le tableau de bord, les profils des comptes et des sociétés   |
| **Répondre au support**    | lire toutes les questions posées depuis « Aide », et y répondre    |
| **Voir comme**             | regarder l'écran d'un comptable, d'un collaborateur ou d'un client |
| **Inviter un comptable**   | créer et arrêter ces invitations                                   |
| **Bloquer un compte**      | bloquer et débloquer un client, un comptable ou un collaborateur   |
| **Journal des connexions** | lire le journal, sans les lignes du super admin ni de l'équipe     |

Une personne de l'équipe voit vers le bas, jamais à côté ni au-dessus : ni les comptes du super admin,
ni ceux de l'équipe. Elle n'ouvre pas de dossier avec son propre compte, ne change pas le comptable
d'une société et n'invite personne dans l'équipe. Un droit retiré vaut tout de suite, même sur un écran
déjà ouvert.

### Le support (nouveau, absent de la v1)

Un client, un comptable ou un collaborateur clique sur **Aide**, en bas à droite de chaque page. Il
écrit, joint une capture (choisie ou collée) et retrouve ses anciens échanges. Un chiffre signale une
réponse. Pour une question de comptabilité, l'écran le renvoie vers son comptable, par son nom.

En face, l'onglet **Support** (`/admin/support`) est au super admin et à ceux de son équipe à qui il a
confié « Répondre au support ». Trois listes :

| Liste         | Ce qu'elle contient                                                                 |
| ------------- | ----------------------------------------------------------------------------------- |
| **À traiter** | quelqu'un attend une réponse, celui qui attend depuis le plus longtemps d'abord     |
| **En cours**  | on lui a répondu                                                                    |
| **Réglées**   | c'est fini ; un nouveau message de la personne remet la question dans « À traiter » |

À côté des messages : qui écrit, sa société, la page où il était, et « Voir comme ».

- **On ne répond pas à deux.** Qui répond le premier s'en occupe. Un autre doit « Prendre la main » avant
  d'écrire, et l'API refuse une réponse partie au même instant.
- **Rien ne se perd.** On ne peut pas régler une question si un message vient d'arriver sans avoir été vu.
- **Chacun chez soi.** Une question n'appartient qu'au compte qui la pose : ni son comptable, ni ses
  collègues ne la voient, captures comprises. Le client voit le nom de qui lui répond, jamais son
  identifiant.
- **Les horaires** se règlent dans « Réglages », à l'heure de Paris. En dehors, ou quand on coche « Je suis
  absent », une réponse automatique part, une fois par demi-journée au plus.
- **Les captures** sont rangées dans `/data/support`, à part des justificatifs. Images et PDF seulement.

**En direct.** Un message apparaît tout de suite dans la conversation ouverte en face, et le chiffre se met
à jour partout. Si la personne est ailleurs dans le logiciel, une petite carte l'annonce en bas à droite :
un clic ouvre la conversation. Ce qui attendait déjà à l'ouverture d'une page n'est qu'un chiffre.

- **Comment.** Chaque page affichée garde une liaison ouverte avec l'API (`GET /support/direct`, ou
  `GET /administration/support/direct` pour qui répond), un flux `text/event-stream` relayé par le site.
  L'API y écrit « il y a du nouveau », jamais quoi : la page relit par les routes habituelles, qui
  contrôlent la session et les droits à chaque requête.
- **Contrôles.** La liaison demande les mêmes droits que ces routes. Elle se referme toutes les cinq minutes
  et la page la rouvre : une session fermée ou un droit retiré la coupent. Vingt au plus par compte.
- **Si elle ne passe pas** (réseau d'entreprise, serveur qui redémarre), les pages se relisent toutes les
  4 à 30 secondes, et la liaison est retentée. Rien à régler dans Coolify : son proxy compresse les
  réponses et garderait ces petits messages en réserve, donc le site lui demande de ne pas toucher à
  celle-ci (`apps/web/next.config.ts`).
- **Un onglet caché n'est pas relié** : il se met à jour quand on y revient. Entre-temps, il y a les mails.
- **Une seule API.** Les annonces circulent dans sa mémoire (`apps/api/src/support/direct.service.ts`). Avec
  plusieurs exemplaires, il faudrait les relayer par Redis.

**Les mails.** Si un message n'est pas lu au bout de deux minutes, un mail part : à la personne qui s'en
occupe, sinon aux adresses des réglages, sinon à ceux qui répondent et dont l'identifiant est une adresse.
Le client est prévenu de la même façon quand on lui répond. Un seul mail par question tant qu'elle n'a
pas été lue, avec un lien, et jamais le texte du message. La boîte qui envoie se règle avec les variables
`COMPTA_MAIL_…` ([BASCULE.md](BASCULE.md) donne l'exemple d'OVH et de Gmail) ; sans elles, le chat marche,
sans mail. Un mail qui ne part pas s'affiche en haut de l'onglet « Support ».

Le lien d'un mail mène à `/ouvrir`, une page sans session qui repart vers la bonne : le cookie
`SameSite=Strict` n'accompagne pas un clic venu d'un autre site. Elle n'accepte que deux destinations,
« Aide » et une question de l'onglet « Support ».

### Le code à la connexion (double authentification)

Allumé avec `COMPTA_2FA=1`. Il est alors **obligatoire** pour les comptes qui voient plusieurs dossiers
(super admin, son équipe, comptable, collaborateur) : à la connexion suivante, la page `/securiser`
l'installe, et rien d'autre ne s'ouvre avant, ni à l'écran ni dans l'API. Un client et l'administrateur
test l'activent s'ils le veulent.

- **Nouveau téléphone** : « Changer de téléphone », dans « Sécurité de mon compte », avec un dernier code
  ou un code de secours.
- **Téléphone perdu, sans code de secours** : le super admin clique sur « Téléphone perdu » dans le profil
  de la personne. Elle installe un nouveau code à sa prochaine connexion.
- **Le super admin a tout perdu** : changer `COMPTA_PASSWORD` sur le serveur et redéployer. `admin`
  redevient super admin, sans code : il en installe un nouveau, puis retire celui de l'autre compte.

### Le comptable et ses clients (nouveau, absent de la v1)

Une société a **un seul comptable à la fois** (table `rattachements`), ou aucun : elle tient alors sa
comptabilité elle-même. Le comptable arrive sur **Mes clients** (`/cabinet`) : pour chaque dossier, ce
qui manque (les mêmes contrôles que Justificatifs › À vérifier), la TVA du trimestre en cours, et qui
l'ouvre.

- **Nouveau client** crée un dossier vide, puis propose d'inviter le client à l'ouvrir.
- **Inviter un client déjà inscrit** donne un lien à une entreprise qui utilise déjà Ma compta : elle
  se connecte et choisit la société qu'elle lui confie. Elle est prévenue de ce qu'il verra.
- Le client voit le nom de son comptable en haut de chaque page.
- **Changer de comptable** : seul un super admin le peut, depuis le profil de la société. L'ancien
  n'ouvre plus le dossier et ses invitations s'éteignent ; le dossier et les comptes du client ne
  bougent pas.
- Supprimer le compte d'un comptable n'efface aucun dossier.

**Les invitations** (`apps/api/src/cabinet/invitations.service.ts`). Un super admin invite un
comptable ou quelqu'un de son équipe, un comptable invite ses clients et ses collaborateurs, un client invite les gens de son
entreprise. La personne choisit elle-même son mot de passe : personne d'autre ne le connaît.

- Le lien marche sept jours et une seule fois. On peut l'arrêter avant.
- Le jeton (256 bits) est après le « # » de l'adresse, puis dans un en-tête : il n'arrive dans aucun
  journal. La base n'en garde que l'empreinte ; le lien n'est donc montré qu'à sa création.
- Expiré, arrêté, déjà utilisé ou inventé : même réponse. Au bout de 20 essais ratés en 15 minutes,
  l'adresse est bloquée.
- Une invitation marche même si la création de compte publique est fermée (`COMPTA_INSCRIPTION=0`).
- Création, arrêt et utilisation sont notés dans le journal.

**À la mise à jour**, une société ouverte à un seul compte comptable lui est rattachée toute seule. S'il
y en a plusieurs, chacun garde son accès et le super admin choisit le comptable dans le profil de la
société. La reprise de la v1 suit la même règle.

### Ce qu'un client peut ouvrir (nouveau, absent de la v1)

Le comptable garde ses douze onglets. Son client ouvre un **écran simple**, et le comptable choisit
ce qu'il y trouve : **Mes clients**, un clic sur le client, puis **Autorisations**.

| Profil        | Ce que le client ouvre                                                                     |
| ------------- | ------------------------------------------------------------------------------------------ |
| **Essentiel** | l'accueil avec sa TVA, ses factures et devis, ses justificatifs, ses bulletins (au départ) |
| **Suivi**     | la même chose, plus regarder la banque et le résultat                                      |
| **Autonome**  | tout, sauf la paie : pour un client qui tient lui-même sa compta                           |

Un profil se change ligne par ligne : dix rubriques, chacune à **rien**, **voir** ou **faire**.

- **La paie** : un client voit et télécharge ses bulletins, jamais plus. « Faire » n'existe pas pour
  cette rubrique, ni à l'écran ni dans l'API. Chaque bulletin ouvert est noté dans le journal, comme
  chaque changement d'autorisation.
- **L'écran simple** (`apps/web/src/components/espace`) dit « Tickets manquants » et « Rangé », sans
  compte comptable, ni ventilation, ni rapprochement. Le client retire un document envoyé par erreur
  tant que son comptable ne l'a pas rangé.
- **L'API décide, pas l'écran.** Le dossier envoyé au navigateur ne contient que ce qui est ouvert
  (`dossierVisible`, dans `packages/engine/src/droits.ts`) : un client « Essentiel » ne reçoit ni les
  lignes de banque, ni les salaires, ni les fichiers des achats. Un lot de modifications dont une
  seule est interdite n'enregistre rien.
- **Les montants restent exacts.** Les chiffres de l'écran simple sont calculés par le serveur sur
  tout le dossier (`espaceClient`). Et chaque écran ouvert donne, au centime près, le même montant que
  celui du comptable : `droits.spec.ts` compare les deux sur des dossiers complets.
- Ouvrir « Résultat et bilan » montre aussi la TVA et le journal, donc le détail des achats et de la
  banque ; la fenêtre le dit. Les salaires y sont sans nom.

**Qui est concerné.** Un client invité par un comptable commence avec « Essentiel ». Les comptes qui
existaient déjà gardent tous leurs onglets tant que personne ne choisit pour eux. Une société sans
comptable ouvre toujours tout ; si elle perd le sien, elle retrouve tout. Un super admin peut changer
les autorisations depuis le profil de la société, ou rendre tous les onglets. Des autorisations
illisibles dans la base ferment tout.

### Les équipes (nouveau, absent de la v1)

**Les collaborateurs du cabinet.** Le comptable les invite depuis **Mon équipe** (`/cabinet/equipe`).
Au départ, un collaborateur ne voit aucun client : le comptable les lui confie un par un. Il garde les
écrans complets, limités à ce que son profil ouvre, le même chez tous ses clients.

| Profil       | Ce qu'il fait                                                          |
| ------------ | ---------------------------------------------------------------------- |
| **Saisie**   | ventes, achats, stock, justificatifs, banque et rapprochement          |
| **Paie**     | salariés, bulletins et notes de frais, rien d'autre                    |
| **Révision** | voit tout et corrige les écritures, sans créer de compte ni de dossier |

**Les sous-comptes d'un client.** Le client invite les gens de son entreprise depuis **Mon compte**
(ou Société › Utilisateurs et sécurité). Seul le compte principal de la société le peut.

| Profil         | Ce qu'il ouvre                                                                |
| -------------- | ----------------------------------------------------------------------------- |
| **Associé**    | regarde la même chose que le client, sans rien modifier ni voir les bulletins |
| **Assistante** | factures, devis et justificatifs                                              |
| **Vendeur**    | factures et devis                                                             |

- **Personne ne donne plus que ce qu'il a.** Les droits d'un sous-compte sont ramenés à ceux de son
  client à chaque demande (`accesOuverts`, dans `sessions.service.ts`) : si le comptable referme un
  onglet au client, ses sous-comptes le perdent au même moment, et le retrouvent s'il le rouvre.
- **Un accès donné finit avec celui de la personne qui l'a donné.** Client bloqué, changement de
  comptable, compte supprimé : ceux qui en dépendent n'ouvrent plus le dossier.
- **Bloquer au lieu d'effacer.** Le comptable bloque un collaborateur, ou l'accès d'un client et de
  ses sous-comptes ; le client bloque ses sous-comptes ; le super admin bloque n'importe quel compte,
  sauf le sien, `admin` et le dernier super admin. C'est immédiat, et rien n'est effacé.
- Le comptable voit les sous-comptes de ses clients et peut les bloquer ; c'est le client qui choisit
  ce qu'ils ouvrent.
- Qui a la paie sans les achats n'écrit dans les achats que des notes de frais ; l'API relit la fiche
  enregistrée avant de l'accepter.
- Invitations, droits changés, clients confiés ou repris, blocages : tout est noté dans le journal.
- Au plus 50 collaborateurs par comptable et 20 sous-comptes par société, invitations comprises.

### Comment le site parle à l'API

Le navigateur ne parle **qu'au site** ; l'API n'est jamais publiée sur Internet.

1. À la connexion, le site donne le mot de passe à l'API. Si elle l'accepte, elle rend un jeton
   de session que le site range dans un cookie chiffré (Auth.js) : `HttpOnly`, `Secure`,
   `SameSite=Strict`, au nom préfixé par `__Host-`. Les scripts de la page ne peuvent pas le lire.
2. Ensuite, tout passe par le relais `/api/compta/…` (`src/app/api/compta`) : il sort le jeton
   du cookie, le joint à la demande et la passe à l'API, qui **revérifie la session et les
   droits à chaque fois**. Une session fermée ou révoquée (« déconnecter tous mes autres
   appareils », changement de mot de passe ou de rôle, accès retiré) est donc refusée à la
   demande suivante.
3. Le site transmet à l'API l'adresse du visiteur (la dernière de `X-Forwarded-For`, celle
   qu'ajoute le proxy de Coolify), signée avec `AUTH_SECRET` : les limites d'essais de l'API
   comptent bien par visiteur, et personne d'autre que le site ne peut se faire passer pour lui.

Le relais ne laisse passer que les adresses utiles aux écrans, refuse toute écriture sans
l'en-tête `X-Compta: 1` ou venue d'un autre site, et ne renvoie au navigateur que les en-têtes
nécessaires.

### En-têtes de sécurité

Posés sur chaque page (`src/middleware.ts`, `src/lib/securite/csp.ts`) : politique de contenu
**sans `unsafe-inline` pour les scripts** (un nonce différent à chaque page), `connect-src
'self'`, `frame-ancestors 'none'`, `object-src 'none'`, HSTS en HTTPS, `Permissions-Policy`,
`Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-Content-Type-Options`,
`Referrer-Policy`. Les fichiers déposés sont servis par l'API avec leur propre bac à sable.

### Les tests du site

- **Tests unitaires** (`apps/web/test/`, `npm test`) : la politique de contenu et les
  en-têtes, le relais (session, anti-CSRF, adresses permises, taille des envois), la signature
  de l'adresse du visiteur (le même exemple est vérifié côté API), les listes (tri, recherche,
  filtre), la recherche d'un compte du plan comptable, le QR code.
- **Parcours de bout en bout** (`apps/web/e2e/`, `npm run e2e`) : Playwright lance l'API et le
  site construits (le même serveur que dans l'image Docker), ouvre un vrai navigateur et joue
  les parcours ci-dessous. Tout test échoue aussi si la page a une erreur de script ou si la
  politique de contenu bloque quelque chose.

| Fichier                   | Ce qui est joué                                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `connexion`               | renvoi à la connexion sans session, en-têtes de sécurité, mauvais mot de passe, cookie de session, déconnexion, écriture sans en-tête anti-CSRF refusée                                                                                                                                                                                                 |
| `inscription`             | création de compte ; **un client ne lit jamais une autre société ni ses fichiers** ; l'administrateur voit le compte et retire l'accès                                                                                                                                                                                                                  |
| `double-authentification` | activation (clé et QR code), connexion avec le code, codes de secours ; un comptable installe le code avant tout le reste, change de téléphone, puis le perd                                                                                                                                                                                            |
| `sessions`                | « déconnecter tous mes autres appareils », changement de mot de passe, journal des connexions                                                                                                                                                                                                                                                           |
| `ventes`                  | factures, numérotation, recherche, filtre, tri, PDF, paiement, devis transformé en facture                                                                                                                                                                                                                                                              |
| `achats-stock`            | import hors UE : TVA autoliquidée (44566 / 4452), droits de douane dans le coût moyen pondéré, marge                                                                                                                                                                                                                                                    |
| `banque-justificatifs`    | relevé importé sans doublon, encaissement retrouvé, classement dans le plan de comptes, facture PDF lue, rattachée à son paiement puis passée en achat                                                                                                                                                                                                  |
| `social`                  | fiche de salarié et bulletin : **24 h à 12,31 € donnent un net de 233,03 €**, PDF, registre du personnel                                                                                                                                                                                                                                                |
| `comptabilite`            | une vente retrouvée dans l'accueil, la TVA, la CA3, le résultat, le FEC (18 colonnes, équilibré), la balance, le bilan équilibré                                                                                                                                                                                                                        |
| `societe`                 | fiche remplie par le SIRET, convention collective appliquée aux salariés, comptable en lecture seule, Qonto connecté par un client (réponses inventées), relevé importé, une société par onglet du navigateur                                                                                                                                           |
| `paiements-ventes`        | paiement choisi depuis la facture, reste à payer, compte client, un virement pour deux factures ; facture supprimée partout puis rajoutée                                                                                                                                                                                                               |
| `stock-articles`          | articles d'une facture importée vérifiés puis rangés, achat avec port et outillage, « déjà vendu », page d'un produit, anciennes factures reprises, articles tapés à la main, écran de 390 px                                                                                                                                                           |
| `avoirs-frais`            | avoir relié au virement conseillé, avoir qui annule sa facture, lien retiré ; note de frais au nom d'un salarié depuis « À vérifier », une autre tapée à la main, un virement qui rembourse les deux                                                                                                                                                    |
| `lien-depot`              | lien de 24 h créé pour un salarié ; depuis un téléphone sans compte, un ticket payé par carte retrouve son paiement, un autre payé avec son argent devient une note à valider ; lien arrêté                                                                                                                                                             |
| `connexions`              | schéma des connexions, un trait ouvert, opération sans facture complétée depuis sa page ; chaîne d'un achat et d'une vente jusqu'à la TVA, sur ordinateur et téléphone                                                                                                                                                                                  |
| `modele-facture`          | créer son modèle (questions, aperçu, logo) puis une facture qui le suit ; importer une facture, ajuster le cadre du logo ; ancienne facture inchangée ; téléphone                                                                                                                                                                                       |
| `documents`               | attestation, nouvelle version gardée, alerte avant expiration, archive zip, faux fichier Word refusé, XML en bac à sable                                                                                                                                                                                                                                |
| `telephone`               | écran de 390 px : tous les onglets s'utilisent sans rien qui dépasse                                                                                                                                                                                                                                                                                    |
| `super-admin`             | compte super admin séparé, recherche (e-mail, nom, SIREN), profils reliés, `admin` devenu administrateur test et limité à ses sociétés, écran de 390 px                                                                                                                                                                                                 |
| `autorisations`           | écran simple d'un client (facture, ticket manquant, bulletin), paie refusée par l'écran et par l'API ; son comptable passe d'« Essentiel » à « Suivi », « Sur mesure », « Autonome » ; téléphone                                                                                                                                                        |
| `equipes`                 | un collaborateur « Paie » invité, sans client puis avec un seul ; un vendeur invité par le client, vu par le comptable, puis bloqué ; téléphone                                                                                                                                                                                                         |
| `voir-comme`              | écran d'un client puis d'un comptable, enregistrement refusé, « Quitter », page restée ouverte, compte bloqué entre-temps ; une personne invitée dans l'équipe, un geste confié après l'autre, puis bloquée ; téléphone                                                                                                                                 |
| `accueil`                 | montants cachés à l'arrivée, un seul bloc montré, camembert et ses montants, dépense qui change de couleur, mois d'avant, argent qui manque, téléphone                                                                                                                                                                                                  |
| `support`                 | question avec capture depuis « Aide », réponse, « C'est réglé », messages reçus en direct des deux côtés et annoncés en bas à droite, liaison bloquée, réponse automatique, « Prendre la main », personne de l'équipe sans ce droit, « Voir comme » sans écrire, réglages, lien d'un mail avant la connexion, téléphone                                 |
| `ventilation`             | page d'une facture, ventilation, note, historique, archives ; achat créé depuis un justificatif ; règle et ventilation en banque ; plein à 80 %, train sans TVA, véhicules utilitaires, choix pour une seule opération ; même règle dans Achats et notes de frais, anciens achats à corriger                                                            |
| `situation`               | l'onglet ouvert par le super admin ; « en plus » : Banque reprise, validation par nom, ligne partagée entre deux taux, FEC et comptes annuels, passage au dossier complet, client qui ne voit rien ; « seule » : saisie au clavier, caisse, numéro déjà pris, papier manquant, document joint, ligne retirée et remise, stock compté, liasse, téléphone |
| `visite`                  | une société remplie d'un peu de tout, puis chaque onglet, chaque partie d'onglet et chaque fenêtre de saisie, sur ordinateur puis sur téléphone                                                                                                                                                                                                         |

**Voir les écrans sans rien installer.** La visite garde une capture de chaque écran (une
soixantaine d'images) et une page `index.html` pour les feuilleter. Dans GitHub : onglet
**Actions**, ouvrir le dernier passage « v2 », descendre jusqu'à **Artifacts**, télécharger
`ecrans`, décompresser le dossier et ouvrir `index.html`. Chez soi, après `npm run e2e`, les
mêmes images sont dans `apps/web/captures/`. Tout y est inventé : la société, ses clients, sa
salariée, ses chiffres.

Pendant les parcours, la recherche par SIRET ne sort pas sur Internet : l'entreprise (inventée)
est déposée d'avance dans le cache de l'annuaire. Chaque passage repart d'une base vide : le
schéma PostgreSQL `parcours` et la base Redis n° 13 sont remis à zéro
(`apps/api/scripts/table-rase-parcours.mjs`, qui refuse de toucher à autre chose).

### Là où le site fait volontairement autrement que la v1

1. **Une adresse par onglet** (la v1 gardait l'onglet ouvert dans le navigateur).
2. **Plus aucun appel direct du navigateur vers l'extérieur** : la recherche par SIRET passe
   par l'API, et le QR code de la double authentification est dessiné dans la page (la v1
   demandait l'image à un autre site, qui voyait donc passer la clé).
3. **Lecture des fichiers par le serveur** : PDF et photos des imports de ventes, relevés de
   banque en PDF, relecture des anciens justificatifs. La v1 lisait les PDF dans le navigateur.
4. **PDF et archives préparés par le serveur** : bulletins de paie, registre du personnel,
   archives zip des documents. Ce sont les mêmes dessins que ceux de la v1, trait pour trait.
5. **Enregistrements par lots** : l'import d'un relevé, d'une DSN ou « Valider les
   propositions » partent en un seul envoi (la v1 enregistrait ligne par ligne).
6. **Recherche d'un compte** : une liste où l'on tape le numéro ou quelques lettres, sans
   accents ni majuscules, sur tout le plan de comptes 2026.
7. **Suppressions en deux clics** (« Supprimer », puis « Confirmer la suppression ») aussi pour
   une immobilisation, une écriture de fin d'année et un document, que la v1 supprimait d'un
   seul clic. Retirer l'accès d'un compte reste en un clic, comme en v1.
8. **Sécurité** : un bouton « Changer mon mot de passe » ; le journal montre aussi les actions
   sensibles (compte créé, rôle changé, accès retiré, double authentification…).
9. **Justificatifs** : quand un dépôt est refusé, la raison reste affichée à côté du résumé.
   **Plaquette pour la banque** : le texte de présentation part avec la demande de
   téléchargement, un compte en lecture seule peut donc la créer, comme en v1.
10. **Classement des opérations bancaires** : il se fait dans Banque, sur la ligne même (la v1
    renvoyait à Justificatifs).
11. **Import de ventes** : quand un numéro est déjà pris, l'écran montre la facture qui le porte
    (même sur une autre période) et propose d'importer quand même, avec un numéro provisoire. Quand
    une facture électronique n'est pas en euros, l'écran demande son HT et sa TVA en euros.
12. **Détails d'affichage** : les mois se trient dans l'ordre du calendrier ; les lignes de
    total gardent une marge sur téléphone ; les cookies de session sont `Secure`, donc le site
    s'ouvre en HTTPS, ou sur `http://localhost` avec Chrome, Edge ou Firefox.
13. **Comptes et sociétés** : la liste de la v1, au bas de l'onglet Société, est devenue le tableau de
    bord du super admin.
14. **Accueil** : l'argent du mois passe avant la TVA, et les montants sont cachés à l'arrivée. Les
    chiffres de la v1 sont les mêmes, un clic plus loin.

## La reprise des données de la v1 (`apps/api/src/reprise`)

La commande `import-v1` lit le dossier de données de la v1 et l'écrit dans la base de la v2. Le
guide [BASCULE.md](BASCULE.md) dit comment s'en servir sur Coolify. Sans conteneur :

```bash
cd v2/apps/api
npm run build
node dist/scripts/import-v1.js --source /dossier/de/la/v1 --essai    # essai à blanc : rien n'est écrit
node dist/scripts/import-v1.js --source /dossier/de/la/v1            # reprise
node dist/scripts/import-v1.js --aide                                # toutes les options
```

### Ce qu'elle lit, et ce qu'elle en fait

| Dans le dossier de la v1                   | Dans la v2                                                                                                                                                  |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db.json`, `societes/*.json`               | Les sociétés, avec toutes leurs fiches et leurs réglages. Les identifiants de la v1 sont gardés.                                                            |
| `utilisateurs.json`                        | Les comptes, leurs droits et leur double authentification. Le mot de passe reste celui de la v1 : il est rangé en argon2id à la première connexion réussie. |
| `securite.json`                            | La double authentification de l'administrateur principal. Son mot de passe est celui de la variable `COMPTA_PASSWORD` de la v2.                             |
| `justificatifs/`, `fichiers-societes.json` | Les fichiers déposés, copiés dans le dossier de la v2 et rattachés à leur société. Un fichier sans société connue va à la société principale, comme en v1.  |
| `connexions.log`                           | Les 12 derniers mois du journal de sécurité.                                                                                                                |

Les copies quotidiennes de la v1 (`sauvegardes/`) et les connexions en cours ne sont pas
reprises : chacun se reconnecte une fois.

### Ce que la reprise garantit

- **La v1 est seulement lue.** Aucun fichier de son dossier n'est modifié.
- **Tout ou rien.** Tout est écrit dans une seule transaction, puis relu et comparé à la v1
  avant d'être validé : fiches une par une, nombre d'éléments, totaux, comptes, fichiers. À la
  moindre différence, rien n'est gardé.
- **Rejouable.** La reprise peut être relancée autant de fois qu'on veut : elle ne crée jamais
  de doublon, et ne récrit pas une société qui n'a changé ni dans la v1 ni dans la v2.
- **Rien n'est écrasé sans accord.** Si une société ou un compte a été modifié dans la v2
  depuis la dernière reprise, la reprise s'arrête sans rien écrire. L'option `--remplacer`
  donne l'accord de remettre les données de la v1 à la place.
- **Ce qui n'existe que dans la v2 n'est pas touché** (une société ou un compte créés dans la
  v2).

### Le rapport

La commande affiche un rapport en français (et le garde dans un fichier avec `--rapport`). Pour
chaque société : le nombre d'éléments de chaque sorte dans la v1 et dans la v2, puis le
**contrôle des totaux avant et après**, année par année : chiffre d'affaires, TVA collectée, TVA
déductible, TVA à payer, lignes et mouvements de banque, solde bancaire connu. Viennent ensuite
les comptes, les fichiers et le journal. Les totaux « avant » sont calculés par le moteur sur
les données lues dans la v1, les totaux « après » sur ce que la v2 relit dans sa base.

Le code de sortie vaut 0 si tout va bien, 1 en cas d'erreur, 2 si la reprise est refusée (la v2
a été modifiée), 3 si des différences ont été trouvées ou si des éléments manquaient.

### Comment la reprise est vérifiée

- **`apps/api/test/reprise.spec.ts`** lance le vrai `server.js` de la v1, le remplit par ses
  propres routes avec des données inventées (quatre sociétés, des comptes de chaque rôle, des
  fichiers, la double authentification, des codes de secours utilisés, un compte créé par
  l'inscription publique), puis reprend son dossier. Les tests vérifient ensuite, à travers
  l'API de la v2 : mêmes fiches, mêmes versions, mêmes droits, mêmes mots de passe, même
  téléphone pour la double authentification, mêmes fichiers à l'octet près. Ils rejouent la
  reprise, modifient la v2 puis la v1, abîment la copie, et vérifient à chaque fois le résultat.
- **GitHub Actions, contrôle « Docker »** : la v1 tourne dans son image de production, la v2
  dans les siennes, et la bascule est répétée du début à la fin **avec les commandes du guide,
  telles qu'elles y sont écrites** (`apps/api/scripts/jouer-le-guide.sh`) : copie, reprise,
  vérification de la v2, copie quotidienne relue, sauvegarde puis remise en place de la v2,
  retour à la v1, y compris après la perte de son volume (reconstruit à partir de sa copie). Le
  volume de la v1 y porte un nom comme ceux que Coolify donne, et tous les services reçoivent
  les mêmes variables, comme sur Coolify.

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
- **Secrets** : jamais dans le dépôt, seulement dans les variables d'environnement. Seule
  exception : la clé Qonto d'une société, saisie à l'écran et chiffrée dans la base.
- **Données d'essai** : toujours inventées (le dépôt est public).

## Travailler sur la v2

Il faut Node.js 22 et, pour les tests de l'API et les parcours, PostgreSQL 16 et Redis 7 (par
exemple avec Docker).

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

Le site lit deux variables : `AUTH_SECRET` (la même valeur que l'API, sinon elle refuse ses
demandes) et `API_URL` (l'adresse de l'API, `http://localhost:3001` par défaut). Lance
`npm run dev:api` et `npm run dev:web` dans deux terminaux qui ont ces variables, puis ouvre
http://localhost:3000.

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
| `npm run e2e`       | construit tout, puis joue les parcours dans un vrai navigateur         |
| `npm run dev:api`   | lance l'API sur http://localhost:3001                                  |
| `npm run dev:web`   | lance le site sur http://localhost:3000                                |
| `npm run build`     | construit le moteur, l'API et le site                                  |
| `npm run format`    | remet le code en forme                                                 |

Les tests de l'API ne salissent pas la base : ils créent un schéma PostgreSQL à part, y
appliquent les migrations, et le suppriment à la fin.

Les parcours (`npm run e2e`) ont besoin de `DATABASE_URL` et `REDIS_URL`, et du navigateur de
Playwright, à installer une fois : `npx playwright install chromium`. Ils lancent eux-mêmes
l'API (port 3201) et le site (port 3200), puis les mêmes avec le code à la connexion allumé (ports 3203
et 3202), avec des réglages inventés pour l'occasion, dans le
schéma `parcours` de la base et la base Redis n° 13 : ni tes données de développement ni une
installation ne sont touchées. Pour ne jouer qu'un fichier :
`npm run e2e -- e2e/ventes.spec.ts`. En cas d'échec, une capture d'écran est rangée dans
`apps/web/test-results/`.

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

Même chose pour le site et son lien avec l'API (page de connexion, connexion à travers le
site, lecture du dossier, écriture sans en-tête anti-CSRF refusée) :

```bash
cd v2/apps/web
COMPTA_PASSWORD="le mot de passe de l'administrateur" node scripts/essai-site.mjs
```

### Les sauvegardes

Le service `sauvegarde` de `docker-compose.yml` fait une copie de la base par jour dans le
volume `sauvegardes` (les copies de plus d'un mois sont effacées, sauf celle du 1er de chaque
mois). Il attend que l'API ait créé les tables, et ne copie jamais pendant une mise à jour de
la base. [BASCULE.md](BASCULE.md) explique comment faire une copie à la demande, la rapatrier,
et la remettre en place.

### Sur Coolify

Le déploiement à une adresse de test, la reprise des données de la v1, la bascule et le retour
arrière sont décrits pas à pas dans [BASCULE.md](BASCULE.md).

`docker-compose.yml` tient compte de trois habitudes de Coolify, relevées dans sa documentation
et dans son code (décembre 2026) :

- il crée tout seul, dans **Environment Variables**, les variables citées dans le fichier. Celles
  écrites `${NOM:?}` sont obligatoires : il refuse de déployer tant qu'elles sont vides. Il n'y
  a pas de texte après le `?`, car d'anciennes versions le prenaient pour la valeur ;
- il donne **toutes** les variables de l'appli à **tous** les services, plus `HOST=0.0.0.0`. Le
  port de l'API et celui du site sont donc fixés dans le fichier ;
- il renomme les volumes (un identifiant, puis `_postgres`, `_fichiers`, `_sauvegardes`…) et les
  conteneurs. Les commandes du guide ne dépendent d'aucun nom : elles retrouvent les conteneurs
  par leur contenu et par les étiquettes que Docker Compose pose toujours.
