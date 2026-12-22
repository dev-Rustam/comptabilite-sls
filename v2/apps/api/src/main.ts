import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { Configuration } from './config/configuration';

async function demarrer(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  const { PORT } = app.get(Configuration).env;
  await app.listen(PORT, '0.0.0.0');
}

void demarrer();
