import type { FabriquePdf } from '@compta/engine';

/**
 * La feuille sur laquelle le moteur dessine un PDF, dans le navigateur : la
 * même que celle de l'API (jsPDF, même version). L'aperçu d'une facture est
 * donc exactement le PDF qui sera envoyé. Chargée à la première demande.
 */
export async function feuillePdf(): Promise<FabriquePdf> {
  const { jsPDF } = await import('jspdf');
  return (options) => new jsPDF(options);
}
