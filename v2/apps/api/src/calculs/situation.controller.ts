import {
  type Droits,
  depuisBanque,
  dossierSituation,
  listeBis,
  nomSituation,
} from '@compta/engine';
import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  type StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import {
  AussiSituationSeule,
  CompteConnecte,
  Droit,
  MesDroits,
  Situation,
} from '../commun/decorateurs';
import { Horloge } from '../commun/horloge';
import type { Compte } from '../commun/requete';
import { valider } from '../commun/validation';
import { DossierService } from '../dossier/dossier.service';
import { envoyer, lireDocument, rendreDocument } from './demande';
import { ExportsService } from './exports.service';

const schemaListe = z.object({ mois: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });

/**
 * L'onglet Situation : la comptabilité faite seulement avec Banque bis. La garde a déjà vérifié
 * l'accès à la société, et que le super administrateur a ouvert l'onglet à ce compte.
 *
 * Les lignes de Banque bis s'écrivent par `modifications`, comme tout le dossier.
 */
@Situation()
@AussiSituationSeule()
@Droit('verifie-sur-place')
@Controller('societes/:societeId/situation')
export class SituationController {
  constructor(
    private readonly dossiers: DossierService,
    private readonly exports: ExportsService,
    private readonly horloge: Horloge,
  ) {}

  /**
   * Ajoute à Banque bis les opérations de Banque qui n'y sont pas encore, avec leur classement. Ce qui
   * est déjà dans Banque bis ne change pas, et Banque non plus.
   */
  @Post('reprise')
  @HttpCode(200)
  async reprendre(@Param('societeId') societeId: string): Promise<{ ajoutees: number }> {
    return {
      ajoutees: await this.dossiers.transformer(societeId, (d) => {
        const { modifications, ajoutees } = depuisBanque(d);
        return { modifications, resultat: ajoutees };
      }),
    };
  }

  /** Les mêmes documents que ceux de Comptabilité, faits avec Banque bis. */
  @Get('exports/:document')
  async document(
    @Param('societeId') societeId: string,
    @Param('document') document: string,
    @Query() requete: unknown,
    @Res({ passthrough: true }) reponse: Response,
    @MesDroits() droits: Droits | null,
    @CompteConnecte() compte: Compte,
  ): Promise<StreamableFile | { nom: string; lignes: unknown[][] }> {
    const quoi = lireDocument(document);
    const { dossier } = await this.dossiers.lirePour(societeId, droits, compte.situation);
    const rendu = rendreDocument(
      this.exports,
      this.horloge,
      dossierSituation(dossier),
      quoi,
      requete,
    );
    const nomme = { ...rendu, nom: nomSituation(rendu.nom) };
    return 'contenu' in nomme ? envoyer(reponse, nomme) : nomme;
  }

  /** La liste d'un mois à cocher avec les papiers : numéro, date, nom, montant (`?mois=2026-03`). */
  @Get('liste')
  async liste(
    @Param('societeId') societeId: string,
    @Query() requete: unknown,
    @Res({ passthrough: true }) reponse: Response,
    @MesDroits() droits: Droits | null,
    @CompteConnecte() compte: Compte,
  ): Promise<StreamableFile> {
    const { mois } = valider(schemaListe, requete, 'invalid_argument');
    const { dossier } = await this.dossiers.lirePour(societeId, droits, compte.situation);
    const { titre, lignes } = listeBis(dossier, mois);
    return envoyer(
      reponse,
      this.exports.lignesPdf(
        dossier,
        titre,
        lignes,
        this.horloge.aujourdhui(),
        `pieces-${mois}.pdf`,
      ),
    );
  }
}
