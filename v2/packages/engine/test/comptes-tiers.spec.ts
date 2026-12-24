/**
 * Comptes clients et fournisseurs. Tout est inventé.
 *
 * Le premier test est le plus important : sur tous les jeux d'essai comparés à
 * la v1, la somme des comptes est celle du bilan, au centime.
 */
import { describe, expect, it } from 'vitest';
import {
  annualData,
  bilanData,
  comptesTiers,
  dossierVide,
  enregistrerSoldes,
  etatTiers,
  eur,
  fec,
  lignesSoldes,
  mettreAuNom,
  nomsTiers,
  num,
  ouvYear,
  paiementsSansNom,
  payeesSansBanque,
  r2,
  refuserReglement,
  reglementsDAvant,
  type CompteTiers,
  type Dossier,
  type ResultatSaisie,
  type SensTiers,
} from '../src';
import { appliquer } from './appliquer';
import { jeuComplet } from './v1/jeux';

/**
 * Les mêmes jeux d'essai que ceux comparés à la v1. Leur bilan de départ a des
 * demi-centimes, faits pour éprouver l'arrondi : un vrai bilan est au centime.
 */
const JEUX = [1, 2, 3, 4, 5, 6].map((graine) => {
  const d = jeuComplet(graine);
  return {
    ...d,
    ouv: { ...d.ouv, clients: r2(num(d.ouv.clients)), fournisseurs: r2(num(d.ouv.fournisseurs)) },
  };
});
const SENS: readonly SensTiers[] = ['clients', 'fournisseurs'];

/** Une société au 1er janvier 2026 : Dupont devait 1 200 €, et 300 € étaient dus à Bois du Nord. */
function societe(plus: Partial<Dossier> = {}): Dossier {
  return {
    ...dossierVide(),
    ouv: {
      annee: 2026,
      capital: 5000,
      ran: 900,
      banque: 5000,
      clients: 1200,
      fournisseurs: 300,
      tiers: [
        { compte: '411', code: 'C001', nom: 'DUPONT SARL', montant: 1200 },
        { compte: '401', code: 'F001', nom: 'Bois du Nord', montant: 300 },
      ],
    },
    ...plus,
  };
}

const facture = (id: string, client: string, date: string, ht: number) => ({
  id,
  numero: 'F-' + id,
  client,
  date,
  taux: 20,
  lignes: [{ desc: 'Pose', qte: 1, pu: ht }],
});

const de = (L: readonly CompteTiers[], nom: string): CompteTiers => {
  const c = L.find((x) => x.nom === nom);
  if (!c) throw new Error('compte absent : ' + nom);
  return c;
};

const suite = (d: Dossier, r: ResultatSaisie): Dossier => {
  if (!r.ok) throw new Error(r.message);
  return appliquer(d, r.modifications);
};

describe('comptes clients et fournisseurs', () => {
  it('la somme des comptes est celle du bilan, pour tous les jeux d’essai et toutes les années', () => {
    let vus = 0;
    for (const d of JEUX) {
      const y0 = ouvYear(d, 2026);
      for (let y = y0; y <= y0 + 3; y++) {
        const B = bilanData(d, y);
        const N = annualData(d, y);
        const C = comptesTiers(d, 'clients', y);
        const F = comptesTiers(d, 'fournisseurs', y);
        vus += C.comptes.length + F.comptes.length;
        expect(C.commeLeBilan && F.commeLeBilan).toBe(true);
        expect(C.total.reste).toBe(r2((B?.A['068'] ?? 0) - (B?.P['164'] ?? 0)));
        expect(F.total.reste).toBe(
          r2((N?.P.fournisseurs ?? 0) - (N?.A.fournDeb ?? 0) - (N?.A.avances ?? 0)),
        );
        for (const T of [C, F]) {
          expect(r2(T.total.depart + T.total.facture - T.total.paye)).toBe(T.total.reste);
          expect(r2(T.du - T.avances)).toBe(T.total.reste);
        }
        // le reste d'une année est le départ de la suivante
        for (const sens of SENS) {
          expect(comptesTiers(d, sens, y + 1).total.depart).toBe(
            comptesTiers(d, sens, y).total.reste,
          );
        }
      }
    }
    expect(vus).toBeGreaterThan(100);
  });

  it('avec le détail de départ, le bilan reste équilibré et ne compense pas un client avec un autre', () => {
    for (const d of JEUX) {
      const y0 = ouvYear(d, 2026);
      const avec: Dossier = {
        ...d,
        ouv: {
          ...d.ouv,
          annee: y0,
          tiers: [{ compte: '411', nom: 'Atelier Lumen', montant: d.ouv.clients }],
        },
      };
      if (!avec.ouv.clients) continue;
      const memeAnnee = { ...d, ouv: { ...d.ouv, annee: y0 } };
      for (let y = y0; y <= y0 + 2; y++) {
        const v1 = bilanData(memeAnnee, y);
        const v2 = bilanData(avec, y);
        const C = comptesTiers(avec, 'clients', y);
        expect(v2?.A['068']).toBe(C.du);
        expect(v2?.P['164']).toBe(C.avances);
        // ni le résultat, ni les capitaux propres ne bougent
        expect(v2?.P['142']).toBe(v1?.P['142']);
        expect(r2((v2?.ecart ?? 0) - (v1?.ecart ?? 0))).toBeCloseTo(0, 2);
        const N = annualData(avec, y);
        expect([N?.A.clients, N?.P.avancesRecues]).toEqual([C.du, C.avances]);
      }
    }
  });

  it('départ, factures, paiements et reste dû de chacun', () => {
    const d = societe({
      factures: [
        facture('1', 'Dupont SARL', '2026-03-01', 1000),
        facture('2', 'Martin', '2026-04-01', 500),
      ],
      banque: [
        {
          id: 'b1',
          date: '2026-03-20',
          libelle: 'VIR DUPONT',
          montant: 1200,
          lien: { type: 'inv', id: '1' },
        },
        {
          id: 'b2',
          date: '2026-04-20',
          libelle: 'VIR MARTIN',
          montant: 700,
          lien: { type: 'inv', id: '2' },
        },
      ],
    });
    const C = comptesTiers(d, 'clients', 2026);
    const dupont = de(C.comptes, 'DUPONT SARL');
    // « DUPONT SARL » du FEC et « Dupont SARL » de la facture : le même compte
    expect(dupont).toMatchObject({ depart: 1200, facture: 1200, paye: 1200, reste: 1200 });
    expect(dupont.mouvements.map((m) => [m.collection, m.id, m.solde])).toEqual([
      ['factures', '1', 2400],
      ['banque', 'b1', 1200],
    ]);
    expect(de(C.comptes, 'Martin')).toMatchObject({
      depart: 0,
      facture: 600,
      paye: 700,
      reste: -100,
    });
    expect([C.du, C.avances, C.total.reste]).toEqual([1200, 100, 1100]);
    // l'année d'après repart de ce qui restait
    expect(de(comptesTiers(d, 'clients', 2027).comptes, 'DUPONT SARL')).toMatchObject({
      depart: 1200,
      facture: 0,
      reste: 1200,
      mouvements: [],
    });
    expect(comptesTiers(d, 'clients', 2025).comptes).toEqual([]);
  });

  it('un import : la marchandise au fournisseur, les droits à la douane, chacun avec son paiement', () => {
    const achat = {
      id: 'a1',
      type: 'import',
      date: '2026-02-01',
      fournisseur: 'Shenzhen Lux',
      ht: 1000,
      droits: 50,
    };
    const lien = { type: 'buy', id: 'a1' };
    const b = (id: string, montant: number) => ({
      id,
      date: '2026-02-10',
      libelle: 'VIR',
      montant,
      lien,
    });
    const comptes = (banque: Dossier['banque']) =>
      comptesTiers(societe({ achats: [achat], banque }), 'fournisseurs', 2026).comptes;
    const deux = comptes([b('b1', -1000), b('b2', -50)]);
    expect(de(deux, 'Shenzhen Lux').reste).toBe(0);
    expect(de(deux, 'Douane').reste).toBe(0);
    const ensemble = comptes([b('b1', -1050)]);
    expect(de(ensemble, 'Shenzhen Lux').reste).toBe(0);
    expect(de(ensemble, 'Douane').reste).toBe(0);
  });

  it('ce qui n’a pas de nom est rangé à part, mais compté', () => {
    const d = societe({
      ouv: { annee: 2026, clients: 1200, tiers: [{ compte: '411', nom: 'DUPONT', montant: 1000 }] },
      banque: [
        {
          id: 'b1',
          date: '2026-02-01',
          libelle: 'VIREMENT',
          montant: 80,
          lien: { type: 'other', id: '411' },
        },
      ],
      odinv: [{ id: 'o1', annee: 2026, type: 'fae', montant: 100, tva: 20, libelle: 'Chantier' }],
    });
    const { comptes, departSansDetail } = comptesTiers(d, 'clients', 2026);
    expect(comptes.map((c) => [c.nom, c.genre, c.reste])).toEqual([
      ['DUPONT', 'tiers', 1000],
      ['Soldes de départ sans détail', 'depart', 200],
      ['Factures à établir (écritures de fin d’année)', 'autre', 120],
      ['Paiements sans nom', 'sans-nom', -80],
    ]);
    expect(departSansDetail).toBe(200);
  });

  it('une perte sur un client va dans son compte', () => {
    const d = societe({
      odinv: [
        {
          id: 'o1',
          annee: 2026,
          type: 'irrecouvrable',
          montant: 1000,
          tva: 200,
          libelle: 'Dupont SARL en liquidation',
        },
      ],
    });
    expect(de(comptesTiers(d, 'clients', 2026).comptes, 'DUPONT SARL').reste).toBe(0);
  });

  it('une facture marquée payée sans encaissement est signalée', () => {
    const f = { ...facture('1', 'Martin', '2026-04-01', 500), payee: true };
    expect([...payeesSansBanque(societe({ factures: [f] }))]).toEqual(['1']);
    const banque = [{ id: 'b', montant: 600, lien: { type: 'inv', id: 'x', ids: ['x', '1'] } }];
    expect([...payeesSansBanque(societe({ factures: [f], banque }))]).toEqual([]);
  });
});

describe('paiements à mettre au bon nom', () => {
  const vir = (id: string, libelle: string, montant: number, cat?: string) => ({
    id,
    date: '2026-01-20',
    libelle,
    montant,
    lien: cat ? { type: 'other', id: cat } : null,
  });

  it('le règlement d’une facture d’avant est reconnu, même classé en vente', () => {
    const d = societe({
      banque: [
        vir('b1', 'VIR DUPONT SARL', 1200, 'ventes'),
        vir('b2', 'PRLV BOIS DU NORD', -300, 'marchandises'),
        vir('b3', 'VIR INCONNU', 45),
        vir('b4', 'APPORT DUPONT', 1200, 'perso'),
      ],
    });
    const avant = bilanData(d, 2026);
    expect(reglementsDAvant(d, 'clients', 2026)).toMatchObject([
      { b: { id: 'b1' }, montant: 1200, nom: 'DUPONT SARL', raison: 'même montant, même nom' },
    ]);
    expect(reglementsDAvant(d, 'fournisseurs', 2026)).toMatchObject([
      { b: { id: 'b2' }, montant: 300, nom: 'Bois du Nord' },
    ]);
    expect(etatTiers(d, 2026)).toMatchObject({
      sens: 'clients',
      manque: '1 paiement de clients à mettre au bon nom.',
    });

    let s = suite(d, mettreAuNom(d, 'clients', 'b1', 'dupont sarl'));
    s = suite(s, mettreAuNom(s, 'fournisseurs', 'b2', 'Bois du Nord'));
    expect(s.banque[0]).toMatchObject({ lien: { type: 'other', id: '411' }, tiers: 'DUPONT SARL' });
    expect(de(comptesTiers(s, 'clients', 2026).comptes, 'DUPONT SARL').reste).toBe(0);
    expect(de(comptesTiers(s, 'fournisseurs', 2026).comptes, 'Bois du Nord').reste).toBe(0);
    expect(reglementsDAvant(s, 'clients', 2026)).toEqual([]);
    expect(etatTiers(s, 2026).manque).toBe('');

    // le bilan ne garde plus la créance ni la dette, et la vente en trop disparaît
    const apres = bilanData(s, 2026);
    expect(avant?.A['068']).toBe(1200);
    expect(apres?.A['068']).toBe(0);
    expect(apres?.P['164']).toBe(0);
    expect(apres?.P['166']).toBe(0);
    expect(avant?.cur.ca).toBe(1000);
    expect((apres?.cur.ca ?? 1) + 0).toBe(0);
    // le nom est aussi dans le FEC
    expect(fec(s, 2026)).toMatch(/\t411\t[^\n]*\tCDUPONTSARL\tDUPONT SARL\t/);
  });

  it('refusé, il n’est plus proposé et garde son classement', () => {
    const d = societe({ banque: [vir('b1', 'VIR DUPONT SARL', 1200, 'ventes')] });
    const s = suite(d, refuserReglement('b1'));
    expect(s.banque[0]?.lien).toEqual({ type: 'other', id: 'ventes' });
    expect(reglementsDAvant(s, 'clients', 2026)).toEqual([]);
    expect(bilanData(s, 2026)).toEqual(bilanData(d, 2026));
  });

  it('un règlement en plusieurs fois, et rien si le client a aussi des factures ici', () => {
    const banque = [vir('b1', 'VIR DUPONT', 700), vir('b2', 'VIR DUPONT', 500)];
    expect(reglementsDAvant(societe({ banque }), 'clients', 2026).map((p) => p.b.id)).toEqual([
      'b1',
      'b2',
    ]);
    const factures = [facture('1', 'Dupont SARL', '2026-01-10', 2000)];
    expect(reglementsDAvant(societe({ banque, factures }), 'clients', 2026)).toEqual([]);
  });

  it('une facture d’ici au même montant passe d’abord', () => {
    const d = societe({
      banque: [vir('b1', 'VIR DUPONT SARL', 1200)],
      factures: [facture('1', 'Dupont SARL', '2026-01-10', 1000)],
    });
    expect(reglementsDAvant(d, 'clients', 2026)).toEqual([]);
  });

  it('un paiement classé en 411 sans nom demande le nom, proposé d’après le libellé', () => {
    const d = societe({
      banque: [vir('b1', 'VIR DUPONT SARL', 80, '411'), vir('b2', 'VIR X', 20, '411')],
    });
    expect(paiementsSansNom(d, 'clients', 2026).map((p) => [p.b.id, p.nom])).toEqual([
      ['b1', 'DUPONT SARL'],
      ['b2', ''],
    ]);
    expect(mettreAuNom(d, 'clients', 'b2', '  ')).toMatchObject({ ok: false });
    expect(mettreAuNom(d, 'clients', 'zz', 'Martin')).toMatchObject({ ok: false });
    const s = suite(d, mettreAuNom(d, 'clients', 'b2', 'Martin'));
    expect(paiementsSansNom(s, 'clients', 2026)).toHaveLength(1);
    expect(de(comptesTiers(s, 'clients', 2026).comptes, 'Martin').reste).toBe(-20);
  });

  it('les noms connus viennent du départ, du carnet et des factures, sans doublon', () => {
    const d = societe({
      clients: [
        { id: 'c1', nom: 'Dupont sarl' },
        { id: 'c2', nom: 'Élan' },
      ],
      factures: [facture('1', 'elan', '2026-01-10', 10)],
    });
    expect(nomsTiers(d, 'clients')).toEqual(['DUPONT SARL', 'Élan']);
  });
});

describe('qui devait quoi au départ', () => {
  const d = societe({ ouv: { annee: 2026, clients: 1200, fournisseurs: 300 } });

  it('se tape à la main, sans dépasser le bilan de départ', () => {
    expect(lignesSoldes(d, 'clients')).toEqual([{ nom: '', montant: '' }]);
    const s = suite(
      d,
      enregistrerSoldes(d, 'clients', [
        { nom: 'Dupont', montant: '700' },
        { nom: 'dupont', montant: '100,50' },
        { nom: 'Martin', montant: '399,50' },
        { nom: '', montant: '' },
      ]),
    );
    expect(s.ouv.tiers).toEqual([
      { compte: '411', nom: 'Dupont', montant: 800.5 },
      { compte: '411', nom: 'Martin', montant: 399.5 },
    ]);
    // le reste du bilan de départ n'a pas bougé
    expect(s.ouv).toMatchObject({ annee: 2026, clients: 1200, fournisseurs: 300 });
    expect(comptesTiers(s, 'clients', 2026).departSansDetail).toBe(0);
    expect(etatTiers(s, 2026)).toMatchObject({
      sens: 'fournisseurs',
      manque: `Au départ, ${eur(300)} de fournisseurs sans dire qui : donne le détail.`,
    });
  });

  it('refuse un total trop grand, un nom ou un montant manquant', () => {
    const essai = (nom: string, montant: string, x: Dossier = d) => {
      const r = enregistrerSoldes(x, 'clients', [{ nom, montant }]);
      return r.ok ? '' : r.message;
    };
    expect(essai('Dupont', '1300')).toContain(eur(1300));
    expect(essai('', '100')).toContain('nom');
    expect(essai('Dupont', '')).toContain('Dupont');
    expect(essai('Dupont', '100', societe({ ouv: { annee: 2026 } }))).toContain('bilan de départ');
    expect(essai('', '')).toBe('');
  });
});
