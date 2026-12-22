/** Liasse fiscale 2033-A et 2033-B en PDF, pour préparation (`liassePdf` de la v1). */
import { AMORT, LIB_A, LIB_B, LIB_P, bilanData, euro0, liasseB } from '../bilan';
import type { Dossier } from '../types';
import type { FabriquePdf, ResultatPdf } from './surface';

export function liassePdf(nouveau: FabriquePdf, d: Dossier, annee: number): ResultatPdf {
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const c = d.cfg;
  let y = 16;
  const head = (t: string): void => {
    P.setFont('helvetica', 'bold');
    P.setFontSize(13);
    P.text(t, 14, y);
    y += 6;
    P.setFont('helvetica', 'normal');
    P.setFontSize(9);
    P.text(
      (c.nom || '') + (c.siret ? ' · SIRET ' + c.siret : '') + ' · exercice clos le 31/12/' + annee,
      14,
      y,
    );
    y += 8;
  };
  const row = (k: string, l: string, v: string, b?: boolean): void => {
    if (y > 282) {
      P.addPage();
      y = 16;
    }
    P.setFont('helvetica', b ? 'bold' : 'normal');
    P.setFontSize(9);
    P.text(String(k), 14, y);
    P.text(P.splitTextToSize(String(l), 130)[0] as string, 28, y);
    P.text(String(v), 196, y, { align: 'right' });
    y += 5.2;
  };
  // lignes de total des formulaires 2033-A et 2033-B
  const tot = (k: string): boolean => /^(044|096|110|142|176|180|232|264|270|310)$/.test(k);
  head('2033-A · Bilan simplifié (préparation)');
  const B = bilanData(d, annee);
  if (B) {
    row('', 'ACTIF', 'Brut / Amort.', true);
    LIB_A.forEach(([k, l]) => {
      const amort = B.A[AMORT[k] as string];
      row(k, l, euro0(B.A[k] || 0) + (amort ? ' / ' + euro0(amort) : ''), tot(k));
    });
    y += 3;
    row('', 'PASSIF', '', true);
    LIB_P.forEach(([k, l]) => row(k, l, euro0(B.P[k] || 0), tot(k)));
  }
  P.addPage();
  y = 16;
  head('2033-B · Compte de résultat simplifié (préparation)');
  const L = liasseB(d, annee);
  LIB_B.forEach(([k, l]) => row(k, l, euro0(L.L[k] || 0), tot(k)));
  y += 6;
  P.setFontSize(8);
  P.text(
    P.splitTextToSize(
      "Document de préparation établi à partir de la comptabilité tenue dans le logiciel. À faire vérifier et compléter par l'expert-comptable (écritures d'inventaire, tableaux 2033-C à 2033-G) avant le dépôt.",
      180,
    ),
    14,
    y,
  );
  return { ok: true, nom: 'liasse-2033-' + annee + '.pdf', pdf: P };
}
