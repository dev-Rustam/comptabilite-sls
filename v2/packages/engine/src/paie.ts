/**
 * Bulletin de paie : calcul des cotisations (`06-paie` de la v1).
 *
 * Les taux par défaut sont ceux de la v1, à jour au 1er juin 2026 ; chaque
 * société peut les modifier. Cas de référence : 24 heures à 12,31 € avec la
 * prévoyance de la convention donnent un net de 233,03 €.
 */
import { num, r2 } from './nombres';
import type { DetailBulletin, LigneBulletin, Salarie, VariablesPaie } from './types';

/** Taux et paramètres de paie. */
export interface Taux {
  /** Date de mise à jour des taux (AAAA-MM-JJ). */
  maj: string;
  smicH: number;
  smicJanAn: number;
  pmss: number;
  heuresMois: number;
  effectif: number;
  at: number;
  malPat: number;
  vplSal: number;
  vplPat: number;
  vdpSal: number;
  vdpPat: number;
  afPat: number;
  chomPat: number;
  agsPat: number;
  csaPat: number;
  fnalPat: number;
  t1Sal: number;
  t1Pat: number;
  ceg1Sal: number;
  ceg1Pat: number;
  t2Sal: number;
  t2Pat: number;
  ceg2Sal: number;
  ceg2Pat: number;
  cetSal: number;
  cetPat: number;
  formPat: number;
  apprPat: number;
  dialPat: number;
  csgD: number;
  csgND: number;
  crds: number;
  assietteCsg: number;
  rgTmin: number;
  rgTdelta: number;
  rgP: number;
  rgSmicCourant: number;
  hsRedSal: number;
  hsDeducPat: number;
  cfpBulletin: number;
}

/** Valeurs par défaut de la v1 (à jour au 1er juin 2026). */
export const TAUX_DEF: Readonly<Taux> = {
  maj: '2026-06-01',
  smicH: 12.31,
  smicJanAn: 21876.4,
  pmss: 4005,
  heuresMois: 151.67,
  effectif: 1,
  at: 1.5,
  malPat: 13,
  vplSal: 6.9,
  vplPat: 8.55,
  vdpSal: 0.4,
  vdpPat: 2.11,
  afPat: 5.25,
  chomPat: 4.0,
  agsPat: 0.25,
  csaPat: 0.3,
  fnalPat: 0.1,
  t1Sal: 3.15,
  t1Pat: 4.72,
  ceg1Sal: 0.86,
  ceg1Pat: 1.29,
  t2Sal: 8.64,
  t2Pat: 12.95,
  ceg2Sal: 1.08,
  ceg2Pat: 1.62,
  cetSal: 0.14,
  cetPat: 0.21,
  formPat: 0.55,
  apprPat: 0.68,
  dialPat: 0.016,
  csgD: 6.8,
  csgND: 2.4,
  crds: 0.5,
  assietteCsg: 98.25,
  rgTmin: 0.02,
  rgTdelta: 0.3781,
  rgP: 1.75,
  rgSmicCourant: 1,
  hsRedSal: 11.31,
  hsDeducPat: 1.5,
  cfpBulletin: 0,
};

/** Libellé de chaque paramètre, pour l'écran « Paramètres de paie ». */
export const TAUX_LAB: Readonly<Record<keyof Taux, string>> = {
  maj: 'Taux à jour au',
  smicH: 'SMIC horaire brut (€)',
  smicJanAn: 'SMIC annuel pour la réduction générale (€)',
  pmss: 'Plafond mensuel de la Sécurité sociale (€)',
  heuresMois: 'Heures mensuelles à temps plein',
  effectif: 'Nombre de salariés de la société',
  at: 'Taux accident du travail de ta société (%)',
  malPat: 'Maladie (employeur %)',
  vplSal: 'Vieillesse plafonnée (salarié %)',
  vplPat: 'Vieillesse plafonnée (employeur %)',
  vdpSal: 'Vieillesse déplafonnée (salarié %)',
  vdpPat: 'Vieillesse déplafonnée (employeur %)',
  afPat: 'Allocations familiales (employeur %)',
  chomPat: 'Assurance chômage (employeur %)',
  agsPat: 'AGS (employeur %)',
  csaPat: 'Contribution solidarité autonomie (employeur %)',
  fnalPat: 'FNAL (employeur %)',
  t1Sal: 'Retraite complémentaire T1 (salarié %)',
  t1Pat: 'Retraite complémentaire T1 (employeur %)',
  ceg1Sal: 'CEG T1 (salarié %)',
  ceg1Pat: 'CEG T1 (employeur %)',
  t2Sal: 'Retraite complémentaire T2 (salarié %)',
  t2Pat: 'Retraite complémentaire T2 (employeur %)',
  ceg2Sal: 'CEG T2 (salarié %)',
  ceg2Pat: 'CEG T2 (employeur %)',
  cetSal: 'CET (salarié %)',
  cetPat: 'CET (employeur %)',
  formPat: 'Formation professionnelle (employeur %)',
  apprPat: "Taxe d'apprentissage (employeur %)",
  dialPat: 'Dialogue social (employeur %)',
  csgD: 'CSG déductible (%)',
  csgND: 'CSG non déductible (%)',
  crds: 'CRDS (%)',
  assietteCsg: 'Assiette CSG/CRDS (% du brut)',
  rgTmin: 'Réduction générale : Tmin',
  rgTdelta: 'Réduction générale : Tdelta',
  rgP: 'Réduction générale : exposant P',
  rgSmicCourant:
    'Réduction générale avec le SMIC en vigueur (1 = oui, comme les logiciels de paie du marché ; 0 = SMIC gelé au 1er janvier)',
  cfpBulletin:
    "Afficher formation professionnelle et taxe d'apprentissage sur le bulletin (1 = oui, 0 = non)",
  hsRedSal: 'Réduction salariale heures sup (%)',
  hsDeducPat: 'Déduction patronale heures sup (€/heure)',
};

/** Les taux d'une société : ses valeurs, complétées par les valeurs par défaut. */
export const tauxDe = (taux: Partial<Taux> | null | undefined): Taux => ({
  ...TAUX_DEF,
  ...(taux || {}),
});

/**
 * Calcule un bulletin de paie.
 *
 * L'ordre des opérations et des arrondis est celui de la v1 : chaque ligne est
 * arrondie au centime, puis les totaux sont arrondis.
 */
export function calcBulletin(
  sal: Salarie,
  v: VariablesPaie,
  taux?: Partial<Taux> | null,
): DetailBulletin {
  const T = tauxDe(taux);
  const H = num(sal.heures || T.heuresMois);
  const th = num(sal.tauxHoraire) || num(sal.salaireBase) / H;
  const prorata = Math.min(1, H / T.heuresMois);
  const base = r2(num(sal.salaireBase) || th * H);
  const hs25 = r2(num(v.hs25) * th * 1.25);
  const hs50 = r2(num(v.hs50) * th * 1.5);
  const prime = r2(num(v.prime));
  const abs = r2(num(v.absence));
  const brut = r2(base + hs25 + hs50 + prime - abs);
  const hsTot = r2(hs25 + hs50);
  const hsH = num(v.hs25) + num(v.hs50);
  const pmss = T.pmss;
  const T1 = Math.min(brut, pmss);
  const T2 = Math.max(0, Math.min(brut, 8 * pmss) - pmss);
  const L: LigneBulletin[] = [];
  const mut = num(sal.mutuelleSal);
  const mutP = num(sal.mutuellePat);
  const prevS = r2(num(sal.prevSal) + (brut * num(sal.prevSalPct)) / 100);
  const prevP = r2(num(sal.prevPat) + (brut * num(sal.prevPatPct)) / 100);
  const add = (
    g: string,
    lab: string,
    bse: number | null,
    ts: number | null,
    tp: number | null,
    ms?: number | null,
    mp?: number | null,
  ): void => {
    const s = ms != null ? ms : r2(((bse ?? 0) * (ts ?? 0)) / 100);
    const p = mp != null ? mp : r2(((bse ?? 0) * (tp ?? 0)) / 100);
    if (s || p) L.push({ g, lab, base: bse, ts, tp, s, p });
  };
  add('Santé', 'Sécurité sociale - Maladie, maternité, invalidité, décès', brut, 0, T.malPat);
  if (mut || mutP) add('Santé', 'Complémentaire santé (mutuelle)', null, null, null, mut, mutP);
  if (prevS || prevP) {
    L.push({
      g: 'Santé',
      lab: 'Complémentaire incapacité, invalidité, décès (prévoyance)',
      base: num(sal.prevSalPct) || num(sal.prevPatPct) ? brut : null,
      ts: num(sal.prevSalPct) || null,
      tp: num(sal.prevPatPct) || null,
      s: prevS,
      p: prevP,
    });
  }
  add(
    'Accidents du travail',
    'Accidents du travail - maladies professionnelles',
    brut,
    0,
    num(sal.at || T.at),
  );
  add('Retraite', 'Sécurité sociale plafonnée', T1, T.vplSal, T.vplPat);
  add('Retraite', 'Sécurité sociale déplafonnée', brut, T.vdpSal, T.vdpPat);
  add(
    'Retraite',
    'Complémentaire Tranche 1 (Agirc-Arrco et CEG)',
    T1,
    r2(T.t1Sal + T.ceg1Sal),
    r2(T.t1Pat + T.ceg1Pat),
    r2((T1 * T.t1Sal) / 100) + r2((T1 * T.ceg1Sal) / 100),
    r2((T1 * T.t1Pat) / 100) + r2((T1 * T.ceg1Pat) / 100),
  );
  if (T2 > 0) {
    add(
      'Retraite',
      'Complémentaire Tranche 2 (Agirc-Arrco et CEG)',
      T2,
      r2(T.t2Sal + T.ceg2Sal),
      r2(T.t2Pat + T.ceg2Pat),
      r2((T2 * T.t2Sal) / 100) + r2((T2 * T.ceg2Sal) / 100),
      r2((T2 * T.t2Pat) / 100) + r2((T2 * T.ceg2Pat) / 100),
    );
    add('Retraite', 'CET', T1 + T2, T.cetSal, T.cetPat);
  }
  add('Famille', 'Allocations familiales', brut, 0, T.afPat);
  {
    const bc = Math.min(brut, 4 * pmss);
    add(
      'Assurance chômage',
      'Assurance chômage (dont AGS)',
      bc,
      0,
      r2(T.chomPat + T.agsPat),
      null,
      r2((bc * T.chomPat) / 100) + r2((bc * T.agsPat) / 100),
    );
  }
  const eff = num(T.effectif) || 1;
  {
    const parts = [
      r2((brut * T.csaPat) / 100),
      r2(((eff < 50 ? T1 : brut) * (eff < 50 ? T.fnalPat : 0.5)) / 100),
      r2((brut * T.dialPat) / 100),
    ];
    if (num(T.cfpBulletin)) {
      parts.push(r2((brut * (eff < 11 ? T.formPat : 1)) / 100), r2((brut * T.apprPat) / 100));
    }
    if (eff >= 11 && prevP) parts.push(r2(prevP * 0.08));
    const tot = r2(parts.reduce((a, b) => a + b, 0));
    if (tot) {
      L.push({
        g: "Autres contributions dues par l'employeur",
        lab:
          "Autres contributions dues par l'employeur (CSA, FNAL, dialogue social" +
          (num(T.cfpBulletin) ? ', formation, apprentissage' : '') +
          (eff >= 11 && prevP ? ', forfait social' : '') +
          ')',
        base: null,
        ts: null,
        tp: null,
        s: 0,
        p: tot,
      });
    }
  }
  const bCsg = r2((brut * T.assietteCsg) / 100 + prevP + mutP);
  add('CSG/CRDS', "CSG déductible de l'impôt sur le revenu", bCsg, T.csgD, 0);
  add('CSG/CRDS', "CSG/CRDS non déductible de l'impôt sur le revenu", bCsg, T.csgND + T.crds, 0);
  // exonérations
  if (hsTot > 0) {
    L.push({
      g: 'Exonérations et allègements',
      lab: 'Réduction de cotisations salariales sur heures supplémentaires',
      base: hsTot,
      ts: T.hsRedSal,
      tp: null,
      s: -r2((hsTot * T.hsRedSal) / 100),
      p: 0,
    });
  }
  if (hsH > 0 && eff < 20) {
    L.push({
      g: 'Exonérations et allègements',
      lab: 'Déduction forfaitaire patronale heures supplémentaires',
      base: hsH,
      ts: null,
      tp: null,
      s: 0,
      p: -r2(hsH * T.hsDeducPat),
    });
  }
  const smicMois = (num(T.rgSmicCourant) ? T.smicH * T.heuresMois : T.smicJanAn / 12) * prorata;
  const ratio = brut > 0 ? (3 * smicMois) / brut : 0;
  if (brut > 0 && ratio > 1) {
    let c = T.rgTmin + T.rgTdelta * Math.pow(0.5 * (ratio - 1), T.rgP);
    c = Math.min(c, T.rgTmin + T.rgTdelta);
    c = Math.round(c * 10000) / 10000;
    const patURSSAF = L.filter(
      (l) =>
        l.g !== 'Exonérations et allègements' &&
        !/Complémentaire santé|Prévoyance|Formation|apprentissage|dialogue|Forfait social|CET|Tranche 2/.test(
          l.lab,
        ),
    ).reduce((s2, l) => s2 + l.p, 0);
    L.push({
      g: 'Exonérations et allègements',
      lab: 'Réduction générale dégressive (coefficient ' + String(c).replace('.', ',') + ')',
      base: brut,
      ts: null,
      tp: null,
      s: 0,
      p: -Math.min(r2(brut * c), r2(patURSSAF)),
    });
  }
  const cotSal = r2(L.reduce((s2, l) => s2 + l.s, 0));
  const cotPat = r2(L.reduce((s2, l) => s2 + l.p, 0));
  const netAvant = r2(brut - cotSal);
  const nonDed = r2((bCsg * (T.csgND + T.crds)) / 100);
  const hsExo = r2(hsTot - (hsTot > 0 ? (hsTot * T.hsRedSal) / 100 : 0));
  const netImp = r2(Math.max(0, netAvant + nonDed + mutP - hsExo));
  const pasT = num(sal.pas);
  const pas = r2((netImp * pasT) / 100);
  const netSocial = r2(brut + mutP - cotSal);
  return {
    brut,
    base,
    hs25,
    hs50,
    prime,
    abs,
    heures: H,
    tauxH: r2(th),
    lignes: L,
    cotSal,
    cotPat,
    netAvant,
    netImp,
    pasT,
    pas,
    net: r2(netAvant - pas),
    netSocial,
    cout: r2(brut + cotPat),
    pmss: T.pmss,
  };
}
