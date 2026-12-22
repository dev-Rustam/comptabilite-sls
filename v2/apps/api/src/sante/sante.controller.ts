import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { type EtatSante, SanteService } from './sante.service';

/** Adresse de surveillance, appelée par Docker et Coolify (comme `/health` en v1). */
@Controller('health')
export class SanteController {
  constructor(private readonly sante: SanteService) {}

  @Get()
  async etat(): Promise<EtatSante> {
    const etat = await this.sante.etat();
    if (!etat.ok) throw new ServiceUnavailableException(etat);
    return etat;
  }
}
