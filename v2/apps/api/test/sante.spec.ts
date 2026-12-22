import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { Appli } from './appli';

describe('GET /health', () => {
  let appli: Appli;

  beforeAll(async () => {
    appli = await Appli.demarrer();
  });

  afterAll(async () => {
    await appli.fermer();
  });

  it('répond ok sans connexion quand la base et Redis sont joignables', async () => {
    const reponse = await request(appli.app.getHttpServer()).get('/health').expect(200);
    expect(reponse.body).toEqual({ ok: true, base: true, redis: true });
  });

  it('répond 503 quand la base ne répond plus', async () => {
    const prisma = appli.app.get(PrismaService);
    const original = prisma.$queryRaw.bind(prisma);
    prisma.$queryRaw = (() => Promise.reject(new Error('base coupée'))) as typeof prisma.$queryRaw;
    try {
      const reponse = await request(appli.app.getHttpServer()).get('/health').expect(503);
      expect(reponse.body).toMatchObject({ ok: false, base: false, redis: true });
    } finally {
      prisma.$queryRaw = original;
    }
  });
});
