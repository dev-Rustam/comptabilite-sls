# Installer Ma compta avec Coolify

Coolify construit l'appli à partir du `Dockerfile`, s'occupe du HTTPS et la relance toute seule si elle s'arrête. Il te faut :
- Coolify installé sur ton VPS OVH ;
- un compte GitHub (gratuit) ;
- un sous-domaine qui pointe vers ton VPS, par exemple `compta.tondomaine.fr`.

Compte environ 15 minutes.

## 1. Fais pointer ton sous-domaine vers le VPS

Dans ton espace client OVH : **Noms de domaine › ton domaine › Zone DNS**. Ajoute un enregistrement **A** :
- sous-domaine : `compta`
- cible : l'adresse IP de ton VPS

## 2. Mets le code sur GitHub, en dépôt privé

1. Sur github.com, clique sur **New repository**, nomme-le `ma-compta` et coche **Private**. C'est important : c'est ta compta.
2. Sur la page du dépôt vide, clique sur **uploading an existing file**.
3. Dézippe `ma-compta-vps.zip` et glisse **le contenu** du dossier (`Dockerfile`, `server.js`, le dossier `public`, etc.), pas le dossier lui-même.
4. Clique sur **Commit changes**.

## 3. Crée l'appli dans Coolify

1. Dans Coolify : **Projects › ton projet › + New › Private Repository (with GitHub App)**. Si Coolify n'est pas encore relié à GitHub, il te guide pour installer l'appli GitHub. Autorise seulement le dépôt `ma-compta`.
2. Choisis le dépôt `ma-compta`, branche `main`.
3. **Build Pack** : choisis **Dockerfile**.
4. **Ports Exposes** : `3000`.
5. **Domains** : `https://compta.tondomaine.fr`. Avec `https://`, Coolify crée le certificat tout seul.

## 4. Mets ton mot de passe

Onglet **Environment Variables** › ajoute :

| Nom | Valeur |
|---|---|
| `COMPTA_PASSWORD` | un mot de passe long, au moins 10 caractères, idéalement une phrase |

## 5. Garde tes données quand l'appli est mise à jour (obligatoire)

Onglet **Persistent Storage** › **+ Add** › **Volume** :
- Name : `ma-compta-data`
- Destination Path : `/data`

**Sans ce volume, tu perds toutes tes factures et tes justificatifs à chaque redéploiement.**

## 6. Déploie

Clique sur **Deploy**. Après une minute environ, ouvre `https://compta.tondomaine.fr` et entre ton mot de passe. Commence par l'onglet **Société**.

---

## Sauvegardes

- Dans le volume `/data`, tu as `db.json` (factures, achats, banque, réglages), `justificatifs/` (tes PDF et photos) et `sauvegardes/` (une copie automatique par jour).
- Ces copies restent sur le même VPS. **Garde aussi une copie ailleurs.** Le plus simple est d'activer l'option **Backup automatisé** du VPS dans l'espace client OVH. Sinon, fais une copie à la main, comme ci-dessous.

### Faire une copie à la main

1. Ouvre une ligne de commande sur le VPS (sous Windows, dans « Invite de commandes ») :

   ```
   ssh root@IP_DU_VPS
   ```

2. Retrouve le nom exact du volume (Coolify met un identifiant devant `ma-compta-data`) :

   ```bash
   VOLUME=$(docker volume ls -q --filter name=ma-compta-data)
   echo "Volume : $VOLUME"
   ```

   Un seul nom doit s'afficher. S'il n'y en a aucun, ou plusieurs, recopie le nom complet affiché dans l'onglet **Persistent Storage** de l'appli : `VOLUME=le-nom-complet`.

3. Fais la copie et vérifie-la :

   ```bash
   mkdir -p ~/copies-compta && chmod 700 ~/copies-compta
   COPIE=~/copies-compta/v1-$(date +%F).tar.gz
   docker run --rm -v "$VOLUME":/d:ro alpine tar czf - -C /d . > "$COPIE"
   tar tzf "$COPIE" | grep -x './db.json' && ls -lh "$COPIE"
   ```

   La réponse doit contenir `./db.json`. Sinon, la copie ne vaut rien : le nom du volume n'est pas le bon, reprends au point 2.

4. Rapatrie la copie. Ouvre une **autre** ligne de commande, sur ton ordinateur cette fois :

   ```
   scp -r root@IP_DU_VPS:copies-compta .
   ```

Range ces fichiers en lieu sûr : ils contiennent toute ta comptabilité.

## Changer le mot de passe

Modifie `COMPTA_PASSWORD` dans **Environment Variables**, puis clique sur **Redeploy**.

## Mettre à jour l'outil plus tard

Remplace le fichier sur GitHub (par exemple `public/index.html`), puis clique sur **Redeploy** dans Coolify. Tes données dans le volume ne sont pas touchées.

## Si ça ne marche pas

- Onglet **Logs** de l'appli dans Coolify.
- Le message « définis un mot de passe d'au moins 10 caractères » veut dire que `COMPTA_PASSWORD` est absent ou trop court.
- Une page « no available server » veut dire que l'appli n'a pas démarré : vérifie le port `3000` et regarde les logs.

## Connecter ta banque Qonto (recommandé)

Avec la connexion Qonto, tu n'as plus de relevé à importer : les opérations, les justificatifs que tu joins dans l'appli Qonto et les factures fournisseurs (y compris les factures électroniques) arrivent tout seuls, toutes les 30 minutes.

1. Dans Qonto (sur ordinateur) : **Paramètres › Intégrations et partenariats › Clé API**. Note l'**identifiant** (sign-in) et clique sur **Générer** pour obtenir la **clé secrète**. Seul un propriétaire ou un administrateur du compte peut le faire.
2. Dans Coolify, onglet **Environment Variables**, ajoute :

| Nom | Valeur |
|---|---|
| `QONTO_LOGIN` | l'identifiant Qonto |
| `QONTO_SECRET_KEY` | la clé secrète |

3. Clique sur **Redeploy**. Dans l'onglet **Banque**, le cadre « Connexion Qonto » affiche « Connectée » et la date de la dernière synchronisation. Le bouton « Synchroniser maintenant » force une mise à jour.

La clé secrète donne accès à ton compte bancaire en lecture : ne la partage avec personne et ne la mets jamais dans GitHub, seulement dans Coolify. Si tu as déjà importé des relevés CSV, les opérations ne sont pas créées en double.

## Lecture par l'IA en secours (facultatif, payant à l'usage)

Quand une photo ou un PDF n'arrive pas à être lu par la lecture classique, ton serveur peut demander à l'IA Claude de le lire et de retrouver le paiement correspondant dans ta banque. C'est facturé par Anthropic à l'usage, à part de ton abonnement Claude.

1. Va sur **console.anthropic.com** et crée un compte (tu peux utiliser la même adresse e-mail).
2. Dans **Billing** (Facturation), ajoute une carte bancaire et achète un petit crédit, par exemple 5 $. Tu peux aussi fixer une limite de dépense mensuelle.
3. Dans **API Keys**, crée une clé et copie-la.
4. Dans Coolify, **Environment Variables**, ajoute `ANTHROPIC_API_KEY` avec cette clé, puis **Redeploy**.

Dans l'onglet Justificatifs, la phrase « l'IA (Claude) prend le relais » confirme que c'est actif, et un bouton « Lire avec l'IA » apparaît dans la fenêtre « Corriger ». Les documents lus par l'IA sont envoyés à Anthropic pour être lus. Sans clé, tout le reste fonctionne normalement.

## Plusieurs sociétés et accès

- La liste en haut de l'écran donne toutes tes sociétés. « + Ajouter une société » en crée une nouvelle, qui s'ouvre dans un nouvel onglet avec sa propre comptabilité. La première société garde ses données dans `/data/db.json` ; les autres sont dans `/data/societes/`.
- Tu te connectes en administrateur : identifiant vide, mot de passe `COMPTA_PASSWORD`. Tu vois toutes les sociétés.
- Onglet Société, « Accès à tes dossiers » : crée un identifiant pour chaque client (il ne voit que sa société) ou pour ton comptable (les sociétés que tu coches, en lecture seule si tu veux). Les comptes sont dans `/data/utilisateurs.json`, avec les mots de passe chiffrés.

## DSN

Social → Paie → « Importer une DSN » : donne le fichier DSN produit par EBP. Le logiciel met à jour les fiches des salariés, fait les bulletins du mois et compare le net calculé avec le net déclaré.
