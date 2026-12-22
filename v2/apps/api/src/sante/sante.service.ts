import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export interface EtatSante {
  ok: boolean;
  base: boolean;
  redis: boolean;
}

/** Vérifie que l'API peut joindre sa base et Redis. */
@Injectable()
export class SanteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async etat(): Promise<EtatSante> {
    const [base, redis] = await Promise.all([this.baseRepond(), this.redisRepond()]);
    return { ok: base && redis, base, redis };
  }

  private async baseRepond(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  private async redisRepond(): Promise<boolean> {
    try {
      return (await this.redis.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }
}
