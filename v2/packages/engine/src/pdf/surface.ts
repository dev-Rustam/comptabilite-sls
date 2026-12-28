/**
 * Ce dont le moteur a besoin pour dessiner un PDF : la partie de jsPDF que la
 * v1 utilise. Le moteur ne dépend d'aucune bibliothèque : l'application lui
 * passe `(options) => new jsPDF(options)`.
 */

export interface OptionsPdf {
  unit: 'mm';
  format: 'a4';
  orientation?: 'portrait' | 'landscape' | 'p' | 'l';
}

export interface OptionsTexte {
  align?: 'left' | 'center' | 'right';
  maxWidth?: number;
}

export interface SurfacePdf {
  text(texte: string | string[], x: number, y: number, options?: OptionsTexte): unknown;
  addPage(): unknown;
  setFont(police: string, style?: string): unknown;
  setFontSize(taille: number): unknown;
  setTextColor(r: number, v?: number, b?: number): unknown;
  setDrawColor(r: number, v?: number, b?: number): unknown;
  setFillColor(r: number, v?: number, b?: number): unknown;
  setLineWidth(largeur: number): unknown;
  setLineDashPattern(motif: number[], phase: number): unknown;
  line(x1: number, y1: number, x2: number, y2: number): unknown;
  rect(x: number, y: number, l: number, h: number, style?: string): unknown;
  roundedRect(
    x: number,
    y: number,
    l: number,
    h: number,
    rx: number,
    ry: number,
    style?: string,
  ): unknown;
  /** Une image PNG ou JPEG (v2 : le logo des factures). */
  addImage(
    donnees: Uint8Array,
    format: string,
    x: number,
    y: number,
    l: number,
    h: number,
    nom?: string,
    compression?: 'FAST',
  ): unknown;
  /** Revient sur une page déjà faite, pour la numéroter (v2). */
  setPage(numero: number): unknown;
  splitTextToSize(texte: string, largeur: number): string[];
  getTextWidth(texte: string): number;
  output(type: 'arraybuffer'): ArrayBuffer;
}

/** Crée un PDF vide. */
export type FabriquePdf = (options: OptionsPdf) => SurfacePdf;

/** Un PDF prêt à être enregistré, ou la raison pour laquelle il n'a pas été créé. */
export type ResultatPdf =
  { ok: true; nom: string; pdf: SurfacePdf } | { ok: false; erreur: string };

/** Couleur rouge, vert, bleu. */
export type Couleur = readonly [number, number, number];
