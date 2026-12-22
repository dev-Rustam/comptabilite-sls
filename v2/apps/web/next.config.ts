import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // image Docker légère : Next ne garde que les fichiers dont il a besoin
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '..', '..'),
  poweredByHeader: false,
  reactStrictMode: true,
  // le lint tourne une seule fois, pour tout le dépôt (`npm run lint`)
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
