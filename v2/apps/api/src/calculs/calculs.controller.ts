import {
  DOCUMENTS_EXPORT,
  type DocumentExport,
  FORMATS_EXPORT,
  type Salarie,
  type TypeExport,
  calcBulletin,
  fichePlaquette,
  preparerPlaquette,
} from '@compta/engine';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { SansEcriture } from '../commun/decorateurs';
import { introuvable } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import { valider } from '../commun/validation';
import { DossierService } from '../dossier/dossier.service';
import { NOMS_CALCULS, type Periode, calculer, estCalcul } from './calculs';
import { DOCUMENTS, ExportsService, type Telechargement } from './exports.service';

const entier = (min: number, max: number): z.ZodType<number, z.ZodTypeDef, unknown> =>
  z.coerce.number().int().min(min).max(max);

/** `?annee=2026&trimestre=2` (trimestre 0 ou absent : l'année entière). */
const schemaPeriode = z.object({
  annee: entier(1900, 2200).optional(),
  trimestre: entier(0, 4).optional(),
});

/**
 * `?format=` et, pour la plaquette seulement, la présentation tapée juste avant
 * de la créer : elle sert à ce tirage sans rien enregistrer, ce qui permet à un
 * compte en lecture seule de faire sa plaquette, comme en v1.
 */
const schemaExport = schemaPeriode.extend({
  format: z.enum(['pdf', 'csv', 'json']).optional(),
  presentation: z.string().max(4000).optional(),
  dirigeant: z.string().max(300).optional(),
  creation: z.string().max(40).optional(),
  demande: z.string().max(1000).optional(),
});

const schemaArchive = z.object({ mode: z.enum(['att', 'cur', 'tout']).optional() });

const fiche = z.custom<Record<string, unknown>>(
  (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
);

/** Un bulletin à calculer : le salarié, les variables du mois, et des taux si on veut les essayer. */
const schemaBulletin = z.object({
  salarie: fiche,
  variables: fiche.optional(),
  taux: fiche.optional(),
});

/** Nom de fichier pour l'en-tête de téléchargement (repli sans accents, puis le vrai nom). */
function disposition(nom: string): string {
  const simple = nom
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._()-]+/g, '_');
  return `attachment; filename="${simple}"; filename*=UTF-8''${encodeURIComponent(nom)}`;
}

function envoyer(reponse: Response, f: Telechargement): StreamableFile {
  reponse.setHeader('Content-Type', f.type);
  reponse.setHeader('Content-Length', String(f.contenu.length));
  reponse.setHeader('Content-Disposition', disposition(f.nom));
  return new StreamableFile(f.contenu);
}

/**
 * Calculs et téléchargements d'une société. L'accès à la société est vérifié
 * par la garde avant d'arriver ici, comme pour toutes les routes `/societes/:societeId/…`.
 */
@Controller('societes/:societeId')
export class CalculsController {
  constructor(
    private readonly dossier: DossierService,
    private readonly exports: ExportsService,
    private readonly horloge: Horloge,
  ) {}

  private periode(requete: unknown): Periode {
    const p = valider(schemaPeriode, requete, 'invalid_argument');
    const aujourdhui = this.horloge.aujourdhui();
    return { annee: p.annee ?? +aujourdhui.slice(0, 4), trimestre: p.trimestre ?? 0, aujourdhui };
  }

  /** La liste des calculs disponibles. */
  @Get('calculs')
  liste(): { calculs: string[] } {
    return { calculs: NOMS_CALCULS };
  }

  /** Un calcul, pour l'année et le trimestre demandés, sur les données du moment. */
  @Get('calculs/:nom')
  async calcul(
    @Param('societeId') societeId: string,
    @Param('nom') nom: string,
    @Query() requete: unknown,
  ): Promise<Periode & { version: number; resultat: unknown }> {
    if (!estCalcul(nom)) throw introuvable();
    const periode = this.periode(requete);
    const { version, dossier } = await this.dossier.lire(societeId);
    return { version, ...periode, resultat: calculer(nom, dossier, periode) ?? null };
  }

  /**
   * Calcule un bulletin de paie sans l'enregistrer (aperçu avant validation).
   * Sans `taux`, ce sont ceux de la société qui servent.
   */
  @Post('calculs/bulletin')
  @HttpCode(200)
  @SansEcriture()
  async bulletin(@Param('societeId') societeId: string, @Body() corps: unknown): Promise<unknown> {
    const { salarie, variables, taux } = valider(schemaBulletin, corps, 'invalid_argument');
    const { dossier } = await this.dossier.lire(societeId);
    return calcBulletin(salarie as unknown as Salarie, variables ?? {}, taux ?? dossier.taux);
  }

  /** La liste des documents téléchargeables, rangés par catégorie, et les formats. */
  @Get('exports')
  catalogue(): { categories: typeof DOCUMENTS_EXPORT; formats: typeof FORMATS_EXPORT } {
    return { categories: DOCUMENTS_EXPORT, formats: FORMATS_EXPORT };
  }

  /**
   * Un document en PDF ou en CSV (`?format=`), pour l'année et le trimestre
   * demandés. `?format=json` rend les lignes d'un tableau, pour l'afficher.
   */
  @Get('exports/:document')
  async document(
    @Param('societeId') societeId: string,
    @Param('document') document: string,
    @Query() requete: unknown,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile | { nom: string; lignes: unknown[][] }> {
    if (!(DOCUMENTS as readonly string[]).includes(document)) throw introuvable();
    const { format, ...saisie } = valider(schemaExport, requete, 'invalid_argument');
    const p = this.periode({ annee: saisie.annee, trimestre: saisie.trimestre });
    const lu = await this.dossier.lire(societeId);
    const { presentation, dirigeant, creation, demande } = saisie;
    const tapee = [presentation, dirigeant, creation, demande].some((v) => v !== undefined);
    const connue = fichePlaquette(lu.dossier.cfg);
    const dossier =
      document === 'plaquette' && tapee
        ? {
            ...lu.dossier,
            cfg: preparerPlaquette(
              lu.dossier.cfg,
              {
                presentation: presentation ?? connue.presentation,
                dirigeant: dirigeant ?? connue.dirigeant,
                creation: creation ?? connue.creation,
                demande: demande ?? connue.demande,
              },
              true,
            ).cfg,
          }
        : lu.dossier;
    if (format === 'json') {
      if (['comptes', 'plaquette', 'fec'].includes(document)) throw introuvable();
      return this.exports.tableau(dossier, document as TypeExport, p.annee, p.trimestre);
    }
    return envoyer(
      reponse,
      this.exports.document(
        dossier,
        document as DocumentExport,
        format ?? 'csv',
        p.annee,
        p.trimestre,
        p.aujourdhui,
      ),
    );
  }

  @Get('factures/:id/pdf')
  async facture(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    const { dossier } = await this.dossier.lire(societeId);
    return envoyer(reponse, this.exports.vente(dossier, 'facture', id));
  }

  @Get('devis/:id/pdf')
  async devis(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    const { dossier } = await this.dossier.lire(societeId);
    return envoyer(reponse, this.exports.vente(dossier, 'devis', id));
  }

  @Get('bulletins/:id/pdf')
  async bulletinPdf(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    const { dossier } = await this.dossier.lire(societeId);
    return envoyer(reponse, this.exports.bulletin(dossier, id));
  }

  /** L'archive (zip) du dossier permanent : `?mode=att` (attestations à jour), `cur` (en cours) ou `tout`. */
  @Get('documents/archive')
  async archive(
    @Param('societeId') societeId: string,
    @Query() requete: unknown,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    const { mode } = valider(schemaArchive, requete, 'invalid_argument');
    const { dossier } = await this.dossier.lire(societeId);
    const maintenant = this.horloge.maintenant();
    return envoyer(
      reponse,
      await this.exports.archive(
        societeId,
        dossier,
        mode ?? 'cur',
        maintenant,
        this.horloge.aujourdhui(),
      ),
    );
  }
}
