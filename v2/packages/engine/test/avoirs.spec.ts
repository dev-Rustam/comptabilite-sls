import { describe, expect, it } from 'vitest';
import {
  type Achat,
  type Dossier,
  type LigneBanque,
  type Piece,
  type ResultatSaisie,
  annulerFacture,
  apresDepot,
  avoirDeFacture,
  cibleVentilation,
  controlesDetailles,
  conseilAvoir,
  delierAvoir,
  direNature,
  dossierVide,
  duAchat,
  ecranPieces,
  enregistrerAchat,
  enregistrerPiece,
  entries,
  estAvoir,
  etatAvoir,
  etatReglementAchat,
  facturesAnnulables,
  matchBankTous,
  proposerRemboursements,
  regexRead,
  reglementAchat,
  relierPaiementsAchat,
  relierPlusieursPaiements,
  relierRemboursement,
  resultat,
  tvaAttente,
  tvaLue,
  tvaMonth,
} from '../src';
import { appliquer } from './appliquer';

// fournisseurs, numéros et montants inventés
const JOUR = '2026-06-30';
const dossier = (plus: Partial<Dossier>): Dossier => ({ ...dossierVide(), ...plus });
const piece = (id: string, plus: Partial<Piece> = {}): Piece => ({
  id,
  status: 'lue',
  sens: 'achat',
  name: id + '.pdf',
  fileId: 'f-' + id,
  fournisseur: 'Outillage Durand',
  numero: '',
  date: '2026-03-10',
  ht: 100,
  tva: 20,
  ttc: 120,
  ...plus,
});
const facture = piece('facture', { numero: 'F-2026-031' });
const avoir = piece('avoir', {
  sens: 'avoir',
  numero: 'AV-2026-004',
  date: '2026-03-20',
  texte: 'outillage durand avoir n° av-2026-004 sur votre facture f-2026-031',
});
const ligne = (id: string, date: string, montant: number, libelle: string): LigneBanque => ({
  id,
  date,
  montant,
  libelle,
});
const achat = (id: string, plus: Partial<Achat> = {}): Achat => ({
  id,
  type: 'france',
  date: '2026-03-10',
  fournisseur: 'Outillage Durand',
  libelle: 'Facture F-2026-031',
  ht: 100,
  tva: 20,
  justif: { id: 'f1', name: 'facture.pdf' },
  produits: [],
  ...plus,
});
const faire = (d: Dossier, r: ResultatSaisie): Dossier => {
  if (!r.ok) throw new Error(r.message);
  return appliquer(d, r.modifications);
};
const controle = (d: Dossier, cle: string) =>
  controlesDetailles(d, 2026, JOUR).C.find((c) => c.cle === cle);
const ecritures = (d: Dossier) =>
  entries(d, () => true).map((e) => [e.j, e.c, e.de, e.cr, e.aux] as const);
const equilibre = (d: Dossier): number =>
  Math.round(entries(d, () => true).reduce((s, e) => s + e.de - e.cr, 0) * 100);

describe('facture ou avoir', () => {
  const lire = (texte: string, plus: Partial<Piece> = {}): boolean =>
    estAvoir(piece('x', { texte, ...plus }));

  it.each([
    'OUTILLAGE DURAND SARL 12 rue des Lilas Facture d’avoir n° 12',
    'Outillage Durand FACTURE D AVOIR 12 mars 2026',
    'AVOIR Numéro AV12 Date 12/03/2026',
    'Outillage Durand AVOIR N° 2026-04',
    'Outillage Durand Avoir : AV2026-04',
    'Outillage Durand AVOIR Date : 12/03/2026 Client : Exemple',
    'Tools Ltd CREDIT NOTE CN-88',
    'Note d’avoir commercial',
    'Outillage Durand Document 88 annulation de la facture F-2026-031',
    'Ce document annule votre facture F-2026-031',
  ])('« %s » est un avoir', (texte) => {
    expect(lire(texte)).toBe(true);
  });

  it.each([
    'Outillage Durand Facture n° F-2026-031 Date 10/03/2026',
    'Facture 31. Merci d’avoir commandé chez nous. Pour avoir 2 ans de garantie, gardez-la.',
    'Facture 31 Vous pouvez avoir 10 % de remise',
    'Cette facture annule et remplace la facture F-2026-030',
    'Facture 31 ' + 'ligne d’article '.repeat(80) + ' en cas de retour, un avoir n° sera émis',
    '',
  ])('« %s » est une facture', (texte) => {
    expect(lire(texte)).toBe(false);
  });

  it('se lit aussi au numéro, au montant négatif et sur la facture électronique', () => {
    expect(lire('', { numero: 'AV-2026-12' })).toBe(true);
    expect(lire('', { numero: 'AVRIL-12' })).toBe(false);
    expect(lire('', { ttc: -120 })).toBe(true);
    expect(lire('', { sens: 'avoir' })).toBe(true);
    expect(lire('Avoir n° 12', { sens: 'vente' })).toBe(false);
  });

  it('lit le numéro de l’avoir, pas celui de la facture qu’il annule', () => {
    const numero = (t: string): string => regexRead(t).numero;
    expect(numero('VANNES MARTIN\nAVOIR n° AV-77\nAnnule la facture n° VM-310')).toBe('AV-77');
    expect(numero("VANNES MARTIN\nFacture d'avoir n° AV-78\nFacture VM-310")).toBe('AV-78');
    // une facture qui déduit un avoir garde son numéro
    expect(numero('VANNES MARTIN\nFacture n° VM-311\nAvoir n° AV-77 déduit')).toBe('VM-311');
    // même avec le numéro de la facture, l'avoir n'est pas un doublon
    const d = dossier({ pieces: [facture, { ...avoir, numero: facture.numero }] });
    expect(controle(d, 'pieces-doubles')).toBeUndefined();
  });

  it('retrouve la TVA quand seuls le HT et le TTC sont lus', () => {
    const lue = (ht: number | null, tva: number, ttc: number) => tvaLue({ ht, tva, ttc });
    expect(lue(50, 0, 55)).toBe(5);
    expect(lue(50, 4, 55)).toBe(4);
    expect(lue(null, 0, 55)).toBe(0);
    expect(lue(55, 0, 55)).toBe(0);
  });

  it('ta réponse passe avant ce qui est lu', () => {
    const p = piece('p', { texte: 'avoir n° 12' });
    const d = faire(dossier({ pieces: [p] }), direNature(p, false));
    expect(estAvoir(d.pieces[0] as Piece)).toBe(false);
    const retour = faire(d, direNature(d.pieces[0] as Piece, true));
    expect(estAvoir(retour.pieces[0] as Piece)).toBe(true);
    // la fenêtre « Corriger » fait pareil
    const saisie = {
      fournisseur: 'Outillage Durand',
      numero: '12',
      date: '2026-03-10',
      categorie: '',
      ht: 100,
      tva: 20,
      ttc: '120',
    };
    const corrige = (sens: string): Piece =>
      faire(
        dossier({ pieces: [p] }),
        enregistrerPiece(dossier({ pieces: [p] }), p, { ...saisie, sens }),
      ).pieces[0] as Piece;
    expect(estAvoir(corrige('achat'))).toBe(false);
    expect(estAvoir(corrige('avoir'))).toBe(true);
  });
});

describe('un avoir n’est jamais relié à une dépense', () => {
  const b = ligne('b1', '2026-03-22', -120, 'CB OUTILLAGE DURAND');
  it('même du même montant, au même nom', () => {
    const d = dossier({ pieces: [avoir], banque: [b] });
    expect(matchBankTous(d, avoir)).toBeNull();
    expect(matchBankTous(dossier({ pieces: [facture], banque: [b] }), facture)).toHaveLength(1);
    const lu = apresDepot(d, avoir, { ...avoir, iaPaiement: 'b1' });
    expect(lu.rattachee).toBe(false);
  });
  it('ne crée pas de charge depuis la page du document', () => {
    const d = dossier({ pieces: [avoir] });
    expect(cibleVentilation(d, avoir, JOUR)).toBeNull();
    expect(ecranPieces(d, 2026, JOUR).pieces[0]).toMatchObject({
      creerAchat: false,
      etiquette: { texte: 'Avoir à relier' },
    });
  });
});

describe('le remboursement en banque', () => {
  const bon = ligne('bon', '2026-04-02', 120, 'VIR RECU OUTILLAGE DURAND');
  const autre = ligne('autre', '2026-03-25', 120, 'VIR CLIENT EXEMPLE');
  const loin = ligne('loin', '2026-03-25', 500, 'VIR OUTILLAGE DURAND');
  const depense = ligne('dep', '2026-03-22', -120, 'CB OUTILLAGE DURAND');
  const d = dossier({ pieces: [avoir], banque: [autre, bon, loin, depense] });

  it('conseille le virement au nom du fournisseur, du même montant', () => {
    const L = proposerRemboursements(d, avoir);
    expect(L.map((x) => [x.b.id, x.conseille])).toEqual([
      ['bon', true],
      ['autre', false],
    ]);
    expect(L[0]?.raisons).toEqual(['même montant', 'nom du fournisseur', '13 jours après']);
    expect(conseilAvoir(d, avoir).remboursement?.b.id).toBe('bon');
  });

  it('ne conseille pas l’argent d’un client qui a juste le même montant', () => {
    const conseil = (plus: Partial<Dossier>) =>
      conseilAvoir(dossier({ pieces: [avoir], ...plus }), avoir);
    // seul et pas encore classé, il est conseillé ; classé en vente, non
    expect(conseil({ banque: [autre] }).remboursement?.b.id).toBe('autre');
    const vente = { ...autre, lien: { type: 'other' as const, id: 'ventes' } };
    expect(conseil({ banque: [vente] })).toEqual({ remboursement: null, facture: null });
    // la facture que l'avoir cite passe avant lui, mais pas avant le virement du fournisseur
    const deux = [facture, avoir];
    expect(conseil({ pieces: deux, banque: [autre] })).toMatchObject({
      remboursement: null,
      facture: { id: 'facture' },
    });
    expect(conseil({ pieces: deux, banque: [autre, bon] })).toMatchObject({
      remboursement: { b: { id: 'bon' } },
      facture: null,
    });
  });

  it('ne propose pas l’argent d’un client déjà relié à sa facture', () => {
    const pris = { ...bon, lien: { type: 'inv' as const, id: 'v1' } };
    const L = proposerRemboursements(dossier({ pieces: [avoir], banque: [pris] }), avoir);
    expect(L).toEqual([]);
    expect(relierRemboursement({ ...d, banque: [pris] }, avoir, 'bon')).toMatchObject({
      ok: false,
    });
  });

  it('baisse la charge et la TVA déduite, et solde le fournisseur', () => {
    const f = faire(d, relierRemboursement(d, avoir, 'bon'));
    expect(ecritures({ ...f, banque: f.banque.filter((b) => b.id === 'bon') })).toEqual([
      ['HA', '607', 0, 100, ''],
      ['HA', '44566', 0, 20, ''],
      ['HA', '401', 120, 0, 'Outillage Durand'],
      ['BQ', '512', 120, 0, ''],
      ['BQ', '401', 0, 120, 'Outillage Durand'],
    ]);
    expect(equilibre(f)).toBe(0);
    expect(tvaMonth(f, 2026, 3).ded).toBe(-20);
    // le virement ne change rien à la TVA : ni déduite, ni collectée
    expect(tvaMonth(f, 2026, 4)).toMatchObject({ ded: 0, coll: 0 });
    expect(resultat(f, 2026).achats).toBe(-100);
    expect(etatAvoir(f, f.pieces[0] as Piece).texte).toBe('Remboursé le 02/04/2026');
    expect(ecranPieces(f, 2026, JOUR).pieces[0]).toMatchObject({
      avoir: true,
      etiquette: { niveau: 'ok', texte: 'Remboursé le 02/04/2026' },
    });
    expect(etatReglementAchat(f, f.achats[0] as Achat)?.texte).toBe('Remboursé le 02/04/2026');
    expect(reglementAchat(f, f.achats[0] as Achat)).toMatchObject({
      du: 120,
      total: 120,
      ecart: 0,
    });
    expect(controle(f, 'sans-paiement')).toBeUndefined();
    expect(controle(f, 'achats-impayes')).toBeUndefined();
  });

  it('retire la charge du compte où la facture l’avait mise', () => {
    const paiement = {
      ...ligne('b0', '2026-03-11', -120, 'CB OUTILLAGE DURAND'),
      lien: { type: 'other' as const, id: '6063' },
      tva: 20,
    };
    const payee = { ...facture, bankId: 'b0' };
    const e = dossier({ pieces: [payee, avoir], banque: [paiement] });
    const f = faire(e, annulerFacture(e, avoir, { genre: 'piece', id: 'facture' }));
    expect(ecritures(f).filter(([, c]) => c.startsWith('6'))).toEqual([
      ['BQ', '6063', 100, 0, ''],
      ['HA', '6063', 0, 100, ''],
    ]);
  });

  it('un remboursement en partie le dit, sans qu’une dépense vienne le compléter', () => {
    const e = {
      ...d,
      banque: [
        ligne('p1', '2026-04-02', 100, 'VIR OUTILLAGE DURAND'),
        ligne('p2', '2026-04-03', -20, 'CB OUTILLAGE DURAND'),
      ],
    };
    const r = relierRemboursement(e, avoir, 'p1');
    expect(r.message).toMatch(/20,00.*manquent encore/);
    const f = faire(e, r);
    const etat = etatAvoir(f, f.pieces[0] as Piece);
    expect(etat.niveau).toBe('alerte');
    expect(etat.texte).toMatch(/Remboursé en partie · il manque 20,00/);
    expect(relierPlusieursPaiements(f).reliees).toBe(0);
  });

  it('défait tout avec « Retirer le lien »', () => {
    const f = faire(d, relierRemboursement(d, avoir, 'bon'));
    const g = faire(f, delierAvoir(f, f.pieces[0] as Piece));
    expect(g.achats).toEqual([]);
    expect(g.banque.find((b) => b.id === 'bon')).toMatchObject({ lien: null, justif: null });
    expect(etatAvoir(g, g.pieces[0] as Piece).texte).toBe('Avoir à relier');
  });

  it('corrige un avoir qu’on avait pris pour un achat payé', () => {
    const e = dossier({
      pieces: [{ ...avoir, sens: 'achat', achatId: 'a1' }],
      achats: [achat('a1')],
      banque: [bon],
    });
    const f = faire(e, relierRemboursement(e, e.pieces[0] as Piece, 'bon'));
    expect(f.achats).toHaveLength(1);
    expect(f.achats[0]).toMatchObject({ id: 'a1', ht: -100, tva: -20, avoir: true });
  });
});

describe('la facture annulée', () => {
  const d = dossier({ pieces: [facture, avoir] });

  it('retrouve la facture citée, du même montant, sans virement', () => {
    expect(facturesAnnulables(d, avoir)).toEqual([
      expect.objectContaining({
        id: 'facture',
        genre: 'piece',
        payee: false,
        conseille: true,
        raisons: ['citée sur l’avoir', 'même montant', 'même fournisseur'],
      }),
    ]);
    // ni une facture d'un autre fournisseur, ni une facture plus récente ou plus petite
    const autres = [
      piece('p1', { fournisseur: 'Vannes Martin' }),
      piece('p2', { date: '2026-05-01' }),
      piece('p3', { ttc: 60 }),
    ];
    expect(facturesAnnulables(dossier({ pieces: [...autres, avoir] }), avoir)).toEqual([]);
  });

  it('ne prend pas un montant pour un numéro de facture', () => {
    const cite = (numero: string, texte: string): boolean => {
      const x = piece('x', { fournisseur: 'Autre Nom', numero });
      const p = { ...avoir, texte };
      return facturesAnnulables(dossier({ pieces: [x, p] }), p).length > 0;
    };
    expect(cite('120', 'avoir total 120,00')).toBe(false);
    expect(cite('1200', 'avoir total 1 200,00 ou 1200,00')).toBe(false);
    expect(cite('1200', 'avoir sur facture n° 1200 du 10/03')).toBe(true);
    expect(cite('F-31', 'avoir sur F 31')).toBe(true);
    expect(cite('F-31', 'avoir sur f-310')).toBe(false);
  });

  it('les deux documents s’annulent : ni charge, ni TVA, ni alerte', () => {
    expect(controle(d, 'sans-paiement')?.txt).toBe(
      '2 factures reçues sans paiement trouvé dans la banque, dont 1 avoir',
    );
    // la TVA de l'avoir n'est pas à déduire
    expect(tvaAttente(d, 2026, 1)).toMatchObject({ nl: 20, a: 1 });
    const f = faire(d, annulerFacture(d, avoir, { genre: 'piece', id: 'facture' }));
    expect(f.achats).toEqual([]);
    expect(ecritures(f)).toEqual([]);
    expect(controle(f, 'sans-paiement')).toBeUndefined();
    expect(tvaAttente(f, 2026, 1)).toMatchObject({ nl: 0, a: 0 });
    expect(avoirDeFacture(f, f.pieces[0] as Piece)?.id).toBe('avoir');
    expect(etatAvoir(f, f.pieces[1] as Piece).texte).toBe('Annule la facture F-2026-031');
    expect(
      ecranPieces(f, 2026, JOUR).pieces.map((x) => [x.etiquette?.texte, x.creerAchat]),
    ).toEqual(
      expect.arrayContaining([
        ['Annulée par un avoir', false],
        ['Annule la facture F-2026-031', false],
      ]),
    );
    // une fois annulée, elle n'est plus proposée à un autre avoir
    const second = { ...avoir, id: 'second' };
    expect(facturesAnnulables({ ...f, pieces: [...f.pieces, second] }, second)).toEqual([]);
    // la facture supprimée, l'avoir est de nouveau à relier
    const g = { ...f, pieces: f.pieces.filter((p) => p.id !== 'facture') };
    expect(controle(g, 'sans-paiement')?.ids).toEqual(['avoir']);
  });

  it('une facture déjà dans les achats est soldée par son avoir', () => {
    const e = dossier({
      pieces: [{ ...facture, achatId: 'a1' }, avoir],
      achats: [achat('a1')],
    });
    expect(controle(e, 'achats-impayes')?.ids).toEqual(['a1']);
    const f = faire(e, annulerFacture(e, avoir, { genre: 'achat', id: 'a1' }));
    expect(f.achats[1]).toMatchObject({ avoir: true, avoirDe: 'a1', ht: -100, tva: -20 });
    expect(duAchat(f, f.achats[0] as Achat)).toBe(0);
    expect(f.achats.map((a) => etatReglementAchat(f, a)?.texte)).toEqual([
      'Annulée par un avoir',
      'Déduit de la facture',
    ]);
    expect(controle(f, 'achats-impayes')).toBeUndefined();
    expect(controle(f, 'sans-paiement')).toBeUndefined();
    expect(tvaMonth(f, 2026, 3).ded).toBe(0);
    expect(resultat(f, 2026).achats).toBe(0);
    expect(equilibre(f)).toBe(0);
    // l'achat supprimé, l'avoir attend un remboursement
    const g = { ...f, achats: f.achats.filter((a) => a.id !== 'a1') };
    expect(etatReglementAchat(g, g.achats[0] as Achat)?.texte).toBe('Remboursement attendu');
  });

  it('un avoir plus petit baisse ce qui reste à payer', () => {
    const petit = { ...avoir, ht: 25, tva: 5, ttc: 30 };
    const e = dossier({
      pieces: [facture, petit],
      banque: [ligne('b1', '2026-04-01', -90, 'CB OUTILLAGE DURAND')],
    });
    const r = annulerFacture(e, petit, { genre: 'piece', id: 'facture' });
    expect(r.message).toContain('il reste 90,00');
    const f = faire(e, r);
    const [a, av] = f.achats as [Achat, Achat];
    expect(duAchat(f, a)).toBe(90);
    expect(controle(f, 'sans-paiement')?.ids).toEqual(['facture']);
    const g = faire(f, relierPaiementsAchat(f, a, ['b1']));
    expect(reglementAchat(g, a)).toMatchObject({ du: 90, total: 90, ecart: 0 });
    expect(etatReglementAchat(g, av)?.texte).toBe('Déduit de la facture');
    expect(controle(g, 'achats-impayes')).toBeUndefined();
  });

  it('une facture payée en partie garde le reste, avoir déduit', () => {
    const e = dossier({
      pieces: [
        { ...facture, achatId: 'a1' },
        { ...avoir, ht: 25, tva: 5, ttc: 30 },
      ],
      achats: [achat('a1')],
      banque: [
        {
          ...ligne('b1', '2026-03-12', -60, 'CB OUTILLAGE DURAND'),
          lien: { type: 'buy', id: 'a1' },
        },
      ],
    });
    const p = e.pieces[1] as Piece;
    expect(facturesAnnulables(e, p)[0]).toMatchObject({ reste: 60, payee: false });
    const r = annulerFacture(e, p, { genre: 'achat', id: 'a1' });
    expect(r.message).toContain('il reste 30,00');
    const f = faire(e, r);
    expect(etatReglementAchat(f, f.achats[1] as Achat)?.texte).toBe('Déduit de la facture');
    expect(reglementAchat(f, f.achats[0] as Achat)).toMatchObject({ du: 90, total: 60, ecart: 30 });
    // un second avoir de 60 € : 30 € sont à rendre
    const second = { ...avoir, id: 'second', ht: 50, tva: 10, ttc: 60 };
    const g = { ...f, pieces: [...f.pieces, second] };
    expect(facturesAnnulables(g, second)[0]).toMatchObject({ reste: 30, payee: true });
  });

  it('une facture déjà payée laisse un remboursement attendu, puis relié', () => {
    const e = dossier({
      pieces: [{ ...facture, achatId: 'a1', bankId: 'b0' }, avoir],
      achats: [achat('a1')],
      banque: [
        {
          ...ligne('b0', '2026-03-11', -120, 'CB OUTILLAGE DURAND'),
          lien: { type: 'buy', id: 'a1' },
          justif: { id: 'f1', name: 'facture.pdf', pieceId: 'facture' },
        },
      ],
    });
    const r = annulerFacture(e, avoir, { genre: 'achat', id: 'a1' });
    expect(r.message).toContain('remboursement est encore attendu');
    const f = faire(e, r);
    const av = f.achats[1] as Achat;
    expect(reglementAchat(f, f.achats[0] as Achat)).toMatchObject({ du: 120, ecart: 0 });
    expect(etatReglementAchat(f, av)?.texte).toBe('Remboursement attendu');
    expect(controle(f, 'sans-paiement')?.ids).toEqual(['avoir']);
    const g = {
      ...f,
      banque: [...f.banque, ligne('b2', '2026-05-02', 120, 'VIR OUTILLAGE DURAND')],
    };
    const h = faire(g, relierRemboursement(g, g.pieces[1] as Piece, 'b2'));
    expect(h.achats[1]).toMatchObject({ avoirDe: 'a1' });
    expect(controle(h, 'sans-paiement')).toBeUndefined();
    expect(reglementAchat(h, h.achats[0] as Achat).ecart).toBe(0);
    expect(resultat(h, 2026).achats).toBe(0);
  });

  it('l’avoir reste un avoir quand on modifie l’achat', () => {
    const e = dossier({ pieces: [{ ...facture, achatId: 'a1' }, avoir], achats: [achat('a1')] });
    const f = faire(e, annulerFacture(e, avoir, { genre: 'achat', id: 'a1' }));
    const av = f.achats[1] as Achat;
    const g = faire(
      f,
      enregistrerAchat(d, av, {
        type: 'france',
        date: av.date ?? '',
        fournisseur: av.fournisseur ?? '',
        libelle: 'Avoir corrigé',
        ht: '100',
        tva: '20',
        produits: [],
      }),
    );
    expect(g.achats[1]).toMatchObject({ avoir: true, avoirDe: 'a1', ht: -100, tva: -20 });
  });

  it('sans montant lu, rien ne se relie', () => {
    const vide = { ...avoir, ttc: null };
    expect(annulerFacture(d, vide, { genre: 'piece', id: 'facture' })).toMatchObject({ ok: false });
    expect(relierRemboursement(d, vide, 'x')).toMatchObject({ ok: false });
  });
});
