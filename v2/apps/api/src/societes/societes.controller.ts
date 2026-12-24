import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { Administrateur, CompteConnecte, Contexte } from '../commun/decorateurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import { Journal } from '../securite/journal.service';
import { type ResumeSociete, SocietesService } from './societes.service';

const schemaAjout = z.object({ nom: z.unknown() }).partial();

@Controller('societes')
export class SocietesController {
  constructor(
    private readonly societes: SocietesService,
    private readonly journal: Journal,
  ) {}

  /** Les sociétés que le compte connecté peut ouvrir. */
  @Get()
  liste(@CompteConnecte() compte: Compte): Promise<ResumeSociete[]> {
    return this.societes.visibles(compte);
  }

  /** Ajoute une société vide. */
  @Administrateur('Seul un super administrateur peut ajouter une société')
  @Post()
  @HttpCode(200)
  async ajouter(
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ id: string }> {
    const { nom } = valider(schemaAjout, corps ?? {});
    const id = await this.societes.ajouter(nom, compte);
    await this.journal.noter(
      {
        type: 'societe',
        motif: 'société ajoutée',
        identifiant: compte.identifiant,
        utilisateurId: compte.id,
        societeId: id,
      },
      origine,
    );
    return { id };
  }
}
