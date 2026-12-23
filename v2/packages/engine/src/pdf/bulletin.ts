/** Bulletin de paie en PDF (`bulletinPdf` de la v1, même mise en page). */
import { MOIS, endOfMonth, frDate } from '../dates';
import { tauxDe } from '../paie';
import { enJours, nomStatut, type SuiviPaie } from '../suivi-paie';
import { montantPdf } from '../texte';
import type { DetailBulletin, Dossier, LigneBulletin, Salarie, VariablesPaie } from '../types';
import type { FabriquePdf, ResultatPdf, SurfacePdf } from './surface';

/** Les deux petits tableaux du bas : congés payés à gauche, cumuls de l'année à droite. */
function congesEtCumuls(P: SurfacePdf, S: SuiviPaie, depart: number): number {
  let y = depart;
  // il faut la place des tableaux et de la mention légale
  if (y > 256) {
    P.addPage();
    y = 20;
  }
  const montant = (v: number | null): string => (v === null ? 'non connu' : montantPdf(v));
  const { conges, cumuls } = S;
  const tableau = (x: number, titre: string, lignes: [string, string][]): void => {
    P.setFillColor(184, 245, 208);
    P.rect(x - 1, y - 4, 88, 6, 'F');
    P.setFont('helvetica', 'bold');
    P.text(titre, x, y);
    P.setFont('helvetica', 'normal');
    lignes.forEach(([a, b], i) => {
      P.text(a, x, y + 6 + i * 4.2);
      P.text(b, x + 86, y + 6 + i * 4.2, { align: 'right' });
    });
  };
  tableau(15, 'Congés payés (jours ouvrables)', [
    ['Acquis depuis le ' + frDate(conges.debut), enJours(conges.acquis)],
    ['Pris depuis le ' + frDate(conges.debut), enJours(conges.pris)],
    ['Restants', enJours(conges.restants)],
    ...(conges.caisse
      ? ([['Compteur indicatif : congés gérés par la caisse', '']] as [string, string][])
      : []),
  ]);
  tableau(109, 'Cumuls ' + S.annee, [
    ['Salaire brut', montant(cumuls.brut)],
    ['Net payé', montant(cumuls.net)],
    ['Net imposable', montant(cumuls.netImp)],
    ['Heures payées', cumuls.heures === null ? 'non connu' : enJours(cumuls.heures)],
  ]);
  return y + 6 + 4 * 4.2;
}

/**
 * @param sal le salarié (au moins son nom)
 * @param v les variables du mois (mois, date de paie, heures supplémentaires…)
 * @param detail le résultat du calcul du bulletin, tel qu'il est gardé avec lui
 *   (`L` est l'ancien nom de `lignes` : la v1 ne savait pas réimprimer ces bulletins-là)
 * @param suivi numéro, congés et cumuls. Avec lui, le bulletin porte aussi les mentions de la
 *   v2 (adresse, matricule, statut, ancienneté) ; sans lui, c'est exactement celui de la v1.
 */
export function bulletinPdf(
  nouveau: FabriquePdf,
  d: Dossier,
  sal: Pick<Salarie, 'nom'> & Partial<Salarie>,
  v: VariablesPaie,
  detail: Partial<DetailBulletin> & { L?: LigneBulletin[] },
  suivi?: SuiviPaie,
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
  if (suivi) {
    P.setFontSize(10);
    P.text('Bulletin n° ' + suivi.numero, 15, 21);
  }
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
  const mentions = [
    sal.nom,
    ...(suivi
      ? [
          sal.adr,
          sal.ville,
          [
            sal.matricule ? 'Matricule : ' + sal.matricule : '',
            sal.statut ? 'Statut : ' + nomStatut(sal.statut).toLowerCase() : '',
          ]
            .filter(Boolean)
            .join(' · '),
        ]
      : []),
    sal.emploi ? 'Emploi : ' + sal.emploi : '',
    sal.classification ? 'Classification : ' + sal.classification : '',
    [
      sal.entree ? 'Entrée le ' + frDate(sal.entree) : '',
      suivi && (sal.anciennete || sal.entree)
        ? "Date d'ancienneté : " + frDate(sal.anciennete || sal.entree)
        : '',
    ]
      .filter(Boolean)
      .join(' · '),
    sal.secu ? 'N° SS : ' + sal.secu : '',
  ].filter(Boolean);
  mentions.forEach((l, i) => P.text(String(l), 115, 32 + i * 4));
  // les mentions de la v2 peuvent descendre plus bas que celles de la v1 (six lignes)
  let y = Math.max(56, 32 + mentions.length * 4 + 4);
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
  // une base à quatre chiffres passe à la ligne : la v1 la recouvrait du bandeau vert
  if (suivi) y += 1.5;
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
  if (suivi) y = congesEtCumuls(P, suivi, y + 2);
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
