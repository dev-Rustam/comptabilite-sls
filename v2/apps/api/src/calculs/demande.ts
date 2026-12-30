import {
  type DocumentExport,
  type Dossier,
  type TypeExport,
  fichePlaquette,
  preparerPlaquette,
} from '@compta/engine';
import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { introuvable } from '../commun/erreurs';
import type { Horloge } from '../commun/horloge';
import { disposition } from '../commun/telechargement';
import { valider } from '../commun/validation';
import type { Periode } from './calculs';
import { DOCUMENTS, type ExportsService, type Telechargement } from './exports.service';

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

/** L'année et le trimestre demandés ; sans rien, l'année en cours. */
export function lirePeriode(horloge: Horloge, requete: unknown): Periode {
  const p = valider(schemaPeriode, requete, 'invalid_argument');
  const aujourdhui = horloge.aujourdhui();
  return { annee: p.annee ?? +aujourdhui.slice(0, 4), trimestre: p.trimestre ?? 0, aujourdhui };
}

export function envoyer(reponse: Response, f: Telechargement): StreamableFile {
  reponse.setHeader('Content-Type', f.type);
  reponse.setHeader('Content-Length', String(f.contenu.length));
  reponse.setHeader('Content-Disposition', disposition(f.nom));
  return new StreamableFile(f.contenu);
}

/** Le nom d'un document de l'écran des exports ; tout autre est introuvable. */
export function lireDocument(document: string): DocumentExport {
  if (!(DOCUMENTS as readonly string[]).includes(document)) throw introuvable();
  return document as DocumentExport;
}

/** Un document en PDF ou en CSV, ou ses lignes (`?format=json`), pour la période demandée. */
export function rendreDocument(
  exports: ExportsService,
  horloge: Horloge,
  d: Dossier,
  document: DocumentExport,
  requete: unknown,
): Telechargement | { nom: string; lignes: unknown[][] } {
  const { format, presentation, dirigeant, creation, demande, ...periode } = valider(
    schemaExport,
    requete,
    'invalid_argument',
  );
  const p = lirePeriode(horloge, periode);
  const tapee = [presentation, dirigeant, creation, demande].some((v) => v !== undefined);
  const connue = fichePlaquette(d.cfg);
  const dossier =
    document === 'plaquette' && tapee
      ? {
          ...d,
          cfg: preparerPlaquette(
            d.cfg,
            {
              presentation: presentation ?? connue.presentation,
              dirigeant: dirigeant ?? connue.dirigeant,
              creation: creation ?? connue.creation,
              demande: demande ?? connue.demande,
            },
            true,
          ).cfg,
        }
      : d;
  if (format === 'json') {
    if (['comptes', 'plaquette', 'fec'].includes(document)) throw introuvable();
    return exports.tableau(dossier, document as TypeExport, p.annee, p.trimestre);
  }
  return exports.document(dossier, document, format ?? 'csv', p.annee, p.trimestre, p.aujourdhui);
}
