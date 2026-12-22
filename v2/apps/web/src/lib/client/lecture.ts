import {
  type FichierJoint,
  type LecturePiece,
  type OutilsVentes,
  rawPdfXml,
} from '@compta/engine';
import { appel, cheminSociete, envoyerFichier } from './api';

/** Décompresse un bloc « deflate » d'un PDF (rend `null` si ce n'en est pas un), comme en v1. */
export async function decompresser(bloc: Uint8Array): Promise<Uint8Array | null> {
  try {
    const flux = new DecompressionStream('deflate');
    const ecrivain = flux.writable.getWriter();
    ecrivain.write(new Uint8Array(bloc)).catch(() => undefined);
    ecrivain.close().catch(() => undefined);
    return new Uint8Array(await new Response(flux.readable).arrayBuffer());
  } catch {
    return null;
  }
}

/** Un fichier choisi sur l'ordinateur ou le téléphone, avec son nom et son type annoncé. */
export interface FichierChoisi {
  nom: string;
  type: string;
  fichier: File;
}

export const fichiersChoisis = (fichiers: readonly File[]): FichierChoisi[] =>
  fichiers.map((fichier) => ({ nom: fichier.name, type: fichier.type, fichier }));

/** Range un fichier avec ceux de la société et rend sa référence. */
export async function rangerFichier(societeId: string, f: File): Promise<FichierJoint> {
  const r = await envoyerFichier(societeId, f);
  return { id: r.id, name: f.name };
}

/**
 * Ce dont l'import des factures de vente a besoin : les CSV et les XML sont
 * lus dans le navigateur ; les PDF et les photos sont lus par le serveur
 * (texte du PDF, OCR, IA), sans rien enregistrer.
 */
export const outilsVentes = (societeId: string): OutilsVentes<FichierChoisi> => ({
  texte: (f) => f.fichier.text(),
  envoyer: (f) => rangerFichier(societeId, f.fichier),
  xmlDuPdf: async (f) => rawPdfXml(new Uint8Array(await f.fichier.arrayBuffer()), decompresser),
  lire: (f, fichier) =>
    appel<LecturePiece>(cheminSociete(societeId, '/lecture'), {
      corps: { fichier: { id: fichier.id, nom: f.nom || 'fichier', type: f.type } },
    }),
});
