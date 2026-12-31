import { describe, expect, it } from 'vitest';
import {
  type Achat,
  type Dossier,
  type Facture,
  type LectureArticles,
  type LigneArticle,
  type Produit,
  type ResultatSaisie,
  FRAIS_ACHAT,
  NOUVEAU_PRODUIT,
  PAS_UN_ARTICLE,
  RESTE_FACTURE,
  articlesAVerifier,
  dossierVide,
  ecranStock,
  enregistrerAchat,
  enregistrerVente,
  entreesAchat,
  fichierALire,
  fichierArticles,
  historiqueProduit,
  invT,
  proposerArticles,
  rangerArticles,
  reconnaitreProduit,
  resultat,
  rienPourLeStock,
  saleDoc,
  sortirDuStock,
  stockAt,
  stockValue,
  totalArticles,
  totauxArticles,
  toutEcarter,
  ventesASortir,
} from '../src';
import { appliquer } from './appliquer';

// articles, noms et montants inventés
const JOUR = '2026-12-01';
const dossier = (plus: Partial<Dossier>): Dossier => ({ ...dossierVide(), ...plus });
const produit = (id: string, nom: string, plus: Partial<Produit> = {}): Produit => ({
  id,
  nom,
  ref: '',
  prixVente: 0,
  seuil: 0,
  stockInit: 0,
  coutInit: 0,
  ...plus,
});
const lecture = (L: [string, number, number, string?][], devise = ''): LectureArticles => ({
  moyen: 'texte',
  juste: true,
  devise,
  lignes: L.map(([designation, qte, montant, reference = '']) => ({
    designation,
    reference,
    qte,
    montant,
  })),
});
const importee = (id: string, ht: number, date = '2026-06-10'): Facture => ({
  id,
  ...saleDoc(
    {
      numero: 'FV-' + id,
      client: 'Client Exemple',
      date,
      ht,
      tva: ht * 0.2,
      ttc: ht * 1.2,
      fichier: { id: id + '.pdf', name: 'facture.pdf' },
    },
    JOUR,
  ),
});
const achat = (id: string, ht: number, plus: Partial<Achat> = {}): Achat => ({
  id,
  type: 'france',
  date: '2026-03-01',
  fournisseur: 'Fournisseur Inventé',
  ht,
  tva: 0,
  justif: { id: id + '.pdf', name: 'achat.pdf' },
  produits: [],
  ...plus,
});
let n = 0;
const nouvelId = (): string => 'neuf' + ++n;
const faire = (d: Dossier, r: ResultatSaisie): Dossier => {
  if (!r.ok) throw new Error(r.message);
  return appliquer(d, r.modifications);
};
const vente = (facture: Facture) => ({ genre: 'vente' as const, facture });
const recu = (a: Achat) => ({ genre: 'achat' as const, achat: a });
const resume = (L: readonly LigneArticle[]): unknown[] =>
  L.map((l) => [l.designation, l.qte, l.montant, l.choix, l.dejaVendu]);

describe('reconnaître un produit du stock', () => {
  const P = [
    produit('a', 'Sprinkler K80 pendant', { ref: 'SPK-80' }),
    produit('b', 'Sprinkler K115 pendant', { ref: 'SPK-115' }),
    produit('c', 'Vanne'),
  ];
  const qui = (designation: string, reference = ''): string | undefined =>
    reconnaitreProduit(P, { designation, reference })?.id;

  it('par sa référence, son nom ou tous ses mots', () => {
    expect(qui('Autre nom', 'spk 80')).toBe('a');
    expect(qui('SPRINKLER  K115 PENDANT')).toBe('b');
    expect(qui('Tête SPK-80 chromée')).toBe('a');
    expect(qui('Sprinkler pendant K80 chromé')).toBe('a');
  });

  it('au moindre doute, rien', () => {
    // un chiffre en plus : une autre variante
    expect(qui('Sprinkler K80 pendant 93°C')).toBeUndefined();
    expect(qui('Sprinkler pendant')).toBeUndefined();
    expect(qui('Vanne DN 50')).toBeUndefined();
    expect(qui('')).toBeUndefined();
  });
});

describe('articles d’une facture de vente importée', () => {
  const f = importee('1', 500);
  const lu = lecture([
    ['Sprinkler K80 pendant', 20, 240, 'SPK-80'],
    ['Vanne DN 50', 2, 200],
    ['Pose et mise en service', 1, 60],
  ]);

  it('la liste proposée : en stock, nouveau, déjà vendu, pas un article', () => {
    const d = dossier({
      factures: [f],
      produits: [produit('spk', 'Sprinkler K80 pendant', { stockInit: 50, coutInit: 5 })],
    });
    expect(articlesAVerifier(d).ventes).toEqual([f]);
    const { lignes } = proposerArticles(d, vente(f), lu);
    expect(resume(lignes)).toEqual([
      ['Sprinkler K80 pendant', '20', '240', 'spk', false],
      ['Vanne DN 50', '2', '200', NOUVEAU_PRODUIT, true],
      ['Pose et mise en service', '1', '60', PAS_UN_ARTICLE, false],
    ]);
    // pas assez de stock : la vente est notée, sans rien sortir
    const court = { ...d, produits: [produit('spk', 'Sprinkler K80 pendant', { stockInit: 19 })] };
    expect(proposerArticles(court, vente(f), lu).lignes[0]?.dejaVendu).toBe(true);
  });

  it('enregistrée : produits créés, stock à jour, total de la facture inchangé', () => {
    const d = dossier({
      factures: [f],
      produits: [produit('spk', 'Sprinkler K80 pendant', { stockInit: 50, coutInit: 5 })],
    });
    const avant = invT(f);
    const { lignes } = proposerArticles(d, vente(f), lu);
    lignes[1] = { ...(lignes[1] as LigneArticle), cout: '60' };
    // une seconde ligne du même article nouveau ne crée pas deux produits
    lignes.push({ ...lignes[1], qte: '1', montant: '0,00' });
    const r = rangerArticles(d, vente(f), lignes.slice(0, 3), nouvelId);
    expect(r).toMatchObject({
      message:
        'Articles vérifiés · 1 produit créé · 1 article sorti du stock · 1 vente notée sans toucher au stock',
    });
    const d2 = faire(d, r);
    expect(d2.factures).toHaveLength(1);
    expect(invT(d2.factures[0] as Facture)).toEqual(avant);
    expect(articlesAVerifier(d2).ventes).toEqual([]);
    const S = ecranStock(d2);
    const ligne = (nom: string) => S.lignes.find((l) => l.m.p.nom === nom);
    expect(ligne('Sprinkler K80 pendant')).toMatchObject({
      vendus: 20,
      sansCout: false,
      m: { stock: 30, marge: 140, val: 150 },
    });
    // la vanne déjà vendue : ses ventes et sa marge comptent, son stock reste à zéro
    expect(ligne('Vanne DN 50')).toMatchObject({
      vendus: 2,
      sansCout: false,
      m: { stock: 0, val: 0, marge: 80, qout: 0, p: { prixVente: 100, coutInit: 60 } },
    });
    expect(ecranStock(faire(d, rangerArticles(d, vente(f), lignes, nouvelId))).lignes).toHaveLength(
      2,
    );
  });

  it('un coût inconnu ne donne pas de fausse marge', () => {
    const d = dossier({ factures: [f] });
    const d2 = faire(
      d,
      rangerArticles(d, vente(f), proposerArticles(d, vente(f), lu).lignes, nouvelId),
    );
    const S = ecranStock(d2);
    expect([S.margeSure, S.sansCout]).toEqual([0, 2]);
    const spk = d2.produits.find((p) => p.ref === 'SPK-80') as Produit;
    expect(historiqueProduit(d2, spk.id)).toMatchObject({
      marge: null,
      ca: 240,
      vendus: 20,
      ventes: [{ qte: 20, pu: 12, marge: null, dejaVendu: true }],
    });
  });

  it('ce qui manque pour faire le total reste sur une ligne à part', () => {
    const d = dossier({ factures: [f] });
    const L = proposerArticles(d, vente(f), lecture([['Vanne', 3, 100]])).lignes;
    expect(totalArticles(L, 500)).toEqual({ total: 100, reste: 400 });
    const d2 = faire(d, rangerArticles(d, vente(f), L, nouvelId));
    const g = d2.factures[0] as Facture;
    expect(g.lignes).toMatchObject([
      { desc: 'Vanne', qte: 3 },
      { desc: RESTE_FACTURE, qte: 1, pu: 400, pid: null },
    ]);
    // le formulaire garde les totaux lus : le HT des lignes tombe juste
    const s = enregistrerVente(d2, g, {
      client: 'Client Exemple',
      clientAdr: '',
      clientTva: '',
      clientSiret: '',
      date: g.date as string,
      fin: '',
      taux: g.taux,
      lignes: g.lignes ?? [],
    });
    const d3 = faire(d2, s);
    expect(invT(d3.factures[0] as Facture)).toEqual(invT(f));
    expect(d3.factures[0]).toMatchObject({ articles: 'ranges', lignes: [{ dejaVendu: true }, {}] });
  });

  it('refuse un article sans nom ou sans quantité, et une liste vide', () => {
    const d = dossier({ factures: [f] });
    const L = proposerArticles(d, vente(f), lecture([['Vanne', 3, 100]])).lignes;
    const [l] = L as [LigneArticle];
    expect(rangerArticles(d, vente(f), [{ ...l, designation: ' ' }], nouvelId).ok).toBe(false);
    expect(rangerArticles(d, vente(f), [{ ...l, qte: '' }], nouvelId).ok).toBe(false);
    expect(rangerArticles(d, vente(f), [], nouvelId).ok).toBe(false);
  });

  it('la fois suivante, le même article est rangé pareil', () => {
    const g = importee('2', 240, '2026-07-01');
    const d = dossier({ factures: [f, g], produits: [produit('x', 'Tête standard')] });
    const L = proposerArticles(d, vente(f), lu).lignes.map((l, i) =>
      i === 0 ? { ...l, choix: 'x' } : i === 1 ? { ...l, choix: PAS_UN_ARTICLE } : l,
    );
    const d2 = faire(d, rangerArticles(d, vente(f), L, nouvelId));
    const suite = proposerArticles(
      d2,
      vente(d2.factures[1] as Facture),
      lecture([
        ['SPRINKLER K80 PENDANT', 1, 12],
        ['Vanne DN 50', 1, 100],
      ]),
    );
    expect(suite.lignes.map((l) => l.choix)).toEqual(['x', PAS_UN_ARTICLE]);
  });
});

describe('factures tapées dans le logiciel', () => {
  const f: Facture = {
    id: 'f',
    numero: 'F-1',
    client: 'Client Exemple',
    date: '2026-06-01',
    taux: 20,
    lignes: [
      { desc: 'Vanne DN 50', qte: 2, pu: 100, pid: null },
      { desc: 'Déplacement', qte: 1, pu: 50, pid: null },
    ],
  };

  it('ses lignes sont proposées sans rien relire, et ses montants ne changent pas', () => {
    const d = dossier({ factures: [f] });
    expect(articlesAVerifier(d).ventes).toEqual([f]);
    const L = proposerArticles(d, vente(f), null).lignes;
    expect(L.map((l) => l.choix)).toEqual([NOUVEAU_PRODUIT, PAS_UN_ARTICLE]);
    const d2 = faire(d, rangerArticles(d, vente(f), L, nouvelId));
    const g = d2.factures[0] as Facture;
    expect(g.lignes?.map((l) => [l.desc, l.qte, l.pu])).toEqual([
      ['Vanne DN 50', 2, 100],
      ['Déplacement', 1, 50],
    ]);
    // rouverte, la liste montre ce qui a été choisi
    expect(proposerArticles(d2, vente(g), null).lignes.map((l) => [l.choix, l.dejaVendu])).toEqual([
      [d2.produits[0]?.id, true],
      [PAS_UN_ARTICLE, false],
    ]);
  });

  it('une facture de services n’est pas proposée, une facture écartée non plus', () => {
    const s = { ...f, lignes: [{ desc: 'Pose de matériel', qte: 1, pu: 50, pid: null }] };
    expect(articlesAVerifier(dossier({ factures: [s] })).ventes).toEqual([]);
    const d = dossier({ factures: [f] });
    expect(articlesAVerifier(faire(d, rienPourLeStock(vente(f)))).ventes).toEqual([]);
    // importée d'un tableau CSV : il n'y a rien à lire
    const csv = { ...importee('3', 100), fichier: undefined };
    expect(articlesAVerifier(dossier({ factures: [csv] })).ventes).toEqual([]);
  });
});

describe('articles d’une facture d’achat', () => {
  const a = achat('a1', 1000);
  const lu = lecture([
    ['Sprinkler K80 pendant', 100, 600],
    ['Vanne DN 50', 5, 300],
    ['Frais de port', 1, 50],
    ['Perceuse', 1, 50],
  ]);

  it('entrées en stock : le port s’ajoute au coût, l’outillage en sort', () => {
    const d = dossier({ achats: [a], produits: [produit('spk', 'Sprinkler K80 pendant')] });
    expect(articlesAVerifier(d).achats).toEqual([a]);
    const L = proposerArticles(d, recu(a), lu).lignes;
    expect(L.map((l) => l.choix)).toEqual(['spk', NOUVEAU_PRODUIT, FRAIS_ACHAT, NOUVEAU_PRODUIT]);
    L[3] = { ...(L[3] as LigneArticle), choix: PAS_UN_ARTICLE };
    const r = rangerArticles(d, recu(a), L, nouvelId);
    expect(r).toMatchObject({
      message: 'Articles vérifiés · 1 produit créé · 2 articles entrés en stock',
    });
    const d2 = faire(d, r);
    // 1 000 € − 50 € de perceuse = 950 € répartis selon 600 et 300
    const M = stockAt(d2, JOUR);
    expect(M.spk?.cin).toBeCloseTo((950 * 600) / 900, 8);
    expect(stockValue(d2, JOUR)).toBe(950);
    expect(articlesAVerifier(d2).achats).toEqual([]);
    // modifié dans le formulaire, l'achat garde son article hors stock
    const b = d2.achats[0] as Achat;
    const d3 = faire(
      d2,
      enregistrerAchat(d, b, {
        type: 'france',
        date: b.date as string,
        fournisseur: 'Fournisseur Inventé',
        libelle: '',
        ht: 1000,
        tva: 0,
        produits: b.produits ?? [],
      }),
    );
    expect(stockValue(d3, JOUR)).toBe(950);
    expect(d3.achats[0]?.articles).toBe('ranges');
  });

  it('facture en dollars : les montants sont répartis sur le total en euros, douane en plus', () => {
    const imp = achat('i', 900, { type: 'import', droits: 90 });
    const d = dossier({ achats: [imp] });
    const usd = lecture(
      [
        ['Fire sprinkler head', 100, 750],
        ['Check valve', 10, 250],
      ],
      'USD',
    );
    const P = proposerArticles(d, recu(imp), usd);
    expect(P.note).toContain('USD');
    expect(P.lignes.map((l) => l.montant)).toEqual(['675', '225']);
    const d2 = faire(d, rangerArticles(d, recu(imp), P.lignes, nouvelId));
    expect(
      ecranStock(d2)
        .lignes.map((l) => l.m.val)
        .sort(),
    ).toEqual([247.5, 742.5]);
  });

  it('« Aucune ne concerne le stock » les écarte toutes d’un coup', () => {
    const d = dossier({ achats: [a], factures: [importee('1', 500)] });
    const docs = [recu(a), vente(d.factures[0] as Facture)];
    expect(
      docs.map((x) => [fichierALire(x), fichierArticles(x)?.id, totauxArticles(x).ht]),
    ).toEqual([
      [true, 'a1.pdf', 1000],
      [true, '1.pdf', 500],
    ]);
    const r = toutEcarter(docs);
    expect(r).toMatchObject({ message: '2 factures écartées du stock' });
    expect(articlesAVerifier(faire(d, r))).toEqual({ achats: [], ventes: [] });
  });

  it('« Rien pour le stock » défait un rangement', () => {
    const d = dossier({
      produits: [produit('p', 'Vanne')],
      achats: [achat('a', 100, { produits: [{ pid: 'p', qte: 10 }] })],
      factures: [{ id: 'f', lignes: [{ desc: 'Vanne', qte: 2, pu: 20, pid: 'p' }] }],
    });
    const un = faire(d, rienPourLeStock(vente(d.factures[0] as Facture)));
    expect(stockAt(un, JOUR).p?.stock).toBe(10);
    expect(un.factures[0]?.lignes).toEqual([{ desc: 'Vanne', qte: 2, pu: 20, pid: null }]);
    const deux = faire(un, rienPourLeStock(recu(un.achats[0] as Achat)));
    expect(stockAt(deux, JOUR).p?.stock).toBe(0);
  });

  it('rien pour le stock, et achats qui ne sont pas proposés', () => {
    const d = dossier({
      achats: [
        achat('repas', 20, { cat: 'repas' }),
        achat('frais', 20, { type: 'frais' }),
        achat('sans', 20, { justif: null }),
      ],
    });
    expect(articlesAVerifier(d).achats).toEqual([]);
    const e = dossier({ achats: [a] });
    const L = proposerArticles(e, recu(a), lecture([['Perceuse', 1, 1000]])).lignes;
    const d2 = faire(
      e,
      rangerArticles(e, recu(a), [{ ...(L[0] as LigneArticle), choix: PAS_UN_ARTICLE }], nouvelId),
    );
    expect(d2.achats[0]).toMatchObject({ produits: [], articles: 'aucun' });
  });
});

describe('ventes « déjà vendu » dont l’achat arrive ensuite', () => {
  const p = produit('p', 'Vanne DN 50');
  const f = (id: string, date: string, qte: number): Facture => ({
    id,
    date,
    taux: 0,
    articles: 'ranges',
    lignes: [{ desc: 'Vanne DN 50', qte, pu: 100, pid: 'p', dejaVendu: true }],
  });
  const entree = achat('a', 500, {
    date: '2026-03-01',
    produits: [{ pid: 'p', qte: 10, montant: 500 }],
  });

  it('propose de les sortir du stock, et retient la réponse', () => {
    const d = dossier({
      produits: [p],
      achats: [entree],
      factures: [
        f('avant', '2026-02-01', 1),
        f('apres', '2026-04-01', 4),
        f('gros', '2026-05-01', 12),
      ],
    });
    // vendue avant l'achat, ou plus que le stock : on n'y touche pas
    const [x] = ventesASortir(d);
    expect(x).toMatchObject({ qte: 4, ventes: [{ f: { id: 'apres' }, rang: 0 }] });
    const oui = faire(d, sortirDuStock(x!, true));
    expect(stockAt(oui, JOUR).p?.stock).toBe(6);
    expect(ventesASortir(oui)).toEqual([]);
    const non = faire(d, sortirDuStock(x!, false));
    expect(stockAt(non, JOUR).p?.stock).toBe(10);
    expect(ventesASortir(non)).toEqual([]);
    expect(historiqueProduit(non, 'p')).toMatchObject({
      vendus: 17,
      marge: 850,
      entrees: [{ qte: 10, unitaire: 50, cout: 500 }],
    });
  });

  it('le bilan ne compte que ce qui est vraiment en stock', () => {
    const d = dossier({ produits: [{ ...p, coutInit: 40 }], factures: [f('x', '2026-04-01', 4)] });
    expect(stockValue(d, '2026-12-31')).toBe(0);
    const sans = {
      ...d,
      factures: d.factures.map((x) => ({ ...x, lignes: [{ ...x.lignes![0], pid: null }] })),
    };
    expect(resultat(d, 2026)).toEqual(resultat(sans, 2026));
  });
});

it('la répartition du coût d’un achat est celle de la v1 quand rien n’est hors stock', () => {
  const a = achat('a', 100, {
    produits: [
      { pid: 'p', qte: 1 },
      { pid: 'q', qte: 3 },
      { pid: '', qte: 2 },
    ],
  });
  expect(entreesAchat(a, (pid) => ['p', 'q'].includes(pid))).toEqual([
    { pid: 'p', qte: 1, cout: 25 },
    { pid: 'q', qte: 3, cout: 75 },
  ]);
});
