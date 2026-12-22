/**
 * Un tableau exporté, en PDF : titres sur fond vert, colonnes ajustées au
 * contenu, paysage au-delà de 5 colonnes (`rowsPdf` de la v1).
 */
import { frDate } from '../dates';
import type { Case } from '../exports';
import { montantPdf } from '../texte';
import type { Dossier } from '../types';
import type { FabriquePdf, ResultatPdf } from './surface';

/**
 * @param nom nom du fichier PDF (il donne aussi le titre du document)
 * @param rows le tableau : la première ligne porte les titres
 */
export function rowsPdf(
  nouveau: FabriquePdf,
  d: Dossier,
  nom: string,
  rows: readonly (readonly Case[])[],
  aujourdhui: string,
): ResultatPdf {
  const H = rows[0] ?? [];
  const B = rows.slice(1);
  const land = H.length > 5;
  const P = nouveau({ unit: 'mm', format: 'a4', orientation: land ? 'landscape' : 'portrait' });
  const PW = land ? 297 : 210;
  const PH = land ? 210 : 297;
  const X0 = 10;
  const WW = PW - 20;
  const fmt = (v: Case): string => (typeof v === 'number' ? montantPdf(v) : String(v ?? ''));
  const len = H.map((h, i) =>
    Math.min(
      40,
      Math.max(String(h).length * 0.8, ...B.slice(0, 300).map((r) => fmt(r[i]).length), 4),
    ),
  );
  const tot = len.reduce((a, b) => a + b, 0);
  const W = len.map((l) => (l / tot) * WW);
  const isN = H.map(
    (_, i) =>
      B.length > 0 && B.every((r) => typeof r[i] === 'number' || r[i] === '' || r[i] == null),
  );
  const c = d.cfg;
  const title = nom.replace(/\.pdf$/, '').replace(/-/g, ' ');
  let y = 14;
  let page = 1;
  const largeur = (i: number): number => W[i] as number;
  const head = (): void => {
    P.setFont('helvetica', 'bold');
    P.setFontSize(12);
    P.text(title.charAt(0).toUpperCase() + title.slice(1), X0, y);
    P.setFont('helvetica', 'normal');
    P.setFontSize(8);
    P.text(
      (c.nom || '') +
        (c.siret ? ' · SIRET ' + c.siret : '') +
        ' · édité le ' +
        frDate(aujourdhui) +
        ' · page ' +
        page,
      PW - 10,
      y,
      { align: 'right' },
    );
    y += 7;
    P.setFillColor(184, 245, 208);
    P.rect(X0, y - 4, WW, 6, 'F');
    P.setFont('helvetica', 'bold');
    P.setFontSize(7.5);
    let x = X0;
    H.forEach((h, i) => {
      const t = P.splitTextToSize(String(h), largeur(i) - 1.5)[0] as string;
      if (isN[i]) P.text(t, x + largeur(i) - 1, y, { align: 'right' });
      else P.text(t, x + 0.5, y);
      x += largeur(i);
    });
    y += 5;
    P.setFont('helvetica', 'normal');
  };
  head();
  B.forEach((r) => {
    const cells = r.map((v, i) => P.splitTextToSize(fmt(v), largeur(i) - 1.5).slice(0, 3));
    const h = Math.max(1, ...cells.map((cl) => cl.length)) * 3.3 + 1;
    if (y + h > PH - 10) {
      P.addPage();
      page++;
      y = 14;
      head();
    }
    let x = X0;
    cells.forEach((cl, i) => {
      if (isN[i]) P.text(cl, x + largeur(i) - 1, y, { align: 'right' });
      else P.text(cl, x + 0.5, y);
      x += largeur(i);
    });
    y += h;
  });
  if (!B.length) P.text('Aucune ligne.', X0, y + 4);
  return { ok: true, nom, pdf: P };
}
