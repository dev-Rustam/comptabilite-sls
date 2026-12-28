import { describe, expect, it } from 'vitest';
import {
  type CleControle,
  type Dossier,
  type ElementControle,
  type Modification,
  type ResultatSaisie,
  EXPLICATIONS,
  checks,
  controlesDetailles,
  dossierVide,
  doublonSupprimable,
  elementsControle,
  encaissementsPossibles,
  paiementsPossiblesAchat,
  proposerEncaissements,
  proposerPaiementsAchat,
  relierEncaissements,
  relierPaiementsAchat,
  supprimerDoublon,
} from '../src';

const JOUR = '2026-12-01';
/** Les espaces insécables des montants, remplacées pour comparer. */
const net = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/[\u00a0\u202f]/g, ' ')) as T;
const dossier = (plus: Partial<Dossier>): Dossier => ({ ...dossierVide(), ...plus });

/** Applique les modifications au dossier, comme l'API. */
function appliquer(d: Dossier, L: readonly Modification[]): Dossier {
  const D = structuredClone(d) as unknown as Record<string, { id: string }[]>;
  for (const m of L) {
    if (m.op === 'modifier')
      D[m.collection] = (D[m.collection] ?? []).map((x) =>
        x.id === m.id ? { ...x, ...m.donnees } : x,
      );
    else if (m.op === 'supprimer')
      D[m.collection] = (D[m.collection] ?? []).filter((x) => x.id !== m.id);
    else throw new Error(m.op);
  }
  return D as unknown as Dossier;
}
const accepte = (R: ResultatSaisie): { modifications: Modification[]; message: string } => {
  if (!R.ok) throw new Error(R.message);
  return { ...R, message: net(R.message) };
};
const elements = (d: Dossier, cle: CleControle): ElementControle[] => {
  const c = controlesDetailles(d, 2026, JOUR).C.find((x) => x.cle === cle);
  return c ? net(elementsControle(d, c, JOUR)) : [];
};
const facture = (id: string, plus: object = {}) => ({
  id,
  numero: 'F-' + id,
  client: 'Menuiserie Exemple',
  date: '2026-09-01',
  echeance: '2026-10-01',
  lignes: [{ desc: 'Pose', qte: 1, pu: 100 }],
  ...plus,
});
const achat = (id: string, plus: object = {}) => ({
  id,
  type: 'france',
  fournisseur: 'Bois Inventés',
  date: '2026-09-10',
  ht: 100,
  tva: 20,
  ...plus,
});
const ligne = (id: string, montant: number, plus: object = {}) => ({
  id,
  date: '2026-09-20',
  libelle: 'PRLV ' + id,
  montant,
  ...plus,
});

describe('ce qui ne concorde pas, élément par élément', () => {
  const d = dossier({
    factures: [
      facture('payee', { payee: true, datePaiement: '2026-09-15' }),
      facture('retard'),
      facture('g1', { payee: true }),
      facture('g2', { payee: true }),
    ],
    achats: [achat('impaye'), achat('tva', { tva: 25, justif: { id: 'f1' }, date: '2026-11-20' })],
    pieces: [
      {
        id: 'orph',
        status: 'lue',
        fournisseur: 'Colle SA',
        numero: 'C1',
        ttc: 36,
        date: '2026-09-02',
      },
      { id: 'saisir', status: 'a_saisir', name: 'photo.jpg', err: 'Montant non trouvé' },
      { id: 'dou1', status: 'lue', fournisseur: 'Vis & Co', numero: 'V9', ttc: 12, bankId: 'vis' },
      { id: 'dou2', status: 'lue', fournisseur: 'Vis & Co', numero: 'V9', ttc: 12, sens: 'vente' },
      {
        id: 'perso',
        status: 'lue',
        fournisseur: 'Parking Inventé',
        ttc: 8,
        date: '2026-09-04',
        depot: {
          qui: { genre: 'salarie', id: 's1', nom: 'Dupont Marie' },
          moyen: 'perso',
          ttc: 8,
        },
      },
    ],
    banque: [
      ligne('petite', -10),
      ligne('grosse', -500),
      ligne('vis', -12, { justif: { id: 'x' }, lien: { type: 'other', id: '6063' } }),
      ligne('d1', -45.9, { libelle: 'CB CAFE', lien: { type: 'other', id: 'frais' } }),
      ligne('d2', -45.9, { libelle: 'CB CAFE', lien: { type: 'other', id: 'frais' } }),
      ligne('groupe', 240, { lien: { type: 'inv', id: 'g1', ids: ['g1', 'g2'] } }),
    ],
    paie: [{ id: 'b1', mois: '2026-09', salarie: 'Dupont Marie', brut: 1000, net: 800 }],
  });

  it('garde exactement les nombres et les textes de `checks`', () => {
    const { C } = controlesDetailles(d, 2026, JOUR);
    expect(C.map(({ lvl, txt, go, n }) => ({ lvl, txt, go, n }))).toEqual(checks(d, 2026, JOUR).C);
    // chaque contrôle compte ses éléments (pour les doublons : les groupes)
    for (const c of C) {
      expect(EXPLICATIONS[c.cle].faire).not.toBe('');
      expect(elementsControle(d, c, JOUR)).toHaveLength(c.ids.length);
      if (c.cle !== 'paiements-doubles' && c.cle !== 'pieces-doubles')
        expect(c.ids).toHaveLength(c.n);
    }
    expect(new Set(C.map((c) => c.cle)).size).toBe(C.length);
    // les treize contrôles sont tous dans ce jeu d'essai
    expect(C.map((c) => c.cle).sort()).toEqual(Object.keys(EXPLICATIONS).sort());
  });

  it('montre chaque élément avec ce qu’il faut pour le reconnaître', () => {
    expect(elements(d, 'sans-facture').map((e) => [e.titre, e.montant])).toEqual([
      ['PRLV grosse', '-500,00 €'],
      ['PRLV petite', '-10,00 €'],
    ]);
    expect(elements(d, 'retards')).toEqual([
      {
        id: 'retard',
        collection: 'factures',
        date: '01/09/2026',
        titre: 'Menuiserie Exemple',
        detail: 'Facture F-retard · échéance 01/10/2026, 61 jours de retard',
        montant: '120,00 €',
        groupe: '',
      },
    ]);
    expect(elements(d, 'tva')[0]?.detail).toBe('25,00 € de TVA pour 100,00 € HT');
    expect(elements(d, 'a-saisir')[0]).toMatchObject({
      titre: 'photo.jpg',
      detail: 'Montant non trouvé',
      montant: '',
    });
    expect(elements(d, 'salaires')[0]).toMatchObject({ date: '09/2026', titre: 'Dupont Marie' });
    expect(elements(d, 'pieces-doubles').map((e) => [e.id, e.detail])).toEqual([
      ['dou1', 'n° V9 · reliée au paiement du 20/09/2026'],
      ['dou2', 'n° V9 · sans paiement'],
    ]);
  });

  it('dit qu’une facture payée avec une autre par un seul virement est en règle', () => {
    // (la v1 la compte quand même : son nombre est gardé)
    expect(elements(d, 'ventes-sans-encaissement').map((e) => [e.id, e.detail])).toEqual([
      ['payee', 'Facture F-payee · marquée payée le 15/09/2026'],
      ['g2', 'Facture F-g2 · déjà payée par le virement du 20/09/2026'],
    ]);
  });

  it('supprime une opération importée deux fois, jamais un vrai paiement', () => {
    const [d1, d2] = elements(d, 'paiements-doubles').map((e) =>
      d.banque.find((b) => b.id === e.id),
    );
    if (!d1 || !d2) throw new Error('doublons');
    const apres = appliquer(d, accepte(supprimerDoublon(d, d2)).modifications);
    expect(apres.banque).toHaveLength(d.banque.length - 1);
    expect(elements(apres, 'paiements-doubles')).toEqual([]);
    // Qonto donne un identifiant à chaque opération ; une ligne reliée est celle à garder
    for (const plus of [
      { qontoId: 'q1' },
      { justif: { id: 'x' } },
      { lien: { type: 'buy' as const, id: 'impaye' } },
    ])
      expect(doublonSupprimable(d, { ...d1, ...plus })).toBe(false);
    const virement = { ...d, paie: [{ id: 'b1', virements: ['d1'] }] };
    expect(supprimerDoublon(virement, d1).ok).toBe(false);
  });
});

describe('relier des paiements à un achat', () => {
  const a = achat('a1');
  const d = dossier({
    achats: [a, achat('autre')],
    banque: [
      ligne('exact', -120),
      ligne('presque', -119.97),
      ligne('acompte', -50, { libelle: 'VIR BOIS INVENTES ACOMPTE' }),
      ligne('solde', -70, { libelle: 'VIR BOIS INVENTES SOLDE', date: '2026-10-05' }),
      ligne('sans-rapport', -70),
      ligne('ancien', -120, { date: '2025-01-05' }),
      ligne('pris', -120, { lien: { type: 'buy', id: 'autre' } }),
      ligne('recette', 120),
    ],
  });

  it('propose le même montant d’abord, puis ce qui porte le nom du fournisseur', () => {
    expect(net(proposerPaiementsAchat(d, a).map((p) => [p.b.id, p.raisons]))).toEqual([
      ['exact', ['même montant']],
      ['solde', ['nom du fournisseur']],
      ['acompte', ['nom du fournisseur']],
      ['presque', ['à 0,03 € près']],
    ]);
    expect(paiementsPossiblesAchat(d, a).map((b) => b.id)).not.toContain('pris');
    expect(paiementsPossiblesAchat(d, a).map((b) => b.id)).not.toContain('recette');
  });

  it('relie plusieurs paiements, dit l’écart, et se défait', () => {
    const deux = accepte(relierPaiementsAchat(d, a, ['acompte', 'solde']));
    expect(deux.message).toBe("Paiements reliés à l'achat");
    const apres = appliquer(d, deux.modifications);
    expect(elements(apres, 'achats-impayes')).toEqual([]);
    expect(accepte(relierPaiementsAchat(d, a, ['presque'])).message).toBe(
      "Paiement relié à l'achat · il manque 0,03 €",
    );
    const defait = accepte(relierPaiementsAchat(apres, a, []));
    expect(defait.message).toBe('Lien retiré');
    expect(appliquer(apres, defait.modifications).banque.map((b) => b.lien ?? null)).toEqual(
      d.banque.map((b) => b.lien ?? null),
    );
    expect(relierPaiementsAchat(d, a, ['pris']).ok).toBe(false);
  });
});

describe('relier des encaissements à une facture de vente', () => {
  const f = facture('v1');
  const d = dossier({
    factures: [f, facture('v2'), facture('v3')],
    banque: [
      ligne('acompte', 40, { libelle: 'VIR MENUISERIE EXEMPLE' }),
      ligne('solde', 80, { libelle: 'VIR MENUISERIE EXEMPLE', date: '2026-10-12' }),
      ligne('exact', 120),
      ligne('groupe', 240, { lien: { type: 'inv', id: 'v2', ids: ['v2', 'v3'] } }),
      ligne('depense', -120),
    ],
  });

  it('un acompte ne solde pas la facture ; le total la rend payée à la dernière date', () => {
    const acompte = accepte(relierEncaissements(d, f, ['acompte']));
    expect(acompte.message).toBe('Paiement relié à la facture · il reste 80,00 € à payer');
    expect(appliquer(d, acompte.modifications).factures[0]?.payee).toBe(false);
    const total = accepte(relierEncaissements(d, f, ['acompte', 'solde']));
    expect(appliquer(d, total.modifications).factures[0]).toMatchObject({
      payee: true,
      datePaiement: '2026-10-12',
    });
    // l'écart accepté est celui de la v1 : 0,2 % (ici 0,24 €), 1 € au plus
    const recue = (montant: number): boolean | undefined => {
      const D = { ...d, banque: [ligne('b', montant)] };
      return appliquer(D, accepte(relierEncaissements(D, f, ['b'])).modifications).factures[0]
        ?.payee;
    };
    expect([recue(119.8), recue(119.7), recue(125)]).toEqual([true, false, true]);
    expect(proposerEncaissements(d, f)[0]?.b.id).toBe('exact');
    expect(encaissementsPossibles(d, f).map((b) => b.id)).not.toContain('groupe');
    expect(relierEncaissements(d, f, ['groupe']).ok).toBe(false);
  });

  it('retirer un virement groupé d’une facture le laisse aux autres', () => {
    const v2 = d.factures[1];
    if (!v2) throw new Error('v2');
    const apres = appliquer(d, accepte(relierEncaissements(d, v2, [])).modifications);
    expect(apres.banque.find((b) => b.id === 'groupe')?.lien).toEqual({
      type: 'inv',
      id: 'v3',
      ids: ['v3'],
    });
    expect(apres.factures[1]).toMatchObject({ payee: false, datePaiement: '' });
  });
});
