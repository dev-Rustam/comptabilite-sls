import { describe, expect, it } from 'vitest';
import {
  type Dossier,
  type LigneBanque,
  type Modification,
  type Piece,
  type ResultatSaisie,
  LU_PAR,
  apresDepot,
  apresRelecture,
  dossierVide,
  enregistrerPiece,
  entries,
  etiquetteReglement,
  groupePropose,
  matchBank,
  paiementsMultiples,
  proposerPaiementsPiece,
  r2,
  reglementAchat,
  reglementPiece,
  relierPaiementsPiece,
  relierPaiementsSignales,
  relierPlusieursPaiements,
  retirerPiece,
  supprimerAchat,
  tvaQ,
} from '../src';

/** Les espaces insécables des montants, remplacées pour comparer. */
const net = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/[\u00a0\u202f]/g, ' ')) as T;

/** Applique les modifications au dossier, comme l'API. */
function appliquer(d: Dossier, L: readonly Modification[]): Dossier {
  const D = structuredClone(d) as unknown as Record<string, { id: string }[]>;
  for (const m of L) {
    if (m.op === 'regler' || m.op === 'ajouter') throw new Error(m.op);
    const F = D[m.collection] ?? [];
    if (m.op === 'modifier') {
      if (!F.some((x) => x.id === m.id)) throw new Error('fiche absente : ' + m.id);
      D[m.collection] = F.map((x) => (x.id === m.id ? { ...x, ...m.donnees } : x));
    } else {
      D[m.collection] = F.filter((x) => x.id !== m.id);
      if (m.op === 'remplacer') D[m.collection]?.push({ ...m.donnees, id: m.id });
    }
  }
  return D as unknown as Dossier;
}
const ok = (R: ResultatSaisie): { modifications: Modification[]; message: string } => {
  if (!R.ok) throw new Error(R.message);
  return { modifications: R.modifications, message: net(R.message ?? '') };
};

const ligne = (id: string, montant: number, date: string, plus: object = {}): LigneBanque => ({
  id,
  date,
  libelle: 'PRLV SEPA BOIS INVENTES',
  montant: -montant,
  ...plus,
});
/** Une facture de 100,03 € TTC, dont 16,67 € de TVA. */
const FACTURE: Piece = {
  id: 'p1',
  fileId: 'f1',
  name: 'bois.pdf',
  status: 'lue',
  sens: 'achat',
  fournisseur: 'Bois Inventés',
  numero: 'B-12',
  date: '2026-05-10',
  ht: 83.36,
  tva: 16.67,
  ttc: 100.03,
  par: LU_PAR.pdf,
};
const dossier = (banque: LigneBanque[], pieces: Piece[] = [FACTURE]): Dossier => ({
  ...dossierVide(),
  banque,
  pieces,
});
const DEUX = [ligne('b1', 60, '2026-05-12'), ligne('b2', 40.03, '2026-06-12')];

describe('retrouver les paiements d’une facture payée en plusieurs fois', () => {
  it('les relie seulement si le total est exact et sans doute possible', () => {
    const ids = (L: LigneBanque[], p = FACTURE): string[] | undefined =>
      paiementsMultiples(dossier(L, [p]), p)?.map((b) => b.id);
    expect(ids(DEUX)).toEqual(['b1', 'b2']);
    // trois centimes de moins : proposé, jamais relié tout seul
    expect(ids([DEUX[0]!, ligne('b2', 40, '2026-06-12')])).toBeUndefined();
    // un autre fournisseur, trop vieux, déjà avec une facture, ventilé à la main
    expect(ids([DEUX[0]!, ligne('b2', 40.03, '2026-06-12', { libelle: 'CB AUTRE' })])).toBe(
      undefined,
    );
    expect(ids([DEUX[0]!, ligne('b2', 40.03, '2027-01-12')])).toBeUndefined();
    expect(ids([DEUX[0]!, { ...DEUX[1]!, justif: { id: 'x' } }])).toBeUndefined();
    expect(
      ids([
        DEUX[0]!,
        {
          ...DEUX[1]!,
          lien: { type: 'other', id: '6063' },
          ventilation: [
            { compte: '6063', ht: 20 },
            { compte: '6064', ht: 20.03 },
          ],
        },
      ]),
    ).toBeUndefined();
    // deux groupes possibles : le doute
    expect(ids([...DEUX, ligne('b3', 40.03, '2026-07-12')])).toBeUndefined();
    // un paiement du bon montant existe : c'est lui que le rapprochement regarde
    expect(ids([...DEUX, ligne('b3', 100.03, '2026-05-11')])).toBeUndefined();
    // une facture de vente, un avoir, un montant inconnu
    for (const plus of [{ sens: 'vente' }, { sens: 'avoir' }, { ttc: null }])
      expect(ids(DEUX, { ...FACTURE, ...plus })).toBeUndefined();
  });

  it('compte la charge et la TVA une seule fois, d’après la facture', () => {
    const d = dossier(DEUX.map((b) => ({ ...b, lien: { type: 'other', id: '6063' } })));
    const R = relierPlusieursPaiements(d);
    expect(R.reliees).toBe(1);
    const D = appliquer(d, R.modifications);
    expect(D.achats).toHaveLength(1);
    expect(D.pieces[0]).toMatchObject({ bankId: 'b1', achatId: D.achats[0]?.id, ttc: 100.03 });
    for (const b of D.banque) {
      expect(b.lien).toEqual({ type: 'buy', id: D.achats[0]?.id });
      expect(b.justif).toEqual({ id: 'f1', name: 'bois.pdf', pieceId: 'p1' });
    }
    // le compte déjà choisi pour les deux paiements est gardé
    const E = entries(D, () => true);
    const solde = (compte: string): number =>
      r2(E.filter((e) => e.c.startsWith(compte)).reduce((s, e) => s + e.de - e.cr, 0));
    expect(solde('6063')).toBe(83.36);
    expect(solde('44566')).toBe(16.67);
    expect(solde('401')).toBe(0);
    expect(solde('512')).toBe(-100.03);
    expect(tvaQ(D, 2026, 0).ded).toBe(16.67);
    // au passage suivant, rien ne bouge
    expect(relierPlusieursPaiements(D)).toEqual({ modifications: [], reliees: 0 });
  });

  it('relie le paiement suivant quand il solde ce qui manquait', () => {
    const d = dossier([DEUX[0]!]);
    const R = ok(relierPaiementsPiece(d, FACTURE, ['b1']));
    expect(R.message).toBe('Paiement relié à la facture · il manque 40,03 €');
    const D = appliquer(d, R.modifications);
    expect(net(etiquetteReglement(reglementPiece(D, D.pieces[0]!)))).toEqual({
      niveau: 'alerte',
      texte: 'Payé en partie · il manque 40,03 €',
    });
    expect(relierPlusieursPaiements(D).reliees).toBe(0);
    D.banque.push(DEUX[1]!);
    const S = relierPlusieursPaiements(D);
    expect(S.reliees).toBe(1);
    const F = appliquer(D, S.modifications);
    expect(reglementAchat(F, F.achats[0]!)).toMatchObject({ ecart: 0, total: 100.03 });
    expect(etiquetteReglement(reglementPiece(F, F.pieces[0]!))).toEqual({
      niveau: 'ok',
      texte: 'Payé en 2 fois',
    });
  });
});

describe('à la lecture d’une facture', () => {
  const { id, fileId, name, ...lue } = FACTURE;
  const vide: Piece = { id, fileId, name, status: 'a_lire' };
  const lecture = lue as Parameters<typeof apresDepot>[2];

  it('déposée : ses deux paiements sont reliés', () => {
    const d = dossier(DEUX, [vide]);
    const R = apresDepot(d, vide, lecture);
    expect(R.rattachee).toBe(true);
    expect(
      reglementPiece(appliquer(d, R.modifications), { ...FACTURE, achatId: 'ap1' }),
    ).toMatchObject({ ecart: 0, lignes: [{ id: 'b1' }, { id: 'b2' }] });
    const relu = ok(apresRelecture(d, vide, lecture));
    expect(relu.message).toBe('Document relu · Paiements reliés à la facture');
  });

  it('jointe depuis un de ses paiements : les autres suivent, ou l’écart est dit', () => {
    const d = dossier(DEUX, [vide]);
    const D = appliquer(d, apresDepot(d, vide, lecture, 'b2').modifications);
    expect(reglementPiece(D, D.pieces[0]!).lignes.map((b) => b.id)).toEqual(['b1', 'b2']);
    const seul = dossier([DEUX[0]!], [vide]);
    const S = appliquer(seul, apresDepot(seul, vide, lecture, 'b1').modifications);
    expect(S.pieces[0]?.ttc).toBe(100.03);
    expect(reglementPiece(S, S.pieces[0]!).ecart).toBe(40.03);
    // une photo mal lue : comme en v1, le montant payé fait foi
    const photo = { ...lecture, par: LU_PAR.photo };
    const P = appliquer(seul, apresDepot(seul, vide, photo, 'b1').modifications);
    expect(P.pieces[0]).toMatchObject({ ttc: 60, bankId: 'b1' });
    expect(P.achats).toEqual([]);
    // à trois centimes près aussi
    const presque = dossier([ligne('b1', 100, '2026-05-12')], [vide]);
    const Q = appliquer(presque, apresDepot(presque, vide, lecture, 'b1').modifications);
    expect(Q.pieces[0]).toMatchObject({ ttc: 100, bankId: 'b1' });
  });

  it('corrigée à la main : le total tapé retrouve les deux paiements', () => {
    const d = dossier(DEUX, [{ ...vide, status: 'a_saisir' }]);
    const R = ok(
      enregistrerPiece(d, d.pieces[0]!, {
        fournisseur: 'Bois Inventés',
        numero: 'B-12',
        date: '2026-05-10',
        categorie: '',
        ht: '83,36',
        tva: '16,67',
        ttc: '100,03',
        sens: 'achat',
      }),
    );
    expect(R.message).toBe('Paiements reliés à la facture');
  });
});

describe('relier à la main', () => {
  it('propose les paiements du fournisseur, et le groupe le plus proche du total', () => {
    const L = [DEUX[0]!, ligne('b2', 40, '2026-06-12'), ligne('b3', 12, '2026-06-20')];
    const P = proposerPaiementsPiece(dossier(L), FACTURE);
    expect(P.map((x) => x.b.id)).toEqual(['b3', 'b2', 'b1']);
    expect(
      groupePropose(P, 100.03)
        ?.map((b) => b.id)
        .sort(),
    ).toEqual(['b1', 'b2']);
    expect(groupePropose(P, 500)).toBeNull();
  });

  it('un seul paiement du bon montant reste rattaché comme en v1', () => {
    const d = dossier([ligne('b1', 100.03, '2026-05-12')]);
    const D = appliquer(d, ok(relierPaiementsPiece(d, FACTURE, ['b1'])).modifications);
    expect(D.achats).toEqual([]);
    expect(D.pieces[0]).toMatchObject({ bankId: 'b1', ttc: 100.03 });
    const S = appliquer(D, ok(relierPaiementsPiece(D, D.pieces[0]!, [])).modifications);
    expect(S.pieces[0]?.bankId).toBeNull();
    expect(S.banque[0]?.justif).toBeNull();
  });

  it('enlever un paiement, retirer le document ou supprimer l’achat ne laisse rien derrière', () => {
    const d = dossier(DEUX);
    const D = appliquer(d, ok(relierPaiementsPiece(d, FACTURE, ['b1', 'b2'])).modifications);
    const p = D.pieces[0]!;
    const un = appliquer(D, ok(relierPaiementsPiece(D, p, ['b2'])).modifications);
    expect(un.banque[0]).toMatchObject({ lien: null, justif: null });
    expect(un.pieces[0]?.bankId).toBe('b2');
    const sans = appliquer(D, ok(retirerPiece(D, p)).modifications);
    expect(sans.banque.map((b) => b.justif)).toEqual([null, null]);
    const efface = appliquer(D, ok(supprimerAchat(D, D.achats[0]!)).modifications);
    // l'achat s'en va partout, les paiements restent en banque, à reclasser
    expect(efface.achats).toEqual([]);
    expect(efface.pieces).toEqual([]);
    expect(efface.banque.map((b) => [b.lien, b.justif])).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it('refuse un paiement qui paie déjà autre chose', () => {
    const d = dossier([ligne('b1', 60, '2026-05-12', { lien: { type: 'buy', id: 'autre' } })]);
    expect(relierPaiementsPiece(d, FACTURE, ['b1']).ok).toBe(false);
    const e = dossier([DEUX[0]!], [FACTURE, { ...FACTURE, id: 'p2', bankId: 'b1' }]);
    expect(relierPaiementsPiece(e, FACTURE, ['b1']).ok).toBe(false);
  });
});

describe('un paiement décoché à la main', () => {
  const D = appliquer(
    dossier([ligne('b1', 60, '2026-05-12'), ligne('b2', 40.03, '2026-05-28')]),
    relierPlusieursPaiements(
      dossier([ligne('b1', 60, '2026-05-12'), ligne('b2', 40.03, '2026-05-28')]),
    ).modifications,
  );
  const facture = (d: Dossier): Piece => d.pieces[0] as Piece;
  const relier = (d: Dossier, ids: string[]): Dossier =>
    appliquer(d, ok(relierPaiementsPiece(d, facture(d), ids)).modifications);

  it('ne revient pas tout seul, et revient si tu le recoches', () => {
    expect(reglementPiece(D, facture(D)).lignes.map((b) => b.id)).toEqual(['b1', 'b2']);
    const sans = relier(D, ['b1']);
    expect(sans.banque.find((b) => b.id === 'b2')).toMatchObject({ lien: null, justif: null });
    expect(facture(sans).ecartes).toEqual(['b2']);
    expect(relierPlusieursPaiements(sans)).toEqual({ modifications: [], reliees: 0 });
    // ni par la banque, qui le dit pourtant rattaché
    expect(relierPaiementsSignales(sans, facture(sans), ['b1', 'b2'])).toBeNull();
    // un autre paiement du même montant peut, lui, solder la facture
    const autre = { ...sans, banque: [...sans.banque, ligne('b3', 40.03, '2026-06-02')] };
    expect(relierPlusieursPaiements(autre).reliees).toBe(1);

    const encore = relier(sans, ['b1', 'b2']);
    expect(facture(encore).ecartes).toEqual([]);
    expect(encore.achats[0]?.ecartes).toEqual([]);
    expect(reglementPiece(encore, facture(encore)).ecart).toBe(0);
  });

  it('même s’il est le seul, au montant exact', () => {
    const d = dossier([ligne('b1', 100.03, '2026-05-12')]);
    expect(matchBank(d, facture(d))?.id).toBe('b1');
    const sans = relier(relier(d, ['b1']), []);
    expect(facture(sans)).toMatchObject({ bankId: null, ecartes: ['b1'] });
    expect(matchBank(sans, facture(sans))).toBeNull();
    expect(proposerPaiementsPiece(sans, facture(sans)).map((x) => x.b.id)).toEqual(['b1']);
  });
});
