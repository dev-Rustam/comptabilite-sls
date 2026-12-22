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
    ]);
  },
};

export default nextConfig;
