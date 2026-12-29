import {
  DOCUMENTS_EXPORT,
  type DocumentExport,
  type Droits,
  type EspaceClient,
  FORMATS_EXPORT,
  REFUS_DROITS,
  type Rubrique,
  type Salarie,
  type TypeExport,
  calcBulletin,
  espaceClient,
  fichePlaquette,
  permet,
  preparerPlaquette,
  refusDroit,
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
import {
  CompteConnecte,
  Contexte,
  Droit,
  MesDroits,
  PeutFaire,
  PeutVoir,
  SansEcriture,
} from '../commun/decorateurs';
import { ErreurApi, introuvable } from '../commun/erreurs';
import { Horloge } from '../commun/horloge';
import type { Compte, ContexteRequete } from '../commun/requete';
import { valider } from '../commun/validation';
import { disposition } from '../commun/telechargement';
import { DossierService } from '../dossier/dossier.service';
import { Journal } from '../securite/journal.service';
import {
  NOMS_CALCULS,
  type Periode,
  RUBRIQUES_CALCULS,
  RUBRIQUE_EXPORT,
  calculer,
  estCalcul,
} from './calculs';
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

function envoyer(reponse: Response, f: Telechargement): StreamableFile {
  reponse.setHeader('Content-Type', f.type);
  reponse.setHeader('Content-Length', String(f.contenu.length));
  reponse.setHeader('Content-Disposition', disposition(f.nom));
  return new StreamableFile(f.contenu);
}

/** Refuse un calcul ou un document dont une rubrique est fermée à ce compte. */
function exiger(droits: Droits | null, rubriques: readonly (Rubrique | null)[]): void {
  if (!droits) return;
  if (!rubriques.length) throw new ErreurApi(403, 'droits', REFUS_DROITS.paie);
  for (const r of rubriques) {
    if (r && permet(droits, r, 'voir')) continue;
    throw new ErreurApi(403, 'droits', r ? refusDroit(droits, r, 'voir') : REFUS_DROITS.paie);
  }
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
    private readonly journal: Journal,
  ) {}

  private periode(requete: unknown): Periode {
    const p = valider(schemaPeriode, requete, 'invalid_argument');
    const aujourdhui = this.horloge.aujourdhui();
    return { annee: p.annee ?? +aujourdhui.slice(0, 4), trimestre: p.trimestre ?? 0, aujourdhui };
  }

  /**
   * Les chiffres des écrans simples : la TVA, ce qu'on doit au client, ses tickets et ses bulletins.
   * Ils sont calculés sur le dossier complet, et seules les rubriques ouvertes sont rendues.
   */
  @Get('espace')
  @Droit('verifie-sur-place')
  async espace(
    @Param('societeId') societeId: string,
    @Query() requete: unknown,
    @MesDroits() droits: Droits | null,
  ): Promise<Periode & { version: number } & EspaceClient> {
    const p = this.periode(requete);
    const { version, dossier } = await this.dossier.lire(societeId);
    return {
      version,
      ...p,
      ...espaceClient(dossier, droits, p.annee, p.trimestre, p.aujourdhui),
    };
  }

  /** La liste des calculs disponibles. */
  @Droit('verifie-sur-place')
  @Get('calculs')
  liste(): { calculs: string[] } {
    return { calculs: NOMS_CALCULS };
  }

  /** Un calcul, pour l'année et le trimestre demandés, sur les données du moment. */
  @Droit('verifie-sur-place')
  @Get('calculs/:nom')
  async calcul(
    @Param('societeId') societeId: string,
    @Param('nom') nom: string,
    @Query() requete: unknown,
    @MesDroits() droits: Droits | null,
  ): Promise<Periode & { version: number; resultat: unknown }> {
    if (!estCalcul(nom)) throw introuvable();
    exiger(droits, RUBRIQUES_CALCULS[nom]);
    const periode = this.periode(requete);
    const { version, dossier } = await this.dossier.lirePour(societeId, droits);
    return { version, ...periode, resultat: calculer(nom, dossier, periode) ?? null };
  }

  /**
   * Calcule un bulletin de paie sans l'enregistrer (aperçu avant validation).
   * Sans `taux`, ce sont ceux de la société qui servent.
   */
  @Post('calculs/bulletin')
  @HttpCode(200)
  @SansEcriture()
  @PeutFaire('bulletins')
  async bulletin(@Param('societeId') societeId: string, @Body() corps: unknown): Promise<unknown> {
    const { salarie, variables, taux } = valider(schemaBulletin, corps, 'invalid_argument');
    const { dossier } = await this.dossier.lire(societeId);
    return calcBulletin(salarie as unknown as Salarie, variables ?? {}, taux ?? dossier.taux);
  }

  /** La liste des documents téléchargeables, rangés par catégorie, et les formats. */
  @Droit('verifie-sur-place')
  @Get('exports')
  catalogue(): { categories: typeof DOCUMENTS_EXPORT; formats: typeof FORMATS_EXPORT } {
    return { categories: DOCUMENTS_EXPORT, formats: FORMATS_EXPORT };
  }

  /**
   * Un document en PDF ou en CSV (`?format=`), pour l'année et le trimestre
   * demandés. `?format=json` rend les lignes d'un tableau, pour l'afficher.
   */
  @Droit('verifie-sur-place')
  @Get('exports/:document')
  async document(
    @Param('societeId') societeId: string,
    @Param('document') document: string,
    @Query() requete: unknown,
    @Res({ passthrough: true }) reponse: Response,
    @MesDroits() droits: Droits | null,
  ): Promise<StreamableFile | { nom: string; lignes: unknown[][] }> {
    if (!(DOCUMENTS as readonly string[]).includes(document)) throw introuvable();
    exiger(droits, [RUBRIQUE_EXPORT[document as DocumentExport]]);
    const { format, ...saisie } = valider(schemaExport, requete, 'invalid_argument');
    const p = this.periode({ annee: saisie.annee, trimestre: saisie.trimestre });
    const lu = await this.dossier.lirePour(societeId, droits);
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

  @PeutVoir('ventes')
  @Get('factures/:id/pdf')
  async facture(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    const { dossier } = await this.dossier.lire(societeId);
    return envoyer(reponse, await this.exports.vente(societeId, dossier, 'facture', id));
  }

  @PeutVoir('ventes')
  @Get('devis/:id/pdf')
  async devis(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    const { dossier } = await this.dossier.lire(societeId);
    return envoyer(reponse, await this.exports.vente(societeId, dossier, 'devis', id));
  }

  /** Un bulletin de paie. Qui l'a téléchargé est noté au journal : c'est une donnée personnelle du salarié. */
  @PeutVoir('bulletins')
  @Get('bulletins/:id/pdf')
  async bulletinPdf(
    @Param('societeId') societeId: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: Response,
    @CompteConnecte() compte: Compte,
    @Contexte() origine: ContexteRequete,
  ): Promise<StreamableFile> {
    const { dossier } = await this.dossier.lire(societeId);
    const pdf = this.exports.bulletin(dossier, id);
    await this.journal.noter(
      {
        type: 'bulletin',
        motif: 'bulletin de paie téléchargé',
        // (pendant « Voir comme », c'est la personne qui regarde qui télécharge)
        identifiant: compte.regardePar?.identifiant ?? compte.identifiant,
        utilisateurId: compte.regardePar?.id ?? compte.id,
        societeId,
        details: { bulletin: id },
      },
      origine,
    );
    return envoyer(reponse, pdf);
  }

  /** L'archive (zip) du dossier permanent : `?mode=att` (attestations à jour), `cur` (en cours) ou `tout`. */
  @PeutVoir('documents')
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
