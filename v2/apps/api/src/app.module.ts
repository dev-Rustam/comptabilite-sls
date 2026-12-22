import { Module } from '@nestjs/common';
import { ConfigurationModule } from './config/configuration';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { SanteModule } from './sante/sante.module';

@Module({
  imports: [ConfigurationModule, PrismaModule, RedisModule, SanteModule],
})
export class AppModule {}
