/** Bulletin de paie en PDF (`bulletinPdf` de la v1, même mise en page). */
import { MOIS, endOfMonth, frDate } from '../dates';
import { tauxDe } from '../paie';
import { montantPdf } from '../texte';
import type { DetailBulletin, Dossier, LigneBulletin, Salarie, VariablesPaie } from '../types';
import type { FabriquePdf, ResultatPdf } from './surface';

/**
 * @param sal le salarié (au moins son nom)
 * @param v les variables du mois (mois, date de paie, heures supplémentaires…)
 * @param detail le résultat du calcul du bulletin, tel qu'il est gardé avec lui
 *   (`L` est l'ancien nom de `lignes` : la v1 ne savait pas réimprimer ces bulletins-là)
 */
export function bulletinPdf(
  nouveau: FabriquePdf,
  d: Dossier,
  sal: Pick<Salarie, 'nom'> & Partial<Salarie>,
  v: VariablesPaie,
  detail: Partial<DetailBulletin> & { L?: LigneBulletin[] },
): ResultatPdf {
  const B = detail as DetailBulletin;
  const lignes = detail.lignes ?? detail.L ?? [];
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const c = d.cfg;
  const E = montantPdf;
  const mois = v.mois as string;
  const mo = MOIS[+mois.slice(5, 7) - 1] + ' ' + mois.slice(0, 4);
  P.setFont('helvetica', 'bold');
  P.setFontSize(15);
  P.text('BULLETIN DE PAIE', 15, 16);
  P.setFontSize(10);
  P.text(
    'Période : ' +
      mo +
      ' (du 01/' +
      mois.slice(5, 7) +
      ' au ' +
      frDate(endOfMonth(mois)).slice(0, 5) +
      ')',
    195,
    16,
    { align: 'right' },
  );
  P.setFont('helvetica', 'normal');
  P.text('Paiement le ' + frDate(v.datePaie) + ' par virement', 195, 21, { align: 'right' });
  P.setFontSize(8.5);
  P.setFont('helvetica', 'bold');
  P.text('Employeur', 15, 27);
  P.text('Salarié', 115, 27);
  P.setFont('helvetica', 'normal');
  [
    c.nom,
    [c.adr, c.ville].filter(Boolean).join(' '),
    c.siret ? 'SIRET ' + c.siret : '',
    c.naf ? 'Code APE ' + c.naf : '',
    c.convention ? 'Convention collective : ' + c.convention : 'Convention collective : aucune',
  ]
    .filter(Boolean)
    .forEach((l, i) => P.text(String(l), 15, 32 + i * 4));
  [
    sal.nom,
    sal.emploi ? 'Emploi : ' + sal.emploi : '',
    sal.classification ? 'Classification : ' + sal.classification : '',
    sal.entree ? 'Entrée le ' + frDate(sal.entree) : '',
    sal.secu ? 'N° SS : ' + sal.secu : '',
  ]
    .filter(Boolean)
    .forEach((l, i) => P.text(String(l), 115, 32 + i * 4));
  let y = 56;
  const row = (
    a: string,
    b?: string | null,
    ts?: string,
    s?: string,
    tp?: string,
    p?: string,
    bold?: boolean,
  ): void => {
    P.setFont('helvetica', bold ? 'bold' : 'normal');
    const t = P.splitTextToSize(a, 70);
    P.text(t, 15, y);
    if (b != null && b !== '') P.text(String(b), 110, y, { align: 'right' });
    if (ts) P.text(ts, 128, y, { align: 'right' });
    if (s) P.text(s, 150, y, { align: 'right' });
    if (tp) P.text(tp, 170, y, { align: 'right' });
    if (p) P.text(p, 195, y, { align: 'right' });
    y += Math.max(4.2, t.length * 3.8);
  };
  P.setFillColor(184, 245, 208);
  P.rect(14, y - 4, 182, 6, 'F');
  row('Élément', 'Base', 'Taux', 'Part salarié', 'Taux', 'Part employeur', true);
  y += 1;
  row(
    'Salaire de base (' + String(B.heures).replace('.', ',') + ' h à ' + E(B.tauxH) + ' €)',
    E(B.heures * B.tauxH),
    '',
    E(B.base),
  );
  if (B.hs25) row('Heures supplémentaires à 25 % (' + v.hs25 + ' h)', '', '', E(B.hs25));
  if (B.hs50) row('Heures supplémentaires à 50 % (' + v.hs50 + ' h)', '', '', E(B.hs50));
  if (B.prime) row('Prime', '', '', E(B.prime));
  if (B.abs) row('Absence', '', '', '-' + E(B.abs));
  row('SALAIRE BRUT', '', '', E(B.brut), '', '', true);
  y += 1;
  let g = '';
  lignes.forEach((l) => {
    if (l.g !== g) {
      g = l.g;
      P.setFontSize(8);
      P.setTextColor(90);
      row(g.toUpperCase());
      P.setTextColor(0);
      P.setFontSize(8.5);
    }
    row(
      l.lab,
      l.base != null ? E(l.base) : '',
      l.ts != null && l.s ? String(l.ts).replace('.', ',') + ' %' : '',
      l.s ? E(-l.s) : '',
      l.tp != null && l.p ? String(l.tp).replace('.', ',') + ' %' : '',
      l.p ? E(l.p) : '',
    );
    if (y > 270) {
      P.addPage();
      y = 20;
    }
  });
  y += 1;
  P.line(15, y - 3, 195, y - 3);
  row('TOTAL DES COTISATIONS ET CONTRIBUTIONS', '', '', E(-B.cotSal), '', E(B.cotPat), true);
  y += 2;
  row('Net à payer avant impôt sur le revenu', '', '', E(B.netAvant), '', '', true);
  row(
    'Impôt sur le revenu prélevé à la source (base ' + E(B.netImp) + ')',
    '',
    String(B.pasT).replace('.', ',') + ' %',
    E(-B.pas),
  );
  P.setFillColor(184, 245, 208);
  P.rect(14, y - 4, 182, 7, 'F');
  P.setFontSize(10.5);
  row('NET PAYÉ', '', '', E(B.net) + ' EUR', '', '', true);
  P.setFontSize(8.5);
  y += 2;
  row('Montant net social', '', '', E(B.netSocial));
  row("Total versé par l'employeur (coût total)", '', '', '', '', E(B.cout));
  const al = lignes
    .filter((l) => l.g === 'Exonérations et allègements')
    .reduce((s2, l) => s2 + l.p + l.s, 0);
  if (al) row('Allègements de cotisations', '', '', '', '', E(al));
  P.setFontSize(7.5);
  P.setTextColor(80);
  y = Math.max(y + 6, 272);
  P.text(
    P.splitTextToSize(
      'Dans votre intérêt et pour vous aider à faire valoir vos droits, conservez ce bulletin de paie sans limitation de durée. Rubrique dédiée au bulletin de paie sur le portail www.service-public.fr. Taux de cotisations à jour au ' +
        frDate(tauxDe(d.taux).maj) +
        '.',
      180,
    ),
    15,
    y,
  );
  return { ok: true, nom: 'Bulletin ' + sal.nom + ' ' + mois + '.pdf', pdf: P };
}
