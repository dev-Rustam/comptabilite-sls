# Sécurité de Ma compta

## Ce que fait le logiciel

- **Rien n'est servi sans connexion.** Le code de l'application est réparti en 14 fichiers (une page HTML sans code, une feuille de style, 12 fichiers de programme). Ces fichiers, les données et les justificatifs ne sont envoyés qu'après la connexion. Un visiteur non connecté ne voit que la page de connexion.
- **Aucun code dans la page.** La politique de sécurité du navigateur n'autorise que les fichiers de programme du serveur, plus les bibliothèques PDF de cdnjs. Un code malveillant glissé dans une facture, un libellé bancaire ou un nom de client ne peut pas s'exécuter.
- **Double authentification (TOTP)** : désactivée pour l'instant. Pour la remettre, ajoute `COMPTA_2FA=1` dans les variables de Coolify puis redéploie. Elle s'active alors dans Société, puis « Sécurité de mon compte ». Ensuite, il faut le mot de passe et le code à 6 chiffres du téléphone (Google Authenticator, Microsoft Authenticator, Authy). 10 codes de secours, à usage unique, sont fournis.
- **Attaques de mots de passe.**
  - Au bout de 10 échecs en 15 minutes, l'adresse IP est bloquée.
  - Au bout de 20 échecs, le compte est bloqué, quelle que soit l'adresse IP.
  - Chaque échec impose une pause.
  - L'adresse IP prise en compte est celle que fournit le proxy de Coolify. Celle qu'un attaquant pourrait inventer est ignorée.
- **Mots de passe** : ils sont chiffrés avec scrypt et un sel par compte, jamais stockés en clair.
- **Sessions** : le cookie est signé (HMAC-SHA256), HttpOnly, Secure et SameSite=Strict. « Déconnecter tous mes autres appareils » invalide toutes les autres sessions. Changer le mot de passe d'un utilisateur le déconnecte aussi partout.
- **Protection contre les requêtes forgées** : toute modification doit venir de la page elle-même (en-tête `x-compta`).
- **En-têtes de sécurité** :
  - politique de contenu stricte (CSP) ;
  - HSTS (HTTPS obligatoire) ;
  - interdiction d'afficher le site dans un cadre ;
  - `nosniff`, Permissions-Policy et COOP/CORP.
- **Fichiers déposés** :
  - le contenu doit correspondre à l'extension, donc une page web déguisée en PDF est refusée ;
  - chaque fichier est rattaché à sa société, et un client ne peut pas ouvrir les fichiers d'une autre société ;
  - les images et les fichiers XML sont servis dans un bac à sable ;
  - les fichiers Word et Excel sont proposés en téléchargement, jamais ouverts dans le site.
- **Comptes** : chacun peut créer son compte depuis la page de connexion (« Créer un compte »). Sa société est créée en même temps, et il ne voit que celle-là. Pour fermer les inscriptions, ajoute `COMPTA_INSCRIPTION=0` dans Coolify. Au plus 5 inscriptions par heure et par adresse IP.
- **Accès** : les super administrateurs (l'administrateur principal et les comptes passés « Super admin ») voient toutes les sociétés et tous les comptes. Un client ne voit que sa ou ses sociétés, et le comptable ne voit que les sociétés autorisées, éventuellement en lecture seule. Changer le rôle d'un compte ferme ses sessions ouvertes.
- **Rafales de requêtes** : au-delà de 900 requêtes par minute et par adresse IP, les requêtes sont refusées. Des délais maximum protègent contre les connexions lentes.
- **Journal des connexions** : il garde les réussites, les échecs, les adresses IP et les appareils. L'administrateur le consulte dans « Sécurité de mon compte ».
- **Secrets** : les clés Qonto et Anthropic et le mot de passe administrateur restent dans les variables d'environnement de Coolify, jamais dans GitHub ni dans le navigateur.

## À faire une fois sur le serveur OVH

1. **Mot de passe administrateur long** : dans Coolify, mets dans `COMPTA_PASSWORD` au moins 16 caractères, sans mot du dictionnaire. Active ensuite la double authentification dans le logiciel.
2. **Connexion SSH par clé uniquement** : ajoute ta clé publique, puis dans `/etc/ssh/sshd_config` :
   ```
   PasswordAuthentication no
   PermitRootLogin prohibit-password
   ```
   puis `systemctl restart ssh`. Teste une nouvelle connexion avant de fermer la session en cours.
3. **Pare-feu** : n'ouvre que le nécessaire.
   ```
   ufw default deny incoming
   ufw allow 22/tcp
   ufw allow 80/tcp
   ufw allow 443/tcp
   ufw enable
   ```
   Le tableau de bord de Coolify écoute sur le port 8000. Donne-lui un nom de domaine en HTTPS dans les réglages de Coolify, puis n'ouvre pas 8000. Docker peut contourner ufw pour les ports qu'il publie : vérifie depuis l'extérieur avec `nmap ton-ip` que seuls 22, 80 et 443 répondent.
4. **Fail2ban** contre les attaques SSH : `apt install fail2ban`. La configuration par défaut protège SSH.
5. **Mises à jour automatiques** : `apt install unattended-upgrades` puis `dpkg-reconfigure -plow unattended-upgrades`. Mets aussi Coolify à jour depuis son tableau de bord.
6. **Double authentification partout** : Coolify (Settings, puis Two-factor), GitHub, OVH et Qonto.
7. **Sauvegardes hors du serveur** : le dossier `/data` contient toutes tes données. Le logiciel en fait une copie chaque jour, mais sur le même disque. Active les sauvegardes automatiques d'OVH, ou une sauvegarde S3 du volume dans Coolify.
8. **Clés d'API** : si une clé (Qonto, Anthropic) a pu être vue par quelqu'un d'autre, régénère-la chez le fournisseur et remplace-la dans Coolify.
