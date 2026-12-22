/**
 * Plaquette de présentation pour la banque, en PDF : couverture, chiffres
 * clés, graphiques, soldes intermédiaires de gestion, 9 ratios, structure
 * financière et comptes résumés (`plaquettePdf` de la v1, même mise en page).
 */
import {
  annualData,
  annualTotals,
  coInfo,
  eurK,
  evo,
  indicateurs,
  n0,
  pdfT,
  sigOf,
  type TotauxAnnuels,
} from '../comptes-annuels';
import { MOIS, frDate } from '../dates';
import { r2 } from '../nombres';
import type { Dossier } from '../types';
import type { Couleur, FabriquePdf, OptionsTexte, ResultatPdf } from './surface';

const NAVY: Couleur = [20, 33, 61];
const GREEN: Couleur = [43, 182, 115];
const INK: Couleur = [28, 32, 40];
const MUT: Couleur = [110, 116, 128];
const LINE: Couleur = [225, 228, 234];
const SOFT: Couleur = [244, 246, 249];
const ROUGE: Couleur = [214, 69, 65];
const BLANC: Couleur = [255, 255, 255];
const NUANCES: readonly Couleur[] = [NAVY, [60, 90, 150], [120, 150, 200], [180, 195, 220], GREEN];

type Valeur = number | null | '' | undefined;

/**
 * Dessine la plaquette de l'exercice `y`.
 *
 * La présentation, le dirigeant, la date de création et l'objet de la demande
 * viennent de la fiche de la société.
 *
 * @param aujourdhui date d'édition (AAAA-MM-JJ)
 */
export function plaquettePdf(
  nouveau: FabriquePdf,
  d: Dossier,
  y: number,
  aujourdhui: string,
): ResultatPdf {
  const N0 = annualData(d, y, y);
  if (!N0 || N0.ouverture || !N0.CR || !N0.R) {
    return { ok: false, erreur: 'Pas de chiffres pour ' + y };
  }
  const N = { ...N0, CR: N0.CR, R: N0.R };
  const M = annualData(d, y - 1, y);
  const hasM = !!M && !M.ouverture;
  const TN = annualTotals(N) as TotauxAnnuels;
  const TM = M ? annualTotals(M) : null;
  const co = coInfo(d);
  const c = d.cfg;
  const G = sigOf(N.CR);
  const Gm = hasM && M && M.CR ? sigOf(M.CR) : null;
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const txt = (s: string | number, x: number, yPos: number, o?: OptionsTexte): unknown =>
    P.text(pdfT(s), x, yPos, o);
  const fill = (k: Couleur): unknown => P.setFillColor(...k);
  const col = (k: Couleur): unknown => P.setTextColor(...k);
  const draw = (k: Couleur): unknown => P.setDrawColor(...k);
  let page = 0;
  const frame = (title: string, kicker: string): void => {
    P.addPage();
    page++;
    fill(NAVY);
    P.rect(0, 0, 210, 24, 'F');
    fill(GREEN);
    P.rect(0, 24, 210, 1.2, 'F');
    col(BLANC);
    P.setFont('helvetica', 'bold');
    P.setFontSize(15);
    txt(title, 15, 15.5);
    P.setFont('helvetica', 'normal');
    P.setFontSize(8.5);
    col([190, 200, 220]);
    txt(kicker || co.nom, 195, 15.5, { align: 'right' });
    col(MUT);
    P.setFontSize(7.5);
    txt(co.nom + ' · Dossier financier ' + y, 15, 289);
    txt(String(page + 1), 195, 289, { align: 'right' });
    draw(LINE);
    P.setLineWidth(0.3);
    P.line(15, 284, 195, 284);
    col(INK);
  };
  const h2 = (s: string, yPos: number): void => {
    P.setFont('helvetica', 'bold');
    P.setFontSize(11.5);
    col(NAVY);
    txt(s, 15, yPos);
    fill(GREEN);
    P.rect(15, yPos + 1.8, 10, 0.9, 'F');
    col(INK);
  };
  const evolution = (e: number): string => (e >= 0 ? '+' : '') + e.toFixed(1).replace('.', ',');

  // ---- couverture
  fill(NAVY);
  P.rect(0, 0, 210, 190, 'F');
  fill(GREEN);
  P.rect(15, 58, 24, 2, 'F');
  col([190, 200, 220]);
  P.setFont('helvetica', 'normal');
  P.setFontSize(11);
  txt('DOSSIER DE PRÉSENTATION FINANCIÈRE', 15, 50);
  col(BLANC);
  P.setFont('helvetica', 'bold');
  const nm = P.splitTextToSize(pdfT(co.nom), 180);
  P.setFontSize((nm[0] ?? '').length > 18 ? 30 : 38);
  P.text(nm.slice(0, 2), 15, 80);
  P.setFont('helvetica', 'normal');
  P.setFontSize(14);
  col([210, 220, 235]);
  txt('Exercice clos le 31 décembre ' + y, 15, 80 + nm.slice(0, 2).length * 14);
  // chiffres clés sur la couverture
  const cov: [string, string][] = [
    ["Chiffre d'affaires", eurK(G.ca)],
    ['Résultat net', eurK(G.net)],
    ['Trésorerie', eurK(r2(N.A.dispo - N.P.decouverts))],
  ];
  cov.forEach(([l, v], i) => {
    const x = 15 + i * 61;
    fill([32, 48, 84]);
    P.roundedRect(x, 140, 57, 32, 2, 2, 'F');
    col([170, 185, 210]);
    P.setFontSize(8.5);
    txt(l.toUpperCase(), x + 5, 150);
    col(BLANC);
    P.setFont('helvetica', 'bold');
    P.setFontSize(17);
    txt(v, x + 5, 163);
    P.setFont('helvetica', 'normal');
  });
  col(INK);
  P.setFontSize(10);
  let cy = 206;
  (
    [
      ['Forme', co.forme],
      ['SIREN', co.siren && co.siren + (co.rcs ? ' · RCS ' + co.rcs : '')],
      ['Siège', co.adr],
      ['Activité', co.naf && 'Code APE ' + co.naf],
      ['Dirigeant', c.dirigeant],
      ['Création', c.creation && frDate(c.creation)],
    ] as [string, string | undefined][]
  )
    .filter((x) => x[1])
    .forEach(([l, v]) => {
      col(MUT);
      P.setFontSize(8.5);
      txt(l.toUpperCase(), 15, cy);
      col(INK);
      P.setFontSize(10.5);
      txt(v ?? '', 50, cy);
      cy += 8;
    });
  col(MUT);
  P.setFontSize(8);
  txt(
    'Document établi le ' +
      frDate(aujourdhui) +
      ' à partir de la comptabilité de la société. Chiffres non audités.',
    15,
    284,
  );

  // ---- page 2 : l'entreprise et les chiffres clés
  frame("L'entreprise en bref", 'Exercice ' + y);
  let yy = 38;
  if (c.presentation) {
    h2('Activité', yy);
    yy += 9;
    P.setFont('helvetica', 'normal');
    P.setFontSize(10);
    const L = P.splitTextToSize(pdfT(c.presentation), 180).slice(0, 8);
    P.text(L, 15, yy);
    yy += L.length * 4.8 + 6;
  }
  if (c.demande) {
    fill([233, 248, 240]);
    const L = P.splitTextToSize(pdfT(c.demande), 164).slice(0, 3);
    P.roundedRect(15, yy - 4, 180, 8 + L.length * 4.8, 2, 2, 'F');
    fill(GREEN);
    P.rect(15, yy - 4, 1.5, 8 + L.length * 4.8, 'F');
    P.setFont('helvetica', 'bold');
    P.setFontSize(8.5);
    col(NAVY);
    txt('OBJET DE LA DEMANDE', 21, yy + 1);
    P.setFont('helvetica', 'normal');
    P.setFontSize(10);
    col(INK);
    P.text(L, 21, yy + 6);
    yy += L.length * 4.8 + 12;
  }
  h2('Chiffres clés ' + y, yy);
  yy += 7;
  const kpi: [string, number, Valeur][] = [
    ["Chiffre d'affaires HT", G.ca, Gm && Gm.ca],
    ['Marge commerciale', G.mc, Gm && Gm.mc],
    ["Excédent brut d'exploitation", G.ebe, Gm && Gm.ebe],
    ['Résultat net', G.net, Gm && Gm.net],
    ['Capitaux propres', TN.cp, TM && TM.cp],
    ['Trésorerie nette', r2(N.A.dispo - N.P.decouverts), M ? r2(M.A.dispo - M.P.decouverts) : null],
  ];
  kpi.forEach(([l, v, m], i) => {
    const x = 15 + (i % 3) * 61;
    const ky = yy + Math.floor(i / 3) * 30;
    fill(SOFT);
    P.roundedRect(x, ky, 57, 26, 2, 2, 'F');
    col(MUT);
    P.setFontSize(7.8);
    P.setFont('helvetica', 'normal');
    txt(l, x + 4, ky + 7);
    col(INK);
    P.setFont('helvetica', 'bold');
    P.setFontSize(15);
    txt(eurK(v), x + 4, ky + 16);
    const e = m != null && hasM ? evo(v, m as number) : null;
    if (e != null && isFinite(e)) {
      P.setFontSize(8);
      col(e >= 0 ? GREEN : ROUGE);
      txt(evolution(e) + ' % vs ' + (y - 1), x + 4, ky + 22.5);
    } else {
      P.setFontSize(7.5);
      col(MUT);
      P.setFont('helvetica', 'normal');
      txt(hasM ? '' : 'premier exercice suivi', x + 4, ky + 22.5);
    }
  });
  yy += 66;
  // graphique du chiffre d'affaires mensuel
  h2("Chiffre d'affaires mois par mois", yy);
  yy += 8;
  const mo = N.R.months.map((m) => m.ca);
  const mx = Math.max(1, ...mo);
  const ch = 52;
  const bw = 11.2;
  const gx = 20;
  draw(LINE);
  P.setLineWidth(0.2);
  for (let k = 0; k <= 4; k++) {
    const ly = yy + ch - (ch * k) / 4;
    P.line(gx, ly, 195, ly);
    col(MUT);
    P.setFontSize(6.5);
    P.setFont('helvetica', 'normal');
    if (k) {
      txt(
        mx >= 1e4
          ? Math.round((mx * k) / 4000).toLocaleString('fr-FR') + ' k€'
          : Math.round((mx * k) / 4) + ' €',
        gx - 1,
        ly - 0.8,
        { align: 'right' },
      );
    }
  }
  mo.forEach((v, i) => {
    const h = (Math.max(0, v) / mx) * ch;
    const x = gx + 4 + i * 14.4;
    fill(v === Math.max(...mo) ? GREEN : NAVY);
    if (h > 0) P.rect(x, yy + ch - h, bw, h, 'F');
    col(MUT);
    P.setFontSize(7);
    txt((MOIS[i] ?? '').slice(0, 3) + '.', x + bw / 2, yy + ch + 4.5, { align: 'center' });
  });
  yy += ch + 12;
  // répartition des charges
  if (yy < 240) {
    h2("Où va le chiffre d'affaires", yy);
    yy += 8;
    const C = N.CR;
    const ca = Math.max(1, G.ca);
    const parts = (
      [
        ['Achats de marchandises', r2(C.achatsMarch + C.varStock)],
        ['Charges externes', C.externes],
        ['Personnel', G.perso],
        ['Impôts et taxes', C.impots],
        ['Résultat net', Math.max(0, G.net)],
      ] as [string, number][]
    ).filter((p) => p[1] > 0);
    let x = 15;
    parts.forEach(([, v], i) => {
      const w = Math.max(0.5, (v / ca) * 180);
      fill(NUANCES[i % 5] as Couleur);
      P.rect(x, yy, Math.min(w, 195 - x), 7, 'F');
      x += w;
    });
    yy += 12;
    parts.forEach(([l, v], i) => {
      const lx = 15 + (i % 3) * 61;
      const ly = yy + Math.floor(i / 3) * 6;
      fill(NUANCES[i % 5] as Couleur);
      P.rect(lx, ly - 2.6, 3, 3, 'F');
      col(INK);
      P.setFontSize(8);
      txt(l + ' · ' + Math.round((v / ca) * 100) + ' %', lx + 5, ly);
    });
  }

  // ---- page 3 : rentabilité
  frame('Rentabilité', 'Soldes intermédiaires de gestion');
  yy = 38;
  h2('Soldes intermédiaires de gestion', yy);
  yy += 8;
  const sig: [string, number, Valeur, 1?][] = [
    ['Ventes de marchandises', G.ventes, Gm && Gm.ventes],
    ['Marge commerciale', G.mc, Gm && Gm.mc, 1],
    ['Production vendue', G.prod, Gm && Gm.prod],
    ['Consommations externes', G.conso, Gm && Gm.conso],
    ['Valeur ajoutée', G.va, Gm && Gm.va, 1],
    ['Charges de personnel', G.perso, Gm && Gm.perso],
    ["Excédent brut d'exploitation (EBE)", G.ebe, Gm && Gm.ebe, 1],
    ["Résultat d'exploitation", G.rex, Gm && Gm.rex, 1],
    ['Résultat courant avant impôt', G.rcai, Gm && Gm.rcai],
    ['Impôt sur les sociétés (estimé)', G.is, Gm && Gm.is],
    ['Résultat net', G.net, Gm && Gm.net, 1],
    ["Capacité d'autofinancement", G.caf, Gm && Gm.caf, 1],
  ];
  const th = (cols: [string, number, 1?][], yPos: number): void => {
    fill(NAVY);
    P.rect(15, yPos, 180, 7, 'F');
    col(BLANC);
    P.setFont('helvetica', 'bold');
    P.setFontSize(8);
    cols.forEach(([t, x, a]) => txt(t, x, yPos + 4.8, a ? { align: 'right' } : undefined));
  };
  th(
    [
      ['', 17],
      [String(y), 128, 1],
      ['% CA', 148, 1],
      [hasM ? String(y - 1) : '', 172, 1],
      [hasM ? 'Évolution' : '', 193, 1],
    ],
    yy,
  );
  yy += 7;
  sig.forEach(([l, v, m, b], i) => {
    if (i % 2) {
      fill(SOFT);
      P.rect(15, yy, 180, 6.4, 'F');
    }
    P.setFont('helvetica', b ? 'bold' : 'normal');
    P.setFontSize(8.8);
    col(b ? NAVY : INK);
    txt(l, 17, yy + 4.4);
    col(INK);
    txt(n0(v) || '0', 128, yy + 4.4, { align: 'right' });
    col(MUT);
    txt(G.ca ? ((v / G.ca) * 100).toFixed(1).replace('.', ',') + ' %' : '', 148, yy + 4.4, {
      align: 'right',
    });
    col(INK);
    if (hasM) {
      txt(n0(m) || '0', 172, yy + 4.4, { align: 'right' });
      const e = evo(v, m as number | null);
      if (e != null && isFinite(e)) {
        col(e >= 0 ? GREEN : ROUGE);
        txt(evolution(e) + ' %', 193, yy + 4.4, { align: 'right' });
      }
    }
    yy += 6.4;
  });
  yy += 10;
  h2('Indicateurs', yy);
  yy += 8;
  const I = indicateurs(N, TN);
  const bfr = I.bfr;
  I.ratios.forEach(([l, v, texte], i) => {
    const x = 15 + (i % 3) * 61;
    const ky = yy + Math.floor(i / 3) * 27;
    draw(LINE);
    P.setLineWidth(0.3);
    P.roundedRect(x, ky, 57, 23, 2, 2, 'S');
    fill(GREEN);
    P.rect(x, ky + 4, 1.2, 8, 'F');
    col(MUT);
    P.setFont('helvetica', 'normal');
    P.setFontSize(7.6);
    txt(l, x + 4, ky + 6.5);
    col(NAVY);
    P.setFont('helvetica', 'bold');
    P.setFontSize(14);
    txt(v, x + 4, ky + 14.5);
    col(MUT);
    P.setFont('helvetica', 'normal');
    P.setFontSize(6.6);
    P.text(P.splitTextToSize(pdfT(texte), 50), x + 4, ky + 19.5);
  });

  // ---- page 4 : structure financière
  frame('Structure financière', 'Bilan au 31/12/' + y);
  yy = 38;
  h2('Bilan simplifié', yy);
  yy += 8;
  const AS: [string, number][] = [
    ['Immobilisations nettes', TN.immoNet],
    ['Stock de marchandises', N.A.stock],
    ['Créances clients', N.A.clients],
    ['Autres créances', r2(TN.circ - N.A.stock - N.A.clients - N.A.dispo)],
    ['Trésorerie', N.A.dispo],
  ];
  const PS: [string, number][] = [
    ['Capitaux propres', TN.cp],
    ['Emprunts et découverts', r2(N.P.emprunts + N.P.decouverts)],
    ['Dettes fournisseurs', N.P.fournisseurs],
    [
      'Dettes fiscales et sociales',
      r2(N.P.personnel + N.P.sociaux + N.P.etatIs + N.P.etatTva + N.P.autresImpots),
    ],
    [
      'Autres dettes',
      r2(N.P.associes + N.P.autresDettes + N.P.avancesRecues + N.P.pca + Math.max(0, TN.ecart)),
    ],
  ];
  const tot = Math.max(1, TN.actif, TN.passif);
  const H = 120;
  const colsA: readonly Couleur[] = NUANCES;
  const colsP: readonly Couleur[] = [
    GREEN,
    NAVY,
    NUANCES[1] as Couleur,
    NUANCES[2] as Couleur,
    NUANCES[3] as Couleur,
  ];
  const stack = (x: number, arr: [string, number][], cl: readonly Couleur[], lab: string): void => {
    col(MUT);
    P.setFont('helvetica', 'bold');
    P.setFontSize(8);
    txt(lab, x + 20, yy - 1.5, { align: 'center' });
    let sy = yy;
    arr.forEach(([, v], i) => {
      if (v <= 0) return;
      const h = (v / tot) * H;
      const couleur = cl[i] as Couleur;
      fill(couleur);
      P.rect(x, sy, 40, h, 'F');
      if (h > 7) {
        col(i === 0 || couleur === NAVY || couleur[0] === 60 ? BLANC : INK);
        P.setFont('helvetica', 'bold');
        P.setFontSize(7.5);
        txt(Math.round((v / tot) * 100) + ' %', x + 20, sy + h / 2 + 1.3, { align: 'center' });
      }
      sy += h;
    });
  };
  stack(15, AS, colsA, 'ACTIF');
  stack(60, PS, colsP, 'PASSIF');
  const leg = (x: number, arr: [string, number][], cl: readonly Couleur[]): number => {
    let ly = yy + 3;
    arr.forEach(([l, v], i) => {
      fill(cl[i] as Couleur);
      P.rect(x, ly - 2.6, 3, 3, 'F');
      col(INK);
      P.setFont('helvetica', 'normal');
      P.setFontSize(8.5);
      txt(l, x + 5, ly);
      P.setFont('helvetica', 'bold');
      txt(n0(v) || '0', 195, ly, { align: 'right' });
      ly += 6;
    });
    return ly;
  };
  col(NAVY);
  P.setFont('helvetica', 'bold');
  P.setFontSize(9);
  txt('Actif', 108, yy - 1.5);
  let ly = leg(108, AS, colsA);
  draw(LINE);
  P.line(108, ly - 3, 195, ly - 3);
  col(INK);
  P.setFont('helvetica', 'bold');
  P.setFontSize(8.5);
  txt('Total actif', 113, ly + 1);
  txt(n0(TN.actif), 195, ly + 1, { align: 'right' });
  yy = ly + 12;
  col(NAVY);
  P.setFontSize(9);
  txt('Passif', 108, yy - 1.5);
  ly = leg(108, PS, colsP);
  P.line(108, ly - 3, 195, ly - 3);
  col(INK);
  P.setFont('helvetica', 'bold');
  P.setFontSize(8.5);
  txt('Total passif', 113, ly + 1);
  // comme en v1 : le total du passif repris ici est celui de l'actif
  txt(n0(TN.actif), 195, ly + 1, { align: 'right' });
  yy = 38 + 8 + H + 14;
  h2('Équilibre financier', yy);
  yy += 8;
  (
    [
      ['Fonds de roulement', I.fr, 'Ressources stables - immobilisations'],
      ['Besoin en fonds de roulement', bfr, "Financement du cycle d'exploitation"],
      ['Trésorerie nette', I.tn, 'Fonds de roulement - BFR'],
    ] as [string, number, string][]
  ).forEach(([l, v, texte], i) => {
    const x = 15 + i * 61;
    fill(i === 2 ? [233, 248, 240] : SOFT);
    P.roundedRect(x, yy, 57, 24, 2, 2, 'F');
    col(MUT);
    P.setFont('helvetica', 'normal');
    P.setFontSize(7.8);
    txt(l, x + 4, yy + 6.5);
    col(i === 2 ? GREEN : NAVY);
    P.setFont('helvetica', 'bold');
    P.setFontSize(15);
    txt(eurK(v), x + 4, yy + 15);
    col(MUT);
    P.setFont('helvetica', 'normal');
    P.setFontSize(6.8);
    txt(texte, x + 4, yy + 20.5);
  });

  // ---- page 5 : comptes résumés
  frame('Comptes résumés', 'Bilan et compte de résultat');
  yy = 38;
  const two = (title: string, rows: [string, number, Valeur, 1?][]): void => {
    h2(title, yy);
    yy += 7;
    th(
      [
        ['', 17],
        [String(y), 160, 1],
        [hasM || M ? String(y - 1) + (M && M.ouverture ? ' (ouv.)' : '') : '', 193, 1],
      ],
      yy,
    );
    yy += 7;
    rows.forEach(([l, v, m, b], i) => {
      if (i % 2) {
        fill(SOFT);
        P.rect(15, yy, 180, 5.8, 'F');
      }
      P.setFont('helvetica', b ? 'bold' : 'normal');
      P.setFontSize(8.5);
      col(b ? NAVY : INK);
      txt(l, 17, yy + 4);
      col(INK);
      txt(n0(v) || '0', 160, yy + 4, { align: 'right' });
      if (m != null && m !== '') txt(n0(m) || '0', 193, yy + 4, { align: 'right' });
      yy += 5.8;
    });
    yy += 7;
  };
  two('Bilan au 31 décembre', [
    ['Immobilisations nettes', TN.immoNet, TM && TM.immoNet],
    ['Stock', N.A.stock, M && M.A.stock],
    ['Créances clients', N.A.clients, M && M.A.clients],
    [
      'Autres créances',
      r2(TN.circ - N.A.stock - N.A.clients - N.A.dispo),
      TM && M && r2(TM.circ - M.A.stock - M.A.clients - M.A.dispo),
    ],
    ['Disponibilités', N.A.dispo, M && M.A.dispo],
    ['Total actif', TN.actif, TM && TM.actif, 1],
    ['Capitaux propres', TN.cp, TM && TM.cp, 1],
    ["dont résultat de l'exercice", N.P.resultat, M && !M.ouverture ? M.P.resultat : ''],
    [
      'Emprunts et découverts',
      r2(N.P.emprunts + N.P.decouverts),
      M && r2(M.P.emprunts + M.P.decouverts),
    ],
    ['Dettes fournisseurs', N.P.fournisseurs, M && M.P.fournisseurs],
    [
      'Dettes fiscales et sociales',
      r2(N.P.personnel + N.P.sociaux + N.P.etatIs + N.P.etatTva),
      M && r2(M.P.personnel + M.P.sociaux + M.P.etatIs + M.P.etatTva),
    ],
    [
      'Autres dettes',
      r2(N.P.associes + N.P.autresDettes + N.P.avancesRecues + N.P.pca),
      M && r2(M.P.associes + M.P.autresDettes + M.P.avancesRecues + M.P.pca),
    ],
    ['Total passif', TN.passif, TM && TM.passif, 1],
  ]);
  const C = N.CR;
  const Cm = hasM && M ? M.CR : null;
  two('Compte de résultat', [
    ["Chiffre d'affaires", C.ca, Cm && Cm.ca, 1],
    [
      'Achats de marchandises et variation de stock',
      r2(C.achatsMarch + C.varStock),
      Cm && r2(Cm.achatsMarch + Cm.varStock),
    ],
    ['Autres achats et charges externes', C.externes, Cm && Cm.externes],
    ['Impôts et taxes', C.impots, Cm && Cm.impots],
    [
      'Salaires et charges sociales',
      r2(C.salaires + C.charSoc),
      Cm && r2(Cm.salaires + Cm.charSoc),
    ],
    [
      'Dotations et autres charges',
      r2(C.dotations + C.autresCh),
      Cm && r2(Cm.dotations + Cm.autresCh),
    ],
    ["Résultat d'exploitation", C.resExpl, Cm && Cm.resExpl, 1],
    [
      'Résultat financier et exceptionnel',
      r2(C.resFin + C.resExc),
      Cm && r2(Cm.resFin + Cm.resExc),
    ],
    ['Impôt sur les sociétés (estimé)', C.is, Cm && Cm.is],
    ['Résultat net', C.net, Cm && Cm.net, 1],
  ]);
  col(MUT);
  P.setFont('helvetica', 'italic');
  P.setFontSize(7.5);
  P.text(
    P.splitTextToSize(
      pdfT(
        'Chiffres issus de la comptabilité de la société au ' +
          frDate(aujourdhui) +
          ", avant écritures d'inventaire de l'expert-comptable. Les comptes annuels détaillés sont disponibles sur demande.",
      ),
      180,
    ),
    15,
    Math.min(yy + 2, 276),
  );
  return {
    ok: true,
    nom:
      'plaquette-' +
      (co.nom || 'societe')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') +
      '-' +
      y +
      '.pdf',
    pdf: P,
  };
}
