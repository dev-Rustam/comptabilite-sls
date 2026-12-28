import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { CompteConnecte, Contexte, PeutFaire, PeutVoir, Public } from '../commun/decorateurs';
import { invalide } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import { type AccueilDepot, DepotsService, type VueLien } from './depots.service';

const schemaCreation = z.object({ personne: z.string().max(200).default('') });

/** En-tête qui porte le jeton du lien : il n'est jamais dans l'adresse, donc dans aucun journal. */
export const ENTETE_LIEN = 'x-depot';
/** Ce que la personne a tapé, en JSON encodé : le corps de la requête est le fichier lui-même. */
export const ENTETE_SAISIE = 'x-depot-saisie';

const texte = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : '');
const decoder = (v: string | string[] | undefined): string => {
  try {
    return decodeURIComponent(texte(v));
  } catch {
    return '';
  }
};

/** Les liens d'une société. La garde a déjà vérifié la session, la société et la lecture seule. */
@Controller('societes/:societeId/liens-depot')
export class LiensDepotController {
  constructor(private readonly depots: DepotsService) {}

  @PeutVoir('justificatifs')
  @Get()
  lister(@Param('societeId') societeId: string): Promise<VueLien[]> {
    return this.depots.lister(societeId);
  }

  @PeutFaire('justificatifs')
  @Post()
  @HttpCode(200)
  creer(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<VueLien & { jeton: string }> {
    const { personne } = valider(schemaCreation, corps, 'invalid_argument');
    return this.depots.creer(societeId, personne, compte, origine);
  }

  @PeutFaire('justificatifs')
  @Delete(':id')
  @HttpCode(200)
  async arreter(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<{ ok: true }> {
    await this.depots.arreter(societeId, id, compte, origine);
    return { ok: true };
  }
}

/** Le dépôt lui-même, ouvert sans compte : c'est le jeton du lien qui donne le droit d'envoyer. */
@Controller('depot')
@Public()
export class DepotController {
  constructor(private readonly depots: DepotsService) {}

  @Get()
  accueil(@Req() requete: Request, @Contexte() { ip }: ContexteRequete): Promise<AccueilDepot> {
    return this.depots.accueil(texte(requete.headers[ENTETE_LIEN]), ip);
  }

  @Post()
  @HttpCode(200)
  deposer(@Req() requete: Request, @Contexte() { ip }: ContexteRequete): Promise<{ recu: true }> {
    let saisie: unknown;
    try {
      saisie = JSON.parse(decoder(requete.headers[ENTETE_SAISIE]));
    } catch {
      saisie = null;
    }
    if (typeof saisie !== 'object' || saisie === null || Array.isArray(saisie))
      throw invalide('Saisie non valable', 'invalid_argument');
    return this.depots.deposer(
      texte(requete.headers[ENTETE_LIEN]),
      ip,
      decoder(requete.headers['x-filename']).slice(0, 200),
      saisie as Record<string, unknown>,
      requete,
    );
  }
}
