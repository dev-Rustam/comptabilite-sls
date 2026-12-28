/**
 * Facture ou devis en PDF : avec le modèle de la société si le document en suit
 * un (v2), sinon avec la présentation d'origine (`pdf` de la v1, même mise en
 * page et mêmes mentions).
 */
import { frDate } from '../dates';
import type { LogoPdf } from '../image';
import { estParticulier, modeleDe } from '../modele-facture';
import { num } from '../nombres';
import { montantPdf } from '../texte';
import { invT } from '../totaux';
import type { Devis, Dossier, Facture } from '../types';
import { dessinerFacture } from './facture-modele';
import type { FabriquePdf, ResultatPdf } from './surface';

/**
 * @param isDev vrai pour un devis
 * @param logo l'image du logo, quand le modèle du document en a un
 */
export function facturePdf(
  nouveau: FabriquePdf,
  d: Dossier,
  f: Facture | Devis,
  isDev = false,
  logo: LogoPdf | null = null,
): ResultatPdf {
  const modele = modeleDe(d, f);
  if (modele) return dessinerFacture(nouveau, { cfg: d.cfg, modele, f, isDev, logo });
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const c = d.cfg;
  const t = invT(f);
  const E = (n: number): string => montantPdf(n) + ' EUR';
  P.setFont('helvetica', 'bold');
  P.setFontSize(16);
  P.text(c.nom || 'Ma société', 15, 20);
  P.setFont('helvetica', 'normal');
  P.setFontSize(9);
  [
    c.forme,
    c.adr,
    c.ville,
    c.siret ? 'SIRET ' + c.siret : '',
    c.tvai ? 'TVA ' + c.tvai : '',
    c.mail,
  ]
    .filter((l): l is string => Boolean(l))
    .forEach((l, i) => P.text(l, 15, 26 + i * 4.5));
  P.setFont('helvetica', 'bold');
  P.setFontSize(20);
  P.text(isDev ? 'DEVIS' : 'FACTURE', 195, 20, { align: 'right' });
  P.setFontSize(10);
  P.text('N° ' + f.numero, 195, 27, { align: 'right' });
  P.setFont('helvetica', 'normal');
  P.text('Date : ' + frDate(f.date), 195, 32, { align: 'right' });
  if (isDev) {
    const validite = (f as Devis).validite;
    if (validite) P.text("Valable jusqu'au " + frDate(validite), 195, 37, { align: 'right' });
  } else {
    const echeance = (f as Facture).echeance;
    if (echeance) P.text('Échéance : ' + frDate(echeance), 195, 37, { align: 'right' });
  }
  P.setFont('helvetica', 'bold');
  P.text('Facturé à', 120, 56);
  P.setFont('helvetica', 'normal');
  [
    f.client,
    ...String(f.clientAdr || '').split('\n'),
    f.clientSiret ? 'SIREN ' + String(f.clientSiret).slice(0, 9) : '',
    f.clientTva ? 'TVA ' + f.clientTva : '',
  ]
    .filter((l): l is string => Boolean(l))
    .forEach((l, i) => P.text(l, 120, 62 + i * 5));
  let y = 92;
  P.setFillColor(184, 245, 208);
  P.rect(15, y - 5, 180, 8, 'F');
  P.setFont('helvetica', 'bold');
  P.text('Désignation', 17, y);
  P.text('Qté', 125, y, { align: 'right' });
  P.text('PU HT', 158, y, { align: 'right' });
  P.text('Total HT', 193, y, { align: 'right' });
  P.setFont('helvetica', 'normal');
  y += 9;
  (f.lignes ?? []).forEach((l) => {
    const desc = P.splitTextToSize(l.desc || '', 95);
    P.text(desc, 17, y);
    P.text(String(l.qte), 125, y, { align: 'right' });
    P.text(E(l.pu as number), 158, y, { align: 'right' });
    P.text(E(num(l.qte) * num(l.pu)), 193, y, { align: 'right' });
    y += desc.length * 5 + 3;
    if (y > 250) {
      P.addPage();
      y = 20;
    }
  });
  y += 4;
  P.line(120, y, 195, y);
  y += 7;
  (
    [
      ['Total HT', t.ht],
      ['TVA ' + num(f.taux) + ' %', t.tva],
    ] as const
  ).forEach(([a, b]) => {
    P.text(a, 125, y);
    P.text(E(b), 193, y, { align: 'right' });
    y += 6;
  });
  P.setFont('helvetica', 'bold');
  P.setFontSize(12);
  P.text('Total TTC', 125, y + 1);
  P.text(E(t.ttc), 193, y + 1, { align: 'right' });
  P.setFont('helvetica', 'normal');
  P.setFontSize(8);
  y = 262;
  if (isDev) {
    P.setFont('helvetica', 'normal');
    P.setFontSize(9);
    P.text('Bon pour accord (date, signature et cachet) :', 120, Math.min(y + 18, 240));
    P.rect(120, Math.min(y + 21, 243), 75, 16);
  }
  // mentions de la v1, reprises telles quelles
  const m = [
    num(f.taux) === 0 ? 'Exonération de TVA, article 262 I du CGI (exportation).' : '',
    c.iban ? 'Paiement par virement : IBAN ' + c.iban : '',
    // un particulier ne doit ni ces pénalités ni l'indemnité de 40 € (voir `MENTIONS`)
    isDev || estParticulier(f)
      ? ''
      : "En cas de retard de paiement : pénalités au taux de 3 fois le taux d'intérêt légal et indemnité forfaitaire pour frais de recouvrement de 40 EUR (art. L441-10 du Code de commerce). Pas d'escompte pour paiement anticipé.",
    [c.nom, c.forme, c.rcs ? 'RCS ' + c.rcs : '', c.siret ? 'SIRET ' + c.siret : '']
      .filter(Boolean)
      .join(' · '),
  ].filter(Boolean);
  m.forEach((l) => {
    const s = P.splitTextToSize(l, 180);
    P.text(s, 15, y);
    y += s.length * 3.6 + 1;
  });
  return { ok: true, nom: (isDev ? 'Devis ' : 'Facture ') + f.numero + '.pdf', pdf: P };
}
