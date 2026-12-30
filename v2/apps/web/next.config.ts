import path from 'node:path';
import type { NextConfig } from 'next';
import { ENTETES_SECURITE } from './src/lib/securite/csp';

const nextConfig: NextConfig = {
  // image Docker légère : Next ne garde que les fichiers dont il a besoin
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '..', '..'),
  poweredByHeader: false,
  reactStrictMode: true,
  // le lint tourne une seule fois, pour tout le dépôt (`npm run lint`)
  eslint: { ignoreDuringBuilds: true },
  // en-têtes de sécurité sur toutes les réponses, fichiers statiques compris ;
  // la politique de contenu (CSP) et HSTS sont posés page par page (`src/middleware.ts`)
  headers() {
    return Promise.resolve([
      {
        source: '/:chemin*',
        headers: Object.entries(ENTETES_SECURITE).map(([key, value]) => ({ key, value })),
      },
      {
        // Le support en direct : chaque message doit passer dès qu'il est écrit. Le proxy de Coolify
        // (Traefik) compresse les réponses, et garde les petits messages en réserve pour cela ; il
        // laisse tranquille une réponse qui annonce déjà son encodage, ici « aucun ». À poser ici :
        // Next retire cet en-tête des réponses d'une route.
        source: '/api/compta/:avant*/support/direct',
        headers: [
          { key: 'Content-Encoding', value: 'identity' },
          { key: 'X-Accel-Buffering', value: 'no' }, // la même demande, pour nginx
        ],
      },
    ]);
  },
};

export default nextConfig;
