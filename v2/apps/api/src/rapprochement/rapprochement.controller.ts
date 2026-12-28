import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { PeutFaire } from '../commun/decorateurs';
import { RapprochementService } from './rapprochement.service';

@Controller('societes/:societeId')
export class RapprochementController {
  constructor(private readonly rapprochement: RapprochementService) {}

  /** Lance le rapprochement tout de suite (comme `/api/rapprocher` en v1). */
  @PeutFaire('banque')
  @Post('rapprocher')
  @HttpCode(200)
  async rapprocher(@Param('societeId') societeId: string): Promise<{ rattachees: number }> {
    return { rattachees: await this.rapprochement.rapprocher(societeId) };
  }
}
