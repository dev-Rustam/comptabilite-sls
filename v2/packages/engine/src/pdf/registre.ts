/** Registre unique du personnel en PDF, format paysage (`regPdf` de la v1). */
import { frDate } from '../dates';
import { REG_H, regRows } from '../social';
import type { Dossier } from '../types';
import type { FabriquePdf, ResultatPdf } from './surface';

export function regPdf(nouveau: FabriquePdf, d: Dossier, aujourdhui: string): ResultatPdf {
  const P = nouveau({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const c = d.cfg;
  const W = [8, 40, 10, 22, 20, 30, 28, 24, 18, 18, 58];
  const largeur = (i: number): number => W[i] as number;
  let y = 14;
  const head = (): void => {
    P.setFont('helvetica', 'bold');
    P.setFontSize(12);
    P.text('Registre unique du personnel', 10, y);
    P.setFont('helvetica', 'normal');
    P.setFontSize(8.5);
    P.text(
      (c.nom || '') +
        (c.siret ? ' · SIRET ' + c.siret : '') +
        (c.adresse ? ' · ' + String(c.adresse).replace(/\n/g, ' ') : '') +
        ' · édité le ' +
        frDate(aujourdhui),
      10,
      y + 5,
    );
    y += 12;
    P.setFont('helvetica', 'bold');
    P.setFontSize(7.5);
    let x = 10;
    REG_H.forEach((h, i) => {
      P.text(P.splitTextToSize(h, largeur(i) - 1), x, y);
      x += largeur(i);
    });
    y += 7;
    P.line(10, y - 4, 287, y - 4);
    P.setFont('helvetica', 'normal');
  };
  head();
  regRows(d).forEach((r) => {
    const cells = r.map((v, i) => P.splitTextToSize(String(v || ''), largeur(i) - 1));
    const h = Math.max(...cells.map((cl) => cl.length)) * 3.6 + 1.5;
    if (y + h > 200) {
      P.addPage();
      y = 14;
      head();
    }
    let x = 10;
    cells.forEach((cl, i) => {
      P.text(cl, x, y);
      x += largeur(i);
    });
    y += h;
    P.setDrawColor(200);
    P.line(10, y - 3, 287, y - 3);
  });
  P.setFontSize(7.5);
  // articles cités par la v1
  P.text(
    'Articles L1221-13 et D1221-23 du Code du travail. Mentions à conserver 5 ans après le départ du salarié.',
    10,
    205,
  );
  return { ok: true, nom: 'registre-du-personnel.pdf', pdf: P };
}
