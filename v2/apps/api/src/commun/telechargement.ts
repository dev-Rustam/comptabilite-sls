import type { FabriquePdf } from '@compta/engine';
import { jsPDF } from 'jspdf';

/** Les PDF sont dessinés par le moteur ; jsPDF (comme en v1) fournit la feuille. */
export const nouveauPdf: FabriquePdf = (options) => new jsPDF(options);

/** Nom de fichier pour l'en-tête d'envoi (repli sans accents, puis le vrai nom). */
export function disposition(nom: string, genre: 'attachment' | 'inline' = 'attachment'): string {
  const simple = nom
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._()-]+/g, '_');
  return `${genre}; filename="${simple}"; filename*=UTF-8''${encodeURIComponent(nom)}`;
}
