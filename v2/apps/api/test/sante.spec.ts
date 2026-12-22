import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('GET /health', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('répond ok quand la base et Redis sont joignables', async () => {
    const reponse = await request(app.getHttpServer()).get('/health').expect(200);
    expect(reponse.body).toEqual({ ok: true, base: true, redis: true });
  });

  it('répond 503 quand la base ne répond plus', async () => {
    const prisma = app.get(PrismaService);
    await prisma.$disconnect();
    const original = prisma.$queryRaw.bind(prisma);
    prisma.$queryRaw = (() => Promise.reject(new Error('base coupée'))) as typeof prisma.$queryRaw;
    try {
      const reponse = await request(app.getHttpServer()).get('/health').expect(503);
      expect(reponse.body).toMatchObject({ ok: false, base: false, redis: true });
    } finally {
      prisma.$queryRaw = original;
    }
  });
});
