#!/bin/sh
# Démarrage de l'API dans son conteneur : met d'abord la base à jour
# (migrations Prisma), puis lance le serveur.
set -e
npx prisma migrate deploy
exec node dist/main.js
