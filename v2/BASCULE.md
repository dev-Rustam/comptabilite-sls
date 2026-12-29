# Passer de la v1 à la v2, pas à pas

Ce guide t'emmène de la version actuelle de Ma compta (la **v1**) à la nouvelle (la **v2**), en
trois temps :

1. **Installer la v2 à une adresse de test**, à côté de la v1, avec sa propre base de données.
2. **Y reprendre les données de la v1**, autant de fois que tu veux, pour tout vérifier
   tranquillement.
3. **Basculer** : le jour que tu choisis, la v2 prend l'adresse de la v1.

Trois choses à savoir avant de commencer :

- **La v1 n'est jamais modifiée.** La reprise lit une copie de ses données et n'écrit rien dedans.
  Tant que tu n'as pas basculé, la v1 tourne comme d'habitude.
- **Tu peux revenir en arrière.** La v1 et ses données restent en place : voir
  [Revenir à la v1](#revenir-à-la-v1).
- **Rien n'est repris à moitié.** La reprise écrit tout d'un seul coup, relit ce qu'elle a écrit
  et le compare à la v1. À la moindre différence, elle ne garde rien et te le dit.

Compte environ une heure pour l'installation de test, et une demi-heure le jour de la bascule.

## Ce qu'il te faut

- Coolify et ton VPS, comme pour la v1 (voir [INSTALLATION.md](../INSTALLATION.md)).
- Un Coolify à jour, de préférence : ce guide décrit les écrans de la version de décembre 2026.
  Si Coolify affiche **Update available** à côté de son numéro de version, fais la mise à jour
  avant de commencer, à un moment calme.
- Une ligne de commande sur le VPS. Depuis ton ordinateur : `ssh root@IP_DU_VPS`. Sous Windows,
  cherche « Invite de commandes » dans le menu Démarrer et tape la commande dans la fenêtre noire.

Dans ce guide, la v1 est à l'adresse `compta.tondomaine.fr` et la v2 de test à
`v2.compta.tondomaine.fr` : remplace-les par tes adresses.

## Étape 1 — Installer la v2 à une adresse de test

### 1. Fais pointer deux adresses vers le VPS

Dans ton espace client OVH : **Noms de domaine › ton domaine › Zone DNS**. Ajoute deux
enregistrements **A**, tous les deux avec pour cible l'adresse IP de ton VPS (la même que pour la
v1) :

- sous-domaine `v2.compta` : l'adresse de test de la v2 ;
- sous-domaine `v1.compta` : elle servira le jour de la bascule, pour garder la v1 de côté.

### 2. Crée la v2 dans Coolify

1. Ouvre ton projet, clique sur **+ New**, puis fais le même choix que pour la v1 (**Private
   Repository (with GitHub App)**, ou **Public Repository** si ton dépôt est public). Choisis le
   même dépôt que la v1, branche `main`.
2. **Base Directory** : `/v2`.
3. **Build Pack** : choisis **Docker Compose**. Sur les versions récentes de Coolify, la ligne
   s'appelle **Build strategy** et le choix **Compose** ; le bouton **Scan repository** le
   propose aussi tout seul.
4. **Docker Compose Location** : `/docker-compose.yml`, sans répéter `/v2`. Si Coolify propose
   `/docker-compose.yaml`, enlève le `a` de la fin.
5. Si Coolify propose d'importer les variables du fichier `.env.example`, ne le fais pas : ce
   fichier sert à lancer la v2 sans Coolify. Les variables utiles sont au point suivant.
6. Valide. Coolify lit le fichier et affiche cinq services : `postgres` (la base de données),
   `sauvegarde` (une copie de la base par jour), `redis`, `api` et `web` (le site).

La v2 a donc **sa propre base PostgreSQL et son propre Redis**. Elle ne partage rien avec la v1.

### 3. Remplis les variables

Page **Environment Variables**. Coolify y a déjà créé les variables que la v2 attend. Les trois
premières du tableau sont obligatoires : Coolify refuse de déployer tant qu'elles sont vides.

| Nom                                                                      | Valeur                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                                                      | Le mot de passe de la base : une trentaine de lettres et de chiffres au hasard, sans autre signe. Tu n'auras jamais à le taper.                                                                                                           |
| `AUTH_SECRET`                                                            | Le secret de l'application : au moins 32 caractères au hasard. **Ne le change plus jamais ensuite** : il protège les connexions, la double authentification et les clés Qonto.                                                            |
| `COMPTA_PASSWORD`                                                        | Le mot de passe de l'administrateur principal, 10 caractères au moins. Mets le même que dans la v1 : tu n'en auras qu'un à retenir.                                                                                                       |
| `COMPTA_2FA`                                                             | Coolify propose `0`. Mets `1` si la v1 a `COMPTA_2FA=1`, ou pour demander un code du téléphone à la connexion. Il est alors obligatoire pour toi, ton équipe, les comptables et leurs collaborateurs : garde ton téléphone à côté de toi. |
| `COMPTA_INSCRIPTION`                                                     | Coolify propose `1`. Mets `0` si la v1 a `COMPTA_INSCRIPTION=0` (création de compte fermée).                                                                                                                                              |
| `ANTHROPIC_API_KEY`                                                      | La même que dans la v1 si tu utilises la lecture par l'IA (et `ANTHROPIC_MODEL` si la v1 l'a). Sinon, laisse vide.                                                                                                                        |
| `QONTO_LOGIN`, `QONTO_SECRET_KEY`                                        | **Laisse vide pour l'instant.** Tu les mettras le jour de la bascule.                                                                                                                                                                     |
| `COMPTA_MAIL_SERVEUR`, `COMPTA_MAIL_ADRESSE`, `COMPTA_MAIL_MOT_DE_PASSE` | Facultatif : la boîte mail qui te prévient quand on t'écrit dans « Support ». Voir [Être prévenu par mail](#être-prévenu-par-mail).                                                                                                       |

Pour fabriquer les deux premières valeurs, tape sur le VPS `openssl rand -hex 24` (mot de passe
de la base), puis `openssl rand -base64 32` (secret de l'application), et copie ce qui s'affiche.

Pourquoi attendre pour Qonto : avec les clés, la v2 de test irait chercher les opérations de ta
banque toutes les 30 minutes. Ses données ne seraient plus celles de la v1, et la reprise te
demanderait ton accord à chaque essai.

### 4. Donne son adresse au site

Page **Domains** de l'appli : clique sur **Add domain**, puis remplis :

- **Protocol** : `https`
- **Domain** : `v2.compta.tondomaine.fr`
- **Port** : `3000`
- **Service** : `web`

Sur une version plus ancienne de Coolify, il n'y a qu'une case par service. Dans celle du
service **web**, écris alors `https://v2.compta.tondomaine.fr:3000`.

Dans les deux cas, `3000` est le port du site à l'intérieur de son conteneur : ton adresse reste
`https://v2.compta.tondomaine.fr`, sans numéro. Ne donne d'adresse à aucun autre service : ils
ne doivent pas être joignables depuis Internet.

### 5. Déploie

Clique sur **Deploy**. La première construction prend plusieurs minutes et demande de la
mémoire : si ton VPS est petit, lance-la à une heure calme.

Ouvre ensuite `https://v2.compta.tondomaine.fr`. La page de connexion s'affiche. Connecte-toi en
administrateur (identifiant vide, mot de passe `COMPTA_PASSWORD`) : tu arrives sur une société
vide. C'est normal, les données arrivent à l'étape 2.

## Étape 2 — Reprendre les données de la v1

Tu peux faire cette étape autant de fois que tu veux. La v1 peut rester allumée pendant ces
essais.

### 1. Ouvre une ligne de commande sur le VPS

```
ssh root@IP_DU_VPS
```

Toutes les commandes qui suivent se tapent là. Copie chaque bloc en entier, colle-le, puis
appuie sur Entrée.

### 2. Retrouve la v2

Ce bloc retrouve les cinq conteneurs de la v2 et retient leurs noms pour la suite. **Recolle-le
chaque fois que tu rouvres une ligne de commande.**

<!-- commandes : reperes -->

```bash
API=""; for c in $(docker ps -q); do docker exec "$c" test -f dist/scripts/import-v1.js 2>/dev/null && API=$c; done
PROJET=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$API")
conteneur() { docker ps -q --filter "label=com.docker.compose.project=$PROJET" --filter "label=com.docker.compose.service=$1"; }
BASE=$(conteneur postgres); MEMOIRE=$(conteneur redis); SITE=$(conteneur web); COPIES=$(conteneur sauvegarde)
echo "API : $API | base : $BASE | mémoire : $MEMOIRE | site : $SITE | copies : $COPIES"
```

La dernière ligne doit afficher **cinq identifiants** (des suites de lettres et de chiffres).
S'il en manque un, arrête-toi : la v2 n'est pas démarrée. Regarde son état dans Coolify.

### 3. Retrouve le volume de la v1

<!-- commandes : volume-v1 -->

```bash
V1=$(docker volume ls -q --filter name=ma-compta-data)
echo "Volume de la v1 : $V1"
```

La ligne doit afficher **un seul nom**, qui finit par `ma-compta-data` : Coolify met un
identifiant devant le nom que tu avais choisi pour la v1.

Si elle n'affiche aucun nom, ou plusieurs : ouvre la v1 dans Coolify, page **Persistent
Storage**, et recopie le nom complet du volume dans cette commande :

```bash
V1=le-nom-complet-du-volume
```

### 4. Copie les données de la v1 dans la v2

<!-- commandes : copie -->

```bash
docker run --rm -v "$V1":/v1:ro alpine tar cf - -C /v1 --exclude sauvegardes --exclude .secret . \
  | docker exec -i "$API" sh -c 'rm -rf /tmp/v1 && mkdir -p /tmp/v1 && tar xf - -C /tmp/v1' \
  && echo "Copie faite."
```

Cette commande lit le volume de la v1 sans rien y changer (`:ro` veut dire « lecture seule ») et
pose la copie dans un dossier temporaire de la v2. Elle laisse de côté les copies quotidiennes
de la v1, qui ne servent pas ici. Il faut de la place sur le disque : à peu près deux fois la
taille de tes justificatifs.

### 5. Fais un essai à blanc

<!-- commandes : essai -->

```bash
docker exec "$API" node dist/scripts/import-v1.js --source /tmp/v1 --essai
```

L'essai n'écrit rien. Il affiche le rapport de ce que ferait la reprise : lis-le (voir
[Lire le rapport](#lire-le-rapport)).

### 6. Lance la reprise

<!-- commandes : reprise -->

```bash
docker exec "$API" node dist/scripts/import-v1.js --source /tmp/v1
```

### 7. Efface la copie

La copie contient les mots de passe chiffrés de la v1 : ne la laisse pas traîner.

<!-- commandes : menage -->

```bash
docker exec "$API" rm -rf /tmp/v1
```

### Lire le rapport

La première ligne en majuscules dit tout :

| Le rapport commence par…                    | Ce que ça veut dire                                                                                                                                                                                                   |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ESSAI À BLANC`                             | Rien n'a été écrit. Le rapport montre ce que la reprise ferait.                                                                                                                                                       |
| `REPRISE RÉUSSIE`                           | Tout ce qui vient de la v1 est dans la v2, à l'identique.                                                                                                                                                             |
| `REPRISE REFUSÉE`                           | Rien n'a été écrit. Le plus souvent : une société ou un compte a été modifié dans la v2 depuis la dernière reprise. Le rapport dit lesquels. Voir [Si la reprise est refusée](#si-la-reprise-est-refusée).            |
| `REPRISE FAITE, AVEC DES POINTS À REGARDER` | Les données sont reprises, mais quelque chose manquait dans la v1 (par exemple un fichier cité par une fiche et introuvable). Le rapport donne la liste.                                                              |
| `REPRISE ANNULÉE`                           | Le contrôle a trouvé une différence entre la v1 et ce qui venait d'être écrit : rien n'a été gardé. Ne bascule pas, et garde le rapport : c'est un défaut de la reprise à corriger, tes données ne sont pas en cause. |

Ensuite, pour chaque société, le rapport donne :

- le **nombre d'éléments** de chaque sorte (factures, achats, lignes de banque, clients,
  justificatifs, fichiers…) dans la v1 et dans la v2 ;
- le **contrôle des totaux**, année par année, avant (v1) et après (v2) : chiffre d'affaires,
  TVA collectée, TVA déductible, TVA à payer, banque. Chaque ligne doit finir par « identique ».

Viennent ensuite les comptes, les fichiers déposés et le journal des connexions.

### Si la reprise est refusée

La reprise ne remplace jamais sans ton accord ce qui a été modifié dans la v2. Si tu as saisi ou
changé quelque chose dans la v2 pendant tes essais, elle s'arrête et te dit où.

Pour remettre les données de la v1 à la place (ce que tu as changé dans la v2 pour ces sociétés
et ces comptes est alors perdu), ajoute `--remplacer` : les deux commandes sont à
l'[étape 4](#étape-4--le-jour-de-la-bascule).

### Ce qui est repris, et ce qui ne l'est pas

- **Repris à l'identique** : toutes les sociétés avec toutes leurs fiches et leurs réglages, les
  comptes avec leurs droits, les fichiers déposés (justificatifs, documents), l'état de la
  connexion Qonto, la double authentification (même téléphone, mêmes codes de secours) et les
  12 derniers mois du journal des connexions.
- **Les mots de passe** : chacun garde le sien. À sa première connexion à la v2, le mot de passe
  de chaque personne est rangé avec une protection plus forte, sans rien lui demander.
- **L'administrateur principal** : son mot de passe est celui de la variable `COMPTA_PASSWORD`
  de la v2.
- **Pas repris** : les copies quotidiennes de la v1 (elles restent dans son volume), et les
  connexions en cours (chacun se reconnecte une fois).

## Étape 3 — Essaie la v2

Ouvre `https://v2.compta.tondomaine.fr` et vérifie ce qui compte pour toi. Par exemple :

- tu te connectes avec ton identifiant et ton mot de passe habituels ;
- la liste de tes sociétés est complète ;
- le tableau de bord, la TVA et la banque affichent les mêmes chiffres que la v1 ;
- un justificatif s'ouvre ;
- une personne qui n'a accès qu'à une société ne voit que celle-là.

**Si tu as déjà créé ton compte super admin** : la reprise ne touche ni à lui, ni au rôle de
`admin`. Mais une société qui vient d'être reprise n'est pas donnée toute seule à l'administrateur
test : ouvre-la avec ton compte super admin, ou coche-la dans le profil de `admin`. Le plus simple
est de faire la reprise d'abord, et de séparer les comptes ensuite (voir « Super admin,
administrateur test et comptes classiques » dans le [README](README.md)).

Tu peux saisir des choses pour essayer. Ce que tu modifies dans la v2 de test sera remplacé par
les données de la v1 le jour de la bascule.

Ce que tu **crées** seulement dans la v2 (une société d'essai, un compte d'essai) n'est pas
effacé par la reprise : évite d'en créer, ou supprime-les avant de basculer.

## Étape 4 — Le jour de la bascule

Choisis un moment calme et préviens les personnes qui utilisent l'outil : il est indisponible
pendant l'opération.

1. **Vérifie un réglage de Coolify** : menu **Servers** › ton serveur › **Docker Cleanup**.
   L'effacement des volumes inutilisés (**Delete unused volumes**) doit être désactivé : c'est
   le réglage d'origine. Une fois la v1 arrêtée, son volume ne sert plus à aucun conteneur : avec
   cette option, Coolify finirait par l'effacer.
2. **Arrête la v1** : dans Coolify, ouvre la v1, clique sur **Stop** et confirme. Plus personne
   ne peut rien y saisir. Son volume, avec toutes ses données, reste en place.
3. **Coupe le déploiement automatique de la v1** : dans la v1, page **Advanced**, réglage
   **Auto deploy** : choisis **Manual deployments only** (ou décoche la case **Auto Deploy**).
   Sans cela, Coolify relancerait la v1 à la prochaine modification du code sur GitHub.
4. **Ouvre une ligne de commande sur le VPS** et recolle les blocs
   [Retrouve la v2](#2-retrouve-la-v2) et
   [Retrouve le volume de la v1](#3-retrouve-le-volume-de-la-v1).
5. **Garde une copie de la v1**, par sécurité :

   <!-- commandes : sauvegarde-v1 -->

   ```bash
   mkdir -p ~/copies-compta && chmod 700 ~/copies-compta
   docker run --rm -v "$V1":/d:ro alpine tar czf - -C /d . > ~/copies-compta/v1-$(date +%F).tar.gz
   gunzip -t ~/copies-compta/v1-$(date +%F).tar.gz && ls -lh ~/copies-compta
   ```

6. **Copie les données de la v1** : recolle le bloc
   [Copie les données de la v1 dans la v2](#4-copie-les-données-de-la-v1-dans-la-v2).
7. **Fais un essai à blanc**, avec ton accord pour remplacer ce que tes essais ont changé dans la
   v2 :

   <!-- commandes : essai-remplacer -->

   ```bash
   docker exec "$API" node dist/scripts/import-v1.js --source /tmp/v1 --essai --remplacer
   ```

   Le rapport doit commencer par `ESSAI À BLANC — rien n'a été écrit. La reprise est possible.`

8. **Lance la reprise** :

   <!-- commandes : reprise-remplacer -->

   ```bash
   docker exec "$API" node dist/scripts/import-v1.js --source /tmp/v1 --remplacer
   ```

   Le rapport doit commencer par `REPRISE RÉUSSIE`, et chaque ligne du contrôle des totaux doit
   finir par « identique ». **Si ce n'est pas le cas, ne bascule pas** : clique sur
   **Deploy** dans la v1, elle repart comme avant, et rien n'est perdu. Remets aussi son réglage
   **Auto deploy** comme il était.

9. **Efface la copie** : recolle le bloc [Efface la copie](#7-efface-la-copie).
10. **Branche la banque sur la v2**, si tu utilises Qonto : dans les **Environment Variables** de
    la v2, mets `QONTO_LOGIN` et `QONTO_SECRET_KEY` (les mêmes que dans la v1). Ils seront pris en
    compte au point suivant. Ou bien laisse-les vides, et saisis la clé dans la v2 une fois la
    bascule finie : **Société › Connexions**. C'est là aussi que chaque autre société connecte
    son propre compte Qonto.
11. **Donne l'adresse de la v1 à la v2**, dans cet ordre :
    - dans la v1, page **Domains** : remplace `compta.tondomaine.fr` par
      `v1.compta.tondomaine.fr`. La v1 reste arrêtée : cela sert seulement à libérer son
      adresse ;
    - dans la v2, page **Domains**, service **web** : remplace `v2.compta.tondomaine.fr` par
      `compta.tondomaine.fr`, en gardant le port `3000` ;
    - clique sur **Redeploy** dans la v2.

    Si Coolify affiche un avertissement de conflit d'adresse, c'est que l'adresse est encore
    notée sur l'autre appli : corrige-la d'abord.

12. **Vérifie** : ouvre `https://compta.tondomaine.fr`, connecte-toi, regarde tes sociétés. Si
    l'ancienne page s'affiche encore, recharge-la (Ctrl + F5).
13. **Fais une première copie de la v2** : bloc
    [Faire une copie maintenant](#faire-une-copie-maintenant).

Ensuite, dis aux personnes concernées que c'est fait. Pour elles, rien ne change : même adresse,
même identifiant, même mot de passe, même téléphone pour la double authentification. Elles ont
seulement à se reconnecter une fois.

**Après la bascule, ne relance plus jamais la reprise.** Avec `--remplacer`, elle remettrait les
données de la v1 à la place de tout ce qui a été saisi depuis.

**Ne supprime rien de la v1** tant que tu n'es pas sûr de toi, par exemple jusqu'à ta prochaine
déclaration de TVA faite avec la v2 : ni l'appli v1 dans Coolify (laisse-la arrêtée), ni son
volume, ni ses fichiers dans le dépôt GitHub (`server.js`, `public/`, `Dockerfile`). Coolify a
besoin des trois pour la relancer.

## Revenir à la v1

**Avant la bascule**, il n'y a rien à défaire : la v1 n'a jamais été touchée.

**Après la bascule**, la v1 est arrêtée, avec toutes ses données telles qu'elles étaient au
moment de l'arrêt. Pour y revenir :

1. dans la v2, page **Domains**, service **web** : remets `v2.compta.tondomaine.fr` (port
   `3000`), puis clique sur **Redeploy** ;
2. dans la v1, page **Domains** : remets `compta.tondomaine.fr` ;
3. dans la v1, clique sur **Deploy**.

La v1 repart exactement où elle s'était arrêtée. Si tu restes sur la v1, remets aussi son
réglage **Auto deploy** comme avant.

**Attention** : ce qui a été saisi dans la v2 après la bascule n'est pas dans la v1. Il n'existe
pas de retour automatique des données de la v2 vers la v1 : il faudrait les saisir à nouveau.
La v2 reste consultable à son adresse de test pour les retrouver. C'est pour cela qu'il vaut
mieux décider vite, dans les premiers jours.

### Si le volume de la v1 a disparu

Cela ne doit pas arriver. Mais si le volume de la v1 a été effacé, toutes ses données sont dans
la copie faite le jour de la bascule (`~/copies-compta/v1-…tar.gz`). La v1 étant arrêtée, donne
le nom complet de son volume (dans Coolify : la v1, page **Persistent Storage**) et le nom de la
copie :

```bash
V1=le-nom-complet-du-volume
COPIE_V1=~/copies-compta/v1-2027-01-15.tar.gz
```

<!-- commandes : restaurer-v1 -->

```bash
gunzip -t "$COPIE_V1" \
  && docker run --rm -i -v "$V1":/d alpine tar xzf - -C /d < "$COPIE_V1" \
  && echo "Données de la v1 remises dans leur volume."
```

Puis reprends les trois points ci-dessus.

## Les sauvegardes de la v2

### La copie automatique de chaque jour

Le service `sauvegarde` fait **une copie de la base par jour**, comme le dossier `sauvegardes` de
la v1. La copie est faite au début de la journée : elle contient donc les données de la veille
au soir. La toute première est faite dès que la v2 a démarré. Les copies de plus d'un mois sont
effacées, sauf celle du 1er de chaque mois, qui est gardée sans limite.

Pour voir les copies :

<!-- commandes : copies -->

```bash
docker exec "$COPIES" ls -lh /sauvegardes
```

Dans Coolify, le service `sauvegarde` passe à l'état « unhealthy » si aucune copie n'a été faite
depuis deux jours : c'est le signe qu'il faut regarder ses **Logs**.

Ces copies sont sur le même VPS que la v2 : elles protègent d'une erreur de saisie, pas d'une
panne du VPS. **Garde aussi une copie ailleurs.** Trois façons de faire, de la plus simple à la
plus manuelle :

- activer l'option **Backup automatisé** du VPS dans l'espace client OVH ;
- si ta version de Coolify a une page **Backups** dans l'appli : y ajouter une sauvegarde
  (**Storage backups**) du volume dont le nom finit par `_sauvegardes` et une autre du volume
  qui finit par `_fichiers`, vers un stockage extérieur. Ne choisis pas le volume `_postgres` :
  l'archive d'une base en marche peut être inutilisable, et le volume `_sauvegardes` est là pour
  ça ;
- faire une copie de temps en temps avec le bloc ci-dessous, et la rapatrier sur ton ordinateur.

### Faire une copie maintenant

Une copie complète, c'est deux fichiers : la base (toutes les fiches, les comptes, les réglages)
et les fichiers déposés (justificatifs, documents).

<!-- commandes : sauvegarde -->

```bash
mkdir -p ~/copies-compta && chmod 700 ~/copies-compta
docker exec "$BASE" pg_dump -U compta --no-owner --compress=6 compta > ~/copies-compta/base-$(date +%F).sql.gz
docker exec "$API" tar czf - -C /data . > ~/copies-compta/fichiers-$(date +%F).tar.gz
gunzip -t ~/copies-compta/base-$(date +%F).sql.gz ~/copies-compta/fichiers-$(date +%F).tar.gz && ls -lh ~/copies-compta
```

Pour rapatrier ces copies sur ton ordinateur, ouvre une **autre** ligne de commande, sur ton
ordinateur cette fois, et tape :

```
scp -r root@IP_DU_VPS:copies-compta .
```

Range ces fichiers en lieu sûr : ils contiennent toute ta comptabilité.

### Remettre une copie en place

À faire seulement si tu as perdu des données : **la base de la v2 est remplacée par la copie**,
et ce qui a été saisi depuis la copie est perdu. Fais d'abord une
[copie de l'état actuel](#faire-une-copie-maintenant), au cas où.

Les fichiers déposés d'abord (ils sont ajoutés, rien n'est effacé) :

```bash
COPIE_FICHIERS=~/copies-compta/fichiers-2027-01-15.tar.gz
```

<!-- commandes : restaurer-fichiers -->

```bash
gunzip -t "$COPIE_FICHIERS" \
  && docker exec -i "$API" tar xzf - -C /data < "$COPIE_FICHIERS" \
  && echo "Fichiers remis en place."
```

Puis la base. Le site est arrêté pendant l'opération, qui dure moins d'une minute. La copie est
chargée d'un seul coup : si une erreur s'affiche, la base reste vide et rien ne redémarre.
Corrige (le plus souvent, un mauvais nom de fichier) et recolle le bloc.

```bash
COPIE_BASE=~/copies-compta/base-2027-01-15.sql.gz
```

<!-- commandes : restaurer-base -->

```bash
gunzip -t "$COPIE_BASE" \
  && docker stop "$SITE" "$API" \
  && docker exec "$BASE" dropdb -U compta --force compta \
  && docker exec "$BASE" createdb -U compta compta \
  && gunzip -c "$COPIE_BASE" | docker exec -i "$BASE" psql -U compta -d compta -q -1 -v ON_ERROR_STOP=1 > /dev/null \
  && docker exec "$MEMOIRE" redis-cli flushall \
  && docker start "$API" "$SITE" \
  && echo "Base remise en place : la v2 redémarre."
```

Pour repartir d'une copie automatique, sors-la d'abord de son volume, puis utilise-la comme
`COPIE_BASE` :

```bash
docker cp "$COPIES":/sauvegardes/compta-2027-01-15.sql.gz ~/copies-compta/
COPIE_BASE=~/copies-compta/compta-2027-01-15.sql.gz
```

## Être prévenu par mail

Quand un client ou un comptable t'écrit par le bouton « Aide » et que tu n'as pas lu son message au
bout de deux minutes, la v2 peut t'envoyer un mail. Il lui faut une boîte mail pour l'envoyer. Dans
Coolify, page **Environment Variables**, remplis :

| Nom                        | Chez OVH                         | Chez Gmail                                                                                                    |
| -------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `COMPTA_MAIL_SERVEUR`      | `ssl0.ovh.net`                   | `smtp.gmail.com`                                                                                              |
| `COMPTA_MAIL_ADRESSE`      | l'adresse de la boîte, en entier | ton adresse Gmail                                                                                             |
| `COMPTA_MAIL_MOT_DE_PASSE` | le mot de passe de cette boîte   | un « mot de passe d'application » (compte Google, une fois la validation en deux étapes activée), pas le tien |

Laisse `COMPTA_MAIL_PORT` vide : c'est 465, le bon pour ces deux-là. Redéploie, puis dans la v2 :
**Super admin**, **Support**, **Réglages**. Mets l'adresse à prévenir et clique sur « Enregistrer et
envoyer un mail d'essai ». S'il ne part pas, l'écran dit ce qu'il faut corriger.

## Mettre à jour la v2 plus tard

Comme pour la v1 : une fois une modification fusionnée dans `main`, clique sur **Redeploy** dans
la v2 (ou laisse Coolify le faire tout seul s'il est réglé ainsi). Au démarrage, la v2 met
elle-même sa base à jour. Tes données, dans les volumes, ne sont pas touchées.

## Si ça ne marche pas

| Ce que tu vois                                                                                        | Ce qu'il faut faire                                                                                                              |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Coolify refuse de déployer, ou le déploiement s'arrête sur « required variable … is missing a value » | `POSTGRES_PASSWORD`, `AUTH_SECRET` ou `COMPTA_PASSWORD` est vide : remplis-la dans **Environment Variables**, puis **Redeploy**. |
| Page « no available server » ou « Bad Gateway »                                                       | Le site n'a pas démarré, ou le port `3000` manque à l'adresse du service **web** (page **Domains**). Regarde l'onglet **Logs**.  |
| Le bloc « Retrouve la v2 » n'affiche pas cinq identifiants                                            | La v2 n'est pas complètement démarrée. Regarde son état et ses **Logs** dans Coolify, puis recolle le bloc.                      |
| Le bloc « Retrouve le volume de la v1 » n'affiche aucun nom, ou plusieurs                             | Recopie le nom complet du volume depuis la page **Persistent Storage** de la v1 : `V1=le-nom-complet`.                           |
| La reprise répond que le dossier « ne ressemble pas aux données de la v1 »                            | La copie est vide : le volume n'était pas le bon. Reprends au [point 3](#3-retrouve-le-volume-de-la-v1).                         |
| « La société … a été modifiée pendant la reprise »                                                    | Quelqu'un utilisait la v2 au même moment. Rien n'a été écrit : relance la commande.                                              |
| `REPRISE REFUSÉE`                                                                                     | Voir [Si la reprise est refusée](#si-la-reprise-est-refusée).                                                                    |
| Après la reprise, le téléphone de double authentification n'est plus reconnu                          | `COMPTA_2FA` n'a pas la même valeur que dans la v1, ou `AUTH_SECRET` a été changé depuis la reprise : remets l'ancienne valeur.  |
| Tu as oublié le mot de passe de l'administrateur principal                                            | Change `COMPTA_PASSWORD` dans **Environment Variables**, puis **Redeploy**.                                                      |
| Tu n'arrives plus à entrer avec ton compte super admin (mot de passe ou téléphone perdu)              | Même chose : `admin` retrouve tous ses droits avec le nouveau mot de passe, et peut te redonner un accès.                        |

## Ce qui est vérifié automatiquement, et ce qui ne l'est pas

À chaque modification du code, GitHub Actions rejoue toute la bascule avec des données
inventées, **en tapant les commandes de ce guide telles qu'elles sont écrites ici** :

1. la vraie v1 est lancée dans son image de production et remplie (deux sociétés, un compte, un
   fichier) ;
2. elle est arrêtée, ses données sont copiées, puis reprises dans la v2 ;
3. la v2 est interrogée : mêmes fiches, même mot de passe, mêmes droits, même fichier ;
4. la copie automatique du jour est relue : elle contient bien les données reprises ;
5. la v2 est sauvegardée, vidée, puis remise en place à partir de sa copie, et interrogée à
   nouveau ;
6. la v1 est relancée : elle rend exactement les mêmes données qu'avant ;
7. le volume de la v1 est effacé, reconstruit à partir de sa copie, et la v1 relancée rend
   encore les mêmes données.

Ce qui n'a **pas** pu être essayé automatiquement : les écrans de Coolify eux-mêmes, et ton VPS.
Les écrans et le comportement de Coolify (noms des volumes, variables obligatoires, bouton
**Stop**) sont décrits d'après sa documentation officielle et son code de décembre 2026 : sur ta
version, le nom d'un bouton ou d'un champ peut être un peu différent. C'est pour cela que la v2
s'installe d'abord à une adresse de test.
