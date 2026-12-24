import { describe, expect, it } from 'vitest';
import {
  type Dossier,
  type Facture,
  type LigneBanque,
  type Modification,
  type Piece,
  type ResultatSaisie,
  clientStats,
  comptesTiers,
  declasserBanque,
  dossierVide,
  enregistrerVente,
  encaissementsAuto,
  encaissementsProposes,
  facturesPourVirement,
  importVentes,
  liensPerdus,
  listeFactures,
  modifier,
  proposerEncaissements,
  rapprocherVentes,
  recu,
  refuserEncaissement,
  reglementVente,
  relances,
  relierEncaissements,
  relierFactures,
  remarqueReglement,
  repartirEncaissements,
  supprimerFacture,
  texteRelance,
  ventilerBanque,
} from '../src';
import { appliquer } from './appliquer';
import { copieJson, jeuVentes } from './v1/jeux';

// noms et montants inventés
const JOUR = '2026-12-01';
/** Les espaces insécables des montants, remplacées pour comparer. */
const net = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/[\u00a0\u202f]/g, ' ')) as T;
const dossier = (plus: Partial<Dossier>): Dossier => ({ ...dossierVide(), ...plus });
const facture = (id: string, ttc: number, plus: Partial<Facture> = {}): Facture => ({
  id,
  numero: 'F-2026-' + id.padStart(4, '0'),
  client: 'Menuiserie Exemple',
  date: '2026-09-01',
  echeance: '2026-10-01',
  taux: 0,
  lignes: [{ desc: 'Pose', qte: 1, pu: ttc }],
  ...plus,
});
const virement = (id: string, montant: number, plus: Partial<LigneBanque> = {}): LigneBanque => ({
  id,
  date: '2026-09-20',
  libelle: 'VIR MENUISERIE EXEMPLE',
  montant,
  ...plus,
});
const inv = (...ids: string[]): LigneBanque['lien'] => ({ type: 'inv', id: ids[0] ?? '', ids });
const accepte = (R: ResultatSaisie): { modifications: Modification[]; message: string } => {
  if (!R.ok) throw new Error(R.message);
  return { modifications: R.modifications, message: net(R.message) };
};
const la = (d: Dossier, id: string): Facture => d.factures.find((f) => f.id === id) as Facture;
const ligne = (d: Dossier, id: string): LigneBanque =>
  d.banque.find((b) => b.id === id) as LigneBanque;
/** Applique le rapprochement automatique, et dit quelle facture est payée par quoi. */
const auto = (d: Dossier): { d: Dossier; liens: Record<string, string[]> } => {
  const R = rapprocherVentes(d);
  const D = appliquer(
    d,
    (R?.ecritures ?? []).map((e) => modifier(e.collection, e.id, e.donnees)),
  );
  return {
    d: D,
    liens: Object.fromEntries(
      D.banque.flatMap((b) => (b.lien?.type === 'inv' ? [[b.id, b.lien.ids ?? []]] : [])),
    ),
  };
};

describe('ce qui est reçu et ce qui reste à payer', () => {
  const d = dossier({
    clients: [{ id: 'c1', nom: 'Menuiserie Exemple' }],
    factures: [
      facture('1', 1000),
      facture('2', 300, { date: '2026-09-05', echeance: '2027-01-05' }),
    ],
    banque: [virement('acompte', 400, { lien: inv('1') })],
  });

  it('un acompte laisse un reste, montré partout', () => {
    const R = reglementVente(d, la(d, '1'));
    expect(R).toMatchObject({ du: 1000, total: 400, reste: 600 });
    expect(
      net(listeFactures(d, 2026, 0, JOUR).map((l) => [l.f.id, l.etat.texte, l.reste])),
    ).toEqual([
      ['2', 'À encaisser', 300],
      ['1', 'En retard · reste 600,00 €', 600],
    ]);
    // avant l'échéance, ce n'est pas un retard
    expect(net(listeFactures(d, 2026, 0, '2026-09-25')[1]?.etat)).toEqual({
      niveau: 'neutre',
      texte: 'Reste 600,00 €',
    });
    expect(clientStats(d, 'Menuiserie Exemple', 2026).du).toBe(900);
    const L = relances(d, JOUR);
    expect(net(L.phrase)).toBe('1 facture en retard · 600,00 € à récupérer.');
    expect(net(texteRelance(d, la(d, '1')).texte)).toContain(
      "n'est réglée qu'en partie à ce jour : nous avons reçu 400,00 €, il reste 600,00 € à payer.",
    );
    // le compte client dit la même chose
    expect(comptesTiers(d, 'clients', 2026).comptes[0]?.reste).toBe(900);
  });

  it('un virement payé pour deux factures est partagé, de la plus ancienne à la plus récente', () => {
    const D = { ...d, banque: [virement('b', 1100, { lien: inv('1', '2') })] };
    const R = repartirEncaissements(D);
    expect(R.parts.get('1')?.map((x) => x.part)).toEqual([1000]);
    expect(R.parts.get('2')?.map((x) => x.part)).toEqual([100]);
    expect(reglementVente(D, la(D, '2'), R).reste).toBe(200);
  });

  it('dit quand « payée » ne se voit pas en banque', () => {
    const payee = (id: string): Facture => ({ ...la(d, id), payee: true });
    const D = { ...d, factures: [payee('1'), payee('2')] };
    const dit = (id: string): string =>
      net(remarqueReglement(la(D, id), reglementVente(D, la(D, id))));
    expect(dit('1')).toContain('il manque 600,00 € en banque');
    expect(dit('2')).toContain("aucun encaissement n'est relié");
    expect(remarqueReglement(la(d, '1'), reglementVente(d, la(d, '1')))).toBe('');
  });

  it('sur des dossiers au hasard, tout l’argent relié est réparti, ni plus ni moins', () => {
    for (let graine = 1; graine <= 10; graine++) {
      const D = auto(copieJson(jeuVentes(graine))).d;
      const R = repartirEncaissements(D);
      const connues = new Set(D.factures.map((f) => f.id));
      const relie = D.banque
        .filter(
          (b) =>
            b.lien?.type === 'inv' &&
            [b.lien.id, ...(b.lien.ids ?? [])].some((i) => connues.has(i)),
        )
        .reduce((s, b) => s + recu(b), 0);
      const parts = [...R.parts.values()].flat().reduce((s, x) => s + x.part, 0);
      expect(parts).toBeCloseTo(relie, 2);
    }
  });
});

describe('relier un virement depuis la facture', () => {
  const d = dossier({
    factures: [
      facture('1', 1000),
      facture('2', 300, { date: '2026-09-05' }),
      facture('9', 300, { client: 'Garage Fictif' }),
    ],
    banque: [
      virement('a', 400),
      virement('b', 900, { date: '2026-10-15' }),
      virement('c', 77, { libelle: 'VIR F 2026 0001 SOLDE', date: '2026-11-02' }),
    ],
  });

  it('acompte, puis solde en trop : le surplus paie une autre facture du même client', () => {
    const un = accepte(relierEncaissements(d, la(d, '1'), ['a']));
    expect(un.message).toBe('Paiement relié à la facture · il reste 600,00 € à payer');
    const D1 = appliquer(d, un.modifications);
    expect(la(D1, '1')).toMatchObject({ payee: false, datePaiement: '' });
    const deux = accepte(relierEncaissements(D1, la(D1, '1'), ['a', 'b']));
    expect(deux.message).toBe('Paiements reliés à la facture · 300,00 € de trop');
    const D2 = appliquer(D1, deux.modifications);
    expect(la(D2, '1')).toMatchObject({ payee: true, datePaiement: '2026-10-15' });
    // les 300 € en trop : proposés à l'autre facture de ce client, pas à celle d'un autre
    expect(proposerEncaissements(D2, la(D2, '2'))[0]).toMatchObject({
      b: { id: 'b' },
      raisons: ['même montant', 'nom du client'],
    });
    expect(relierEncaissements(D2, la(D2, '9'), ['b']).ok).toBe(false);
    const D3 = appliquer(D2, accepte(relierEncaissements(D2, la(D2, '2'), ['b'])).modifications);
    expect(ligne(D3, 'b').lien).toEqual(inv('1', '2'));
    expect(la(D3, '2')).toMatchObject({ payee: true, datePaiement: '2026-10-15' });
    expect([reglementVente(D3, la(D3, '1')).ecart, reglementVente(D3, la(D3, '2')).ecart]).toEqual([
      0, 0,
    ]);
    expect(
      comptesTiers(D3, 'clients', 2026).comptes.find((c) => c.nom.startsWith('Men'))?.reste,
    ).toBe(0);
  });

  it('un virement plus gros que la facture est montré dans le choix, pas dans le compte client', () => {
    const D = { ...d, banque: [virement('gros', 2000)] };
    expect(proposerEncaissements(D, la(D, '1'))).toMatchObject([
      { b: { id: 'gros' }, raisons: ['nom du client', 'plus que la facture'] },
    ]);
    expect(encaissementsProposes(D)).toEqual([]);
  });

  it('le numéro de la facture dans le libellé passe avant tout', () => {
    expect(proposerEncaissements(d, la(d, '1'))[0]).toMatchObject({
      b: { id: 'c' },
      raisons: ['n° de la facture'],
    });
  });

  it('le même montant au même nom est proposé même un an après', () => {
    const D = {
      ...d,
      banque: [
        virement('tard', 1000, { date: '2027-09-20' }),
        virement('x', 90, { date: '2027-09-21' }),
      ],
    };
    expect(proposerEncaissements(D, la(D, '1')).map((p) => p.b.id)).toEqual(['tard']);
  });

  it('un virement retiré n’est pas remis tout seul, sauf si tu le remets', () => {
    const D = dossier({ factures: [facture('1', 400)], banque: [virement('a', 400)] });
    const lie = auto(D);
    expect(lie.liens).toEqual({ a: ['1'] });
    const retire = accepte(relierEncaissements(lie.d, la(lie.d, '1'), []));
    expect(retire.message).toBe('Lien retiré : la facture redevient à encaisser');
    const apres = appliquer(lie.d, retire.modifications);
    expect(la(apres, '1')).toMatchObject({ payee: false, ecartes: ['a'] });
    expect(rapprocherVentes(apres)).toBeNull();
    expect(encaissementsAuto(apres)).toBeNull();
    const remis = appliquer(
      apres,
      accepte(relierEncaissements(apres, la(apres, '1'), ['a'])).modifications,
    );
    expect(la(remis, '1')).toMatchObject({ payee: true, ecartes: [] });
    // la même chose depuis l'onglet Banque
    const change = appliquer(lie.d, declasserBanque(lie.d, ligne(lie.d, 'a')));
    expect(ligne(change, 'a').lien).toBeNull();
    expect(rapprocherVentes(change)).toBeNull();
    // et modifier la facture ne l'oublie pas
    const f = la(change, '1');
    const M = accepte(
      enregistrerVente(change, f, {
        client: 'Menuiserie Exemple',
        clientAdr: '',
        clientSiret: '',
        clientTva: '',
        date: '2026-09-01',
        fin: '',
        taux: 0,
        lignes: f.lignes ?? [],
      }),
    );
    expect(la(appliquer(change, M.modifications), '1').ecartes).toEqual(['a']);
  });
});

describe('relier une facture depuis un virement du compte client', () => {
  const d = dossier({
    factures: [
      facture('1', 1000),
      facture('2', 300, { date: '2026-09-05' }),
      facture('3', 50, { payee: true, datePaiement: '2026-09-30' }),
      facture('9', 300, { client: 'Garage Fictif' }),
    ],
    banque: [
      virement('b', 1300, { lien: { type: 'other', id: '411' }, tiers: 'Menuiserie Exemple' }),
    ],
  });

  it('propose les factures de ce client qui manquent d’argent en banque, et en relie plusieurs', () => {
    expect(facturesPourVirement(d, ligne(d, 'b')).map((x) => [x.f.id, x.manque])).toEqual([
      ['2', 300],
      ['1', 1000],
      ['3', 50],
    ]);
    const R = accepte(relierFactures(d, ligne(d, 'b'), ['1', '2']));
    expect(R.message).toBe('Paiement relié à 2 factures');
    const D = appliquer(d, R.modifications);
    expect(ligne(D, 'b').lien).toEqual(inv('1', '2'));
    expect([la(D, '1').payee, la(D, '2').payee]).toEqual([true, true]);
    // n'en garder qu'une : l'autre redevient à encaisser
    const S = appliquer(D, accepte(relierFactures(D, ligne(D, 'b'), ['1'])).modifications);
    expect(la(S, '1').payee).toBe(true);
    expect(la(S, '2')).toMatchObject({ payee: false, datePaiement: '', ecartes: ['b'] });
    expect(accepte(relierFactures(S, ligne(S, 'b'), [])).message).toContain('Lien retiré');
    expect(relierFactures(d, ligne(d, 'b'), ['1', '9']).ok).toBe(false);
  });

  it('un virement trop petit laisse un reste, un virement sans nom propose tout', () => {
    const D = { ...d, banque: [virement('p', 250, { libelle: 'VIR INCONNU' })] };
    expect(facturesPourVirement(D, ligne(D, 'p'))).toHaveLength(4);
    expect(accepte(relierFactures(D, ligne(D, 'p'), ['2'])).message).toBe(
      'Paiement relié à la facture · il reste 50,00 € à payer',
    );
  });
});

describe('le rapprochement automatique', () => {
  it('deux factures du même montant : chacune reçoit le virement de son client', () => {
    const d = dossier({
      factures: [
        facture('1', 500, { client: 'Garage Fictif' }),
        facture('2', 500, { date: '2026-09-10' }),
      ],
      banque: [virement('m', 500), virement('x', 500, { libelle: 'VIR RECU', date: '2026-10-20' })],
    });
    // la règle de la v1 donnait le virement de la menuiserie au garage
    expect(encaissementsAuto(d)?.banque[0]).toMatchObject({ id: 'm', lien: { id: '1' } });
    expect(auto(d).liens).toEqual({ m: ['2'], x: ['1'] });
  });

  it('même client, même montant : le numéro écrit dans le libellé décide', () => {
    const d = dossier({
      factures: [facture('1', 500), facture('2', 500, { date: '2026-09-10' })],
      banque: [
        virement('a', 500, { libelle: 'VIR MENUISERIE EXEMPLE FACT F-2026-0002' }),
        virement('b', 500, { date: '2026-10-20' }),
      ],
    });
    expect(auto(d).liens).toEqual({ a: ['2'], b: ['1'] });
  });

  it('le solde d’une facture payée en partie, et un virement rangé au nom du client', () => {
    const d = dossier({
      factures: [facture('1', 1000), facture('2', 300)],
      banque: [
        virement('acompte', 400, { lien: inv('1') }),
        virement('solde', 600, { date: '2027-04-02' }),
        virement('nomme', 300, {
          libelle: 'VIR DIVERS',
          lien: { type: 'other', id: '411' },
          tiers: 'MENUISERIE EXEMPLE',
        }),
      ],
    });
    expect(encaissementsAuto(d)).toBeNull();
    const A = auto(d);
    expect(A.liens).toEqual({ acompte: ['1'], solde: ['1'], nomme: ['2'] });
    expect(la(A.d, '1')).toMatchObject({ payee: true, datePaiement: '2027-04-02' });
    expect(rapprocherVentes(A.d)).toBeNull();
    // il devait déjà de l'argent au départ : ce virement règle peut-être cela
    const ouv = {
      clients: 300,
      tiers: [{ compte: '411', nom: 'Menuiserie Exemple', montant: 300 }],
    };
    expect(auto({ ...d, ouv }).liens).not.toHaveProperty('nomme');
  });

  it('un reste sans nom dans le libellé est proposé, pas relié tout seul', () => {
    const d = dossier({
      factures: [facture('1', 1000)],
      banque: [
        virement('acompte', 400, { lien: inv('1') }),
        virement('solde', 600, { libelle: 'VIR RECU' }),
      ],
    });
    expect(rapprocherVentes(d)).toBeNull();
    expect(encaissementsProposes(d)).toMatchObject([
      { f: { id: '1' }, b: { id: 'solde' }, montant: 600, reste: 0, raison: 'même montant' },
    ]);
  });

  it('sur des dossiers au hasard : au moins autant que la v1, et rien de plus au second passage', () => {
    for (let graine = 1; graine <= 10; graine++) {
      const d = copieJson(jeuVentes(graine));
      const A = auto(d);
      expect(rapprocherVentes(A.d)).toBeNull();
      expect(rapprocherVentes(d)?.factures.length ?? 0).toBeGreaterThanOrEqual(
        encaissementsAuto(d)?.factures.length ?? 0,
      );
    }
  });
});

describe('dans les comptes clients : les virements à confirmer', () => {
  const d = dossier({
    factures: [
      facture('1', 1000),
      facture('2', 300),
      facture('9', 80, { client: 'Garage Fictif' }),
    ],
    banque: [
      virement('acompte', 250),
      virement('garage', 60, { libelle: 'VIR GARAGE FICTIF' }),
      virement('autre', 999.99, { libelle: 'VIR RECU', tiers: 'Garage Fictif' }),
    ],
  });

  it('un par facture, le plus sûr, avec ce qui resterait', () => {
    const L = encaissementsProposes(d);
    expect(L.map((x) => [x.f.id, x.b.id, x.montant, x.reste])).toEqual([
      ['1', 'acompte', 250, 750],
      ['9', 'garage', 60, 20],
    ]);
    expect(encaissementsProposes(d, 'garage fictif').map((x) => x.f.id)).toEqual(['9']);
  });

  it('« non » ne le propose plus pour cette facture', () => {
    const D = appliquer(d, accepte(refuserEncaissement(la(d, '9'), 'garage')).modifications);
    expect(encaissementsProposes(D, 'garage fictif')).toEqual([]);
  });
});

describe('supprimer une facture de vente', () => {
  const piece = (id: string, plus: Partial<Piece>): Piece => ({
    id,
    status: 'lue',
    sens: 'vente',
    ttc: 500,
    ...plus,
  });
  const d = dossier({
    factures: [facture('1', 500, { devisNum: 'D-1', payee: true }), facture('2', 300)],
    devis: [{ id: 'dv', numero: 'D-1', statut: 'facture', factureNum: 'F-2026-0001' }],
    pieces: [
      piece('p1', { numero: 'f 2026-0001' }),
      piece('p2', { numero: 'F-2026-0002', ttc: 300 }),
      piece('p3', { sens: 'achat', numero: 'F-2026-0001', fournisseur: 'Bois Inventés' }),
    ],
    banque: [
      virement('b', 500, { lien: inv('1'), justif: { id: 'x', name: 'x.pdf', pieceId: 'p1' } }),
      virement('g', 300, { lien: inv('1', '2') }),
    ],
  });

  it('enlève son justificatif et ses liens ; la banque reste, la facture peut revenir', () => {
    const R = supprimerFacture(d, la(d, '1'));
    expect(R.message).toBe(
      'Facture supprimée · son justificatif aussi · ses virements sont à reclasser',
    );
    const D = appliquer(d, R.modifications);
    expect(D.factures.map((f) => f.id)).toEqual(['2']);
    // la facture d'un fournisseur qui a le même numéro n'est pas touchée
    expect(D.pieces.map((p) => p.id)).toEqual(['p2', 'p3']);
    expect(ligne(D, 'b')).toMatchObject({ lien: null, justif: null, montant: 500 });
    expect(ligne(D, 'g').lien).toEqual(inv('2'));
    expect(D.devis[0]).toMatchObject({ statut: 'accepte', factureNum: '' });
    // plus aucune trace : elle se réimporte, et se relie toute seule à son virement
    const { id: _id, devisNum: _devis, payee: _payee, ...lue } = la(d, '1');
    const I = importVentes(D, [lue], JOUR);
    expect([I.ok, I.skip]).toEqual([1, 0]);
    const A = auto(appliquer(D, I.modifications));
    expect(A.liens.b).toHaveLength(1);
  });

  it('un virement resté sur une facture supprimée se reclasse sans erreur', () => {
    // l'API refuse de modifier une facture qui n'existe plus : rien ne doit la viser
    const D = dossier({
      factures: [facture('2', 300)],
      banque: [
        virement('mort', 500, { lien: inv('1') }),
        virement('g', 800, { lien: inv('1', '2') }),
      ],
    });
    for (const M of [
      declasserBanque(D, ligne(D, 'mort')),
      declasserBanque(D, ligne(D, 'g')),
      accepte(
        ventilerBanque(D, ligne(D, 'mort'), [{ compte: '706', libelle: '', ht: 500, tva: 0 }]),
      ).modifications,
    ])
      expect(
        M.filter((m) => m.op === 'modifier' && m.collection === 'factures' && m.id !== '2'),
      ).toEqual([]);
    const P = liensPerdus(D);
    expect(P?.message).toBe('1 opération à reclasser : sa facture a été supprimée');
    const S = appliquer(D, P?.modifications ?? []);
    expect(ligne(S, 'mort').lien).toBeNull();
    expect(ligne(S, 'g').lien).toEqual(inv('2'));
    expect(liensPerdus(S)).toBeNull();
  });

  it('un achat supprimé laisse aussi son paiement à reclasser', () => {
    const D = dossier({ banque: [virement('a', -50, { lien: { type: 'buy', id: 'parti' } })] });
    expect(ligne(appliquer(D, liensPerdus(D)?.modifications ?? []), 'a').lien).toBeNull();
  });
});
