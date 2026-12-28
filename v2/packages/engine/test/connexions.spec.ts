import { describe, expect, it } from 'vitest';
import {
  type Achat,
  type CleLiaison,
  type Dossier,
  type Facture,
  type LigneBanque,
  type Maillon,
  type Piece,
  chaineDocument,
  controlesDetailles,
  dossierVide,
  ecranConnexions,
} from '../src';

// sociétés, personnes, numéros et montants inventés
const JOUR = '2026-06-30';
const dossier = (plus: Partial<Dossier>): Dossier => ({ ...dossierVide(), ...plus });
const piece = (id: string, plus: Partial<Piece> = {}): Piece => ({
  id,
  status: 'lue',
  sens: 'achat',
  name: id + '.pdf',
  fileId: 'f-' + id,
  fournisseur: 'Outillage Durand',
  numero: 'F-' + id,
  date: '2026-03-10',
  ht: 100,
  tva: 20,
  ttc: 120,
  ...plus,
});
const achat = (id: string, plus: Partial<Achat> = {}): Achat => ({
  id,
  type: 'france',
  date: '2026-03-10',
  fournisseur: 'Outillage Durand',
  libelle: 'Forets',
  ht: 100,
  tva: 20,
  ventilation: [{ compte: '6063', ht: 100 }],
  justif: { id: 'f1', name: 'facture.pdf' },
  ...plus,
});
const vente = (id: string, plus: Partial<Facture> = {}): Facture => ({
  id,
  numero: 'V-' + id,
  client: 'Menuiserie Exemple',
  date: '2026-04-02',
  echeance: '2026-05-02',
  lignes: [{ desc: 'Pose', qte: 1, pu: 200 }],
  articles: 'aucun',
  ...plus,
});
const ligne = (id: string, montant: number, plus: Partial<LigneBanque> = {}): LigneBanque => ({
  id,
  date: '2026-04-05',
  montant,
  libelle: 'OPERATION ' + id.toUpperCase(),
  ...plus,
});
const versAchat = (id: string) => ({ lien: { type: 'buy', id } });
const versVente = (id: string, ...ids: string[]) => ({
  lien: { type: 'inv', id, ...(ids.length ? { ids: [id, ...ids] } : {}) },
});

/** La chaîne en court : « justificatif:ok », et * sur le document regardé. */
const court = (L: readonly Maillon[]): string[] =>
  L.map((m) => `${m.ici ? '*' : ''}${m.cle}:${m.niveau}`);
const etape = (L: readonly Maillon[], cle: Maillon['cle']): Maillon => {
  const m = L.find((x) => x.cle === cle);
  if (!m) throw new Error(`pas d'étape ${cle}`);
  return m;
};

describe('la chaîne d’un achat', () => {
  const d = dossier({
    pieces: [piece('p1', { achatId: 'a1' })],
    achats: [achat('a1')],
    banque: [ligne('b1', -120, versAchat('a1'))],
  });

  it('est la même depuis la facture, l’achat ou le paiement', () => {
    const vues = (['piece', 'achat', 'banque'] as const).map((g, i) =>
      chaineDocument(d, g, ['p1', 'a1', 'b1'][i] ?? '', JOUR),
    );
    expect(vues.map(court)).toEqual([
      ['*justificatif:ok', 'achat:ok', 'paiement:ok', 'comptabilite:ok'],
      ['justificatif:ok', '*achat:ok', 'paiement:ok', 'comptabilite:ok'],
      ['justificatif:ok', 'achat:ok', '*paiement:ok', 'comptabilite:ok'],
    ]);
    const L = vues[1] ?? [];
    expect(etape(L, 'justificatif').fiches).toMatchObject([{ genre: 'piece', id: 'p1' }]);
    expect(etape(L, 'paiement')).toMatchObject({
      texte: 'Payé le 05/04/2026',
      fiches: [{ genre: 'banque', id: 'b1' }],
    });
    // la TVA est comptée à la date de l'achat, pas à celle du paiement
    expect(etape(L, 'comptabilite').texte).toMatch(/6063.*TVA déduite 20,00\s€ en mars 2026/);
  });

  it('dit ce qui manque : la facture, le paiement, les articles à ranger', () => {
    const seul = (plus: Partial<Achat>): Maillon[] =>
      chaineDocument(dossier({ achats: [achat('a1', plus)] }), 'achat', 'a1', JOUR);
    expect(court(seul({ justif: null }))).toEqual([
      'justificatif:alerte',
      '*achat:ok',
      'paiement:alerte',
      'comptabilite:ok',
    ]);
    // un achat d'il y a quelques jours attend encore son paiement
    expect(etape(seul({ date: '2026-06-20' }), 'paiement').niveau).toBe('neutre');
    const marchandises = { ventilation: [{ compte: '607', ht: 100 }] };
    expect(etape(seul(marchandises), 'stock')).toMatchObject({ niveau: 'alerte' });
  });

  it('montre les produits du stock, et un paiement en partie', () => {
    const e = dossier({
      produits: [{ id: 'p', nom: 'Foret 8 mm' }],
      achats: [achat('a1', { produits: [{ pid: 'p', qte: 10, montant: 100 }] })],
      banque: [ligne('b1', -50, versAchat('a1'))],
    });
    const L = chaineDocument(e, 'achat', 'a1', JOUR);
    expect(etape(L, 'stock')).toMatchObject({
      niveau: 'ok',
      fiches: [{ genre: 'produit', id: 'p', titre: 'Foret 8 mm' }],
    });
    expect(etape(L, 'paiement').texte).toMatch(/Payé en partie · il manque 70,00/);
  });

  it('une note de frais passe par la personne, pas par le fournisseur', () => {
    const karim = { genre: 'autre' as const, id: '', nom: 'Karim Exemple' };
    const e = dossier({ achats: [achat('a1', { avance: karim })] });
    const L = chaineDocument(e, 'achat', 'a1', JOUR);
    expect(court(L)).toEqual([
      'justificatif:ok',
      '*achat:ok',
      'personne:neutre',
      'paiement:alerte',
      'comptabilite:ok',
    ]);
    expect(etape(L, 'personne').fiches[0]?.titre).toBe('Karim Exemple');
    // une fois remboursée, le virement mène à la note
    const f = {
      ...e,
      banque: [ligne('b1', -120, { lien: { type: 'other', id: '468' }, frais: karim })],
    };
    expect(etape(chaineDocument(f, 'achat', 'a1', JOUR), 'paiement')).toMatchObject({
      niveau: 'ok',
      fiches: [{ id: 'b1' }],
    });
    expect(etape(chaineDocument(f, 'banque', 'b1', JOUR), 'achat').fiches[0]?.id).toBe('a1');
  });
});

describe('la chaîne d’un justificatif', () => {
  it('sans paiement, rien n’est encore compté', () => {
    const d = dossier({ pieces: [piece('p1')] });
    expect(court(chaineDocument(d, 'piece', 'p1', JOUR))).toEqual([
      '*justificatif:ok',
      'paiement:alerte',
      'comptabilite:alerte',
    ]);
  });

  it('relié à une opération classée : le compte et la TVA viennent d’elle', () => {
    const d = dossier({
      pieces: [piece('p1', { bankId: 'b1' })],
      banque: [
        ligne('b1', -120, {
          lien: { type: 'other', id: '6063' },
          justif: { id: 'f-p1', name: 'p1.pdf', pieceId: 'p1' },
        }),
      ],
    });
    const L = chaineDocument(d, 'piece', 'p1', JOUR);
    expect(court(L)).toEqual(['*justificatif:ok', 'paiement:ok', 'comptabilite:ok']);
    expect(etape(L, 'comptabilite').texte).toMatch(/TVA déduite 20,00\s€ en avril 2026/);
    expect(court(chaineDocument(d, 'banque', 'b1', JOUR))).toEqual([
      'justificatif:ok',
      '*paiement:ok',
      'comptabilite:ok',
    ]);
  });

  it('une facture et l’avoir qui l’annule se montrent l’un l’autre', () => {
    const d = dossier({
      pieces: [piece('f'), piece('av', { sens: 'avoir', numero: 'AV-1', annule: 'f' })],
    });
    const lien = (id: string): string | undefined =>
      etape(chaineDocument(d, 'piece', id, JOUR), 'annulation').fiches[0]?.id;
    expect([lien('f'), lien('av')]).toEqual(['av', 'f']);
  });

  it('un document illisible, une facture de vente ou un document supprimé', () => {
    const d = dossier({
      pieces: [
        piece('x', { status: 'a_saisir', err: 'Montant illisible' }),
        piece('v', { sens: 'vente' }),
      ],
    });
    expect(chaineDocument(d, 'piece', 'x', JOUR)[0]).toMatchObject({
      niveau: 'alerte',
      texte: 'Montant illisible',
    });
    expect(court(chaineDocument(d, 'piece', 'v', JOUR))).toEqual(['*justificatif:neutre']);
    expect(chaineDocument(d, 'piece', 'parti', JOUR)).toEqual([]);
  });
});

describe('la chaîne d’une vente', () => {
  it('va du client à la TVA collectée', () => {
    const d = dossier({
      factures: [vente('1', { payee: true, datePaiement: '2026-04-05' })],
      banque: [ligne('b1', 240, versVente('1'))],
    });
    const L = chaineDocument(d, 'vente', '1', JOUR);
    expect(court(L)).toEqual(['client:ok', '*vente:ok', 'paiement:ok', 'comptabilite:ok']);
    expect(etape(L, 'client').fiches[0]).toMatchObject({
      genre: 'client',
      titre: 'Menuiserie Exemple',
    });
    expect(etape(L, 'comptabilite').texte).toMatch(/TVA collectée 40,00\s€ en avril 2026/);
  });

  it('en retard, pas encore due, ou marquée payée sans virement', () => {
    const niveau = (plus: Partial<Facture>): string =>
      etape(
        chaineDocument(dossier({ factures: [vente('1', plus)] }), 'vente', '1', JOUR),
        'paiement',
      ).niveau;
    expect(niveau({})).toBe('alerte');
    expect(niveau({ echeance: '2026-07-30' })).toBe('neutre');
    expect(niveau({ payee: true })).toBe('alerte');
  });

  it('un virement pour deux factures les montre toutes les deux', () => {
    const d = dossier({
      factures: [vente('1'), vente('2')],
      banque: [ligne('b1', 480, versVente('1', '2'))],
    });
    const L = chaineDocument(d, 'banque', 'b1', JOUR);
    expect(etape(L, 'vente').fiches.map((f) => f.id)).toEqual(['1', '2']);
    expect(etape(L, 'comptabilite').texte).toMatch(/TVA collectée 80,00/);
  });
});

describe('la chaîne d’une opération de la banque', () => {
  it('un salaire mène à son bulletin, une dépense à classer dit ce qui manque', () => {
    const d = dossier({
      paie: [{ id: 's1', mois: '2026-03', salarie: 'Dupont Marie', net: 1500, brut: 1900 }],
      banque: [
        ligne('b1', -1500, { lien: { type: 'other', id: 'salaire' }, date: '2026-04-01' }),
        ligne('b2', -45),
      ],
    });
    const L = chaineDocument(d, 'banque', 'b1', JOUR);
    expect(court(L)).toEqual(['bulletin:ok', '*paiement:ok', 'comptabilite:ok']);
    expect(etape(L, 'bulletin').fiches[0]?.titre).toBe('Dupont Marie');
    expect(court(chaineDocument(d, 'banque', 'b2', JOUR))).toEqual([
      'justificatif:alerte',
      '*paiement:ok',
      'comptabilite:alerte',
    ]);
  });
});

describe('le schéma de la société', () => {
  const liaison = (d: Dossier, cle: CleLiaison, y = 2026) => {
    const l = ecranConnexions(d, y, JOUR).liaisons.find((x) => x.cle === cle);
    if (!l) throw new Error(cle);
    return l;
  };

  it('sans rien, il n’y a rien à relier', () => {
    const E = ecranConnexions(dossierVide(), 2026, JOUR);
    expect(E.liaisons.map((l) => l.etat.texte)).toEqual(E.liaisons.map(() => 'Rien à relier'));
    expect(E.resume).toEqual({ niveau: 'ok', texte: 'Tout est relié en 2026' });
    expect(E.blocs.map((b) => b.detail)).toContain('Aucune opération');
  });

  it('compte ce qui est relié et ce qui manque, avec les mêmes éléments que « À vérifier »', () => {
    const d = dossier({
      pieces: [piece('p1', { achatId: 'a1' }), piece('p2')],
      achats: [achat('a1'), achat('a2'), achat('a3', { date: '2026-06-20' })],
      banque: [ligne('b1', -120, versAchat('a2')), ligne('b2', -45), ligne('b3', 300)],
    });
    const { C } = controlesDetailles(d, 2026, JOUR);
    const ids = (cle: string): string[] => [...(C.find((c) => c.cle === cle)?.ids ?? [])].sort();
    const manquants = (cle: CleLiaison, i = 0): string[] =>
      (liaison(d, cle).vues[i]?.manquants ?? []).map((f) => f.id).sort();
    expect(manquants('factures-banque')).toEqual(ids('sans-paiement'));
    expect(manquants('factures-banque', 1)).toEqual(ids('sans-facture'));
    expect(manquants('achats-banque')).toEqual(ids('achats-impayes'));
    expect(manquants('banque-comptabilite')).toEqual(ids('non-classees'));
    expect(liaison(d, 'achats-banque').vues[0]).toMatchObject({ total: 3, relies: 1, attente: 1 });
    expect(liaison(d, 'achats-banque').etat).toEqual({ niveau: 'alerte', texte: '1 à relier' });
    // p1 et son achat a1 attendent le même paiement : un seul lien. Restent p2, b2 (deux liens) et b3
    expect(ecranConnexions(d, 2026, JOUR).resume.texte).toBe('5 liens à compléter en 2026');
  });

  it('un achat sans facture et sa dépense ne comptent que pour un lien à faire', () => {
    const d = dossier({
      achats: [achat('a1', { justif: null })],
      banque: [ligne('b1', -120, versAchat('a1'))],
    });
    expect(liaison(d, 'factures-achats').manque).toBe(1);
    expect(liaison(d, 'factures-banque').manque).toBe(1);
    expect(ecranConnexions(d, 2026, JOUR).resume.texte).toBe('1 lien à compléter en 2026');
  });

  it('dit ce qui manque dans les autres années, et ne cache pas un document sans date', () => {
    const d = dossier({ pieces: [piece('p1', { date: '2025-11-02' }), piece('p2', { date: '' })] });
    const [v] = liaison(d, 'factures-banque').vues;
    expect(v?.manquants.map((f) => f.id)).toEqual(['p2']);
    expect(v?.ailleurs).toBe(1);
  });

  it('une vente pas encore due attend, une vente en retard manque', () => {
    const d = dossier({ factures: [vente('1', { echeance: '2026-07-30' })] });
    expect(liaison(d, 'ventes-banque').etat).toEqual({ niveau: 'neutre', texte: '1 en attente' });
    const e = dossier({ factures: [vente('1')] });
    expect(liaison(e, 'ventes-banque').etat.niveau).toBe('alerte');
  });
});
