import type { Collection, Dossier, Droits, Modification, Reglage } from '@compta/engine';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AussiSituationSeule, CompteConnecte, Droit, MesDroits } from '../commun/decorateurs';
import { introuvable } from '../commun/erreurs';
import { type Compte, estAdministrateur } from '../commun/requete';
import { valider } from '../commun/validation';
import type { Fiche } from './champs';
import { DossierService, ID_FICHE, type OptionsEcriture } from './dossier.service';
import { COLLECTIONS } from './tables';

const INVALIDE = 'invalid_argument';

const schemaCollection = z.enum(COLLECTIONS);
const schemaSuivie = z.enum(['factures', 'achats', 'banque', 'pieces']);
const schemaReglage = z.enum([
  'societe',
  'taux',
  'ouverture',
  'social',
  'fiscal',
  'modeles',
  'situation',
]);
const schemaId = z.string().regex(ID_FICHE);
/**
 * Une fiche : un objet JSON. Son contenu est vérifié et nettoyé au rangement
 * (`nettoyer`) : l'objet reçu est passé tel quel, sans copie, pour qu'une clé
 * piégée comme `__proto__` y soit vue et refusée.
 */
const schemaFiche = z.custom<Record<string, unknown>>(
  (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
);

const schemaModification = z.discriminatedUnion('op', [
  z.object({ op: z.literal('ajouter'), collection: schemaCollection, donnees: schemaFiche }),
  z.object({
    op: z.literal('remplacer'),
    collection: schemaCollection,
    id: schemaId,
    donnees: schemaFiche,
  }),
  z.object({
    op: z.literal('modifier'),
    collection: schemaCollection,
    id: schemaId,
    donnees: schemaFiche,
  }),
  z.object({ op: z.literal('supprimer'), collection: schemaCollection, id: schemaId }),
  z.object({ op: z.literal('regler'), reglage: schemaReglage, donnees: schemaFiche }),
]);
/** Un lot de modifications : tout est enregistré, ou rien. */
const schemaLot = z.object({
  modifications: z.array(schemaModification).min(1).max(5000),
  /**
   * Facultatif : la version du dossier d'après laquelle le lot a été préparé.
   * Si le dossier a changé depuis, rien n'est écrit (409 `conflict`).
   */
  version: z.number().int().min(0).optional(),
});

/** Qui écrit : le nom montré dans l'historique, s'il peut corriger les champs définitifs, et sa Situation. */
const qui = (
  c: Compte,
): Required<Pick<OptionsEcriture, 'auteur' | 'identifiant' | 'administrateur' | 'situation'>> => ({
  situation: c.situation,
  auteur: c.nom || c.identifiant,
  identifiant: c.identifiant,
  administrateur: estAdministrateur(c),
});

interface Ecrit {
  ok: true;
  version: number;
}

/**
 * Les données d'une société. La garde d'accès a déjà vérifié, pour chaque
 * requête, que le compte a le droit d'ouvrir `:societeId` (et d'y écrire).
 *
 * Un compte limité par son comptable ne lit que ce que montrent ses écrans
 * (`lirePour`), et chaque modification est vérifiée une par une (`appliquer`). De même pour un
 * comptable en « Situation seule ».
 */
@Controller('societes/:societeId')
@Droit('verifie-sur-place')
@AussiSituationSeule()
export class DossierController {
  constructor(private readonly dossiers: DossierService) {}

  /** Tout le dossier d'un coup (ce que `/api/all` rendait en v1). */
  @Get('dossier')
  async dossier(
    @Param('societeId') societeId: string,
    @MesDroits() droits: Droits | null,
    @CompteConnecte() compte: Compte,
  ): Promise<{ version: number } & Dossier> {
    const { version, dossier } = await this.dossiers.lirePour(societeId, droits, compte.situation);
    return { version, ...dossier };
  }

  /** Le compteur de modifications : le site s'en sert pour savoir s'il doit recharger le dossier. */
  @Get('version')
  async version(@Param('societeId') societeId: string): Promise<{ version: number }> {
    return { version: await this.dossiers.version(societeId) };
  }

  /** Plusieurs modifications d'un coup, dans l'ordre (un formulaire du moteur en rend souvent plusieurs). */
  @Post('modifications')
  @HttpCode(200)
  async modifications(
    @Param('societeId') societeId: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @MesDroits() droits: Droits | null,
  ): Promise<Ecrit & { ids: (string | null)[] }> {
    const { modifications, version } = valider(schemaLot, corps, INVALIDE);
    return {
      ok: true,
      ...(await this.dossiers.appliquer(societeId, modifications, {
        siVersion: version,
        droits,
        ...qui(compte),
      })),
    };
  }

  @Put('reglages/:reglage')
  async regler(
    @Param('societeId') societeId: string,
    @Param('reglage') reglage: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @MesDroits() droits: Droits | null,
  ): Promise<Ecrit> {
    const r: Reglage = valider(schemaReglage, reglage, INVALIDE);
    const donnees = valider(schemaFiche, corps, INVALIDE);
    const { version } = await this.dossiers.appliquer(
      societeId,
      [{ op: 'regler', reglage: r, donnees }],
      { droits, ...qui(compte) },
    );
    return { ok: true, version };
  }

  @Get('donnees/:collection')
  async liste(
    @Param('societeId') societeId: string,
    @Param('collection') collection: string,
    @MesDroits() droits: Droits | null,
    @CompteConnecte() compte: Compte,
  ): Promise<unknown[]> {
    const c: Collection = valider(schemaCollection, collection, INVALIDE);
    return (await this.dossiers.lirePour(societeId, droits, compte.situation)).dossier[c];
  }

  @Get('donnees/:collection/:id')
  async fiche(
    @Param('societeId') societeId: string,
    @Param('collection') collection: string,
    @Param('id') id: string,
    @MesDroits() droits: Droits | null,
    @CompteConnecte() compte: Compte,
  ): Promise<Fiche> {
    const c: Collection = valider(schemaCollection, collection, INVALIDE);
    const fiche = await this.dossiers.fichePour(
      societeId,
      c,
      valider(schemaId, id, INVALIDE),
      droits,
      compte.situation,
    );
    if (!fiche) throw introuvable();
    return { id, ...fiche };
  }

  /** Qui a fait quoi sur un document. */
  @AussiSituationSeule(false)
  @Get('historique/:collection/:id')
  async historique(
    @Param('societeId') societeId: string,
    @Param('collection') collection: string,
    @Param('id') id: string,
    @MesDroits() droits: Droits | null,
    @CompteConnecte() compte: Compte,
  ): Promise<{ le: string; par: string; action: string }[]> {
    const c = valider(schemaSuivie, collection, INVALIDE);
    const document = valider(schemaId, id, INVALIDE);
    if (
      droits &&
      !(await this.dossiers.fichePour(societeId, c, document, droits, compte.situation))
    )
      throw introuvable();
    return this.dossiers.historique(societeId, c, document);
  }

  /** Nouvelle fiche : l'identifiant est créé ici, dans le style de la v1. */
  @Post('donnees/:collection')
  @HttpCode(200)
  async ajouter(
    @Param('societeId') societeId: string,
    @Param('collection') collection: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @MesDroits() droits: Droits | null,
  ): Promise<Ecrit & { id: string }> {
    const c: Collection = valider(schemaCollection, collection, INVALIDE);
    const donnees = valider(schemaFiche, corps, INVALIDE);
    const { version, ids } = await this.dossiers.appliquer(
      societeId,
      [{ op: 'ajouter', collection: c, donnees }],
      { droits, ...qui(compte) },
    );
    return { ok: true, version, id: ids[0] as string };
  }

  /** Remplace toute la fiche, ou la crée avec cet identifiant. */
  @Put('donnees/:collection/:id')
  async remplacer(
    @Param('societeId') societeId: string,
    @Param('collection') collection: string,
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @MesDroits() droits: Droits | null,
  ): Promise<Ecrit> {
    return this.ecrire(societeId, compte, droits, {
      op: 'remplacer',
      collection: valider(schemaCollection, collection, INVALIDE),
      id: valider(schemaId, id, INVALIDE),
      donnees: valider(schemaFiche, corps, INVALIDE),
    });
  }

  /** Change seulement les champs donnés ; la fiche doit exister. */
  @Patch('donnees/:collection/:id')
  async modifier(
    @Param('societeId') societeId: string,
    @Param('collection') collection: string,
    @Param('id') id: string,
    @Body() corps: unknown,
    @CompteConnecte() compte: Compte,
    @MesDroits() droits: Droits | null,
  ): Promise<Ecrit> {
    return this.ecrire(societeId, compte, droits, {
      op: 'modifier',
      collection: valider(schemaCollection, collection, INVALIDE),
      id: valider(schemaId, id, INVALIDE),
      donnees: valider(schemaFiche, corps, INVALIDE),
    });
  }

  @Delete('donnees/:collection/:id')
  async supprimer(
    @Param('societeId') societeId: string,
    @Param('collection') collection: string,
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @MesDroits() droits: Droits | null,
  ): Promise<Ecrit> {
    return this.ecrire(societeId, compte, droits, {
      op: 'supprimer',
      collection: valider(schemaCollection, collection, INVALIDE),
      id: valider(schemaId, id, INVALIDE),
    });
  }

  private async ecrire(
    societeId: string,
    compte: Compte,
    droits: Droits | null,
    m: Modification,
  ): Promise<Ecrit> {
    const { version } = await this.dossiers.appliquer(societeId, [m], { droits, ...qui(compte) });
    return { ok: true, version };
  }
}
