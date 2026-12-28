import { describe, expect, it } from 'vitest';
import {
  type Achat,
  type CompteFrais,
  type Dossier,
  type LigneBanque,
  type Personne,
  type Piece,
  type ResultatSaisie,
  type SaisieNote,
  annulerNote,
  auNomDeLaSociete,
  bilanData,
  bankJustified,
  comptesFrais,
  controlesDetailles,
  dossierVide,
  enregistrerAchat,
  enregistrerNote,
  entries,
  etatReglementAchat,
  justifResume,
  matchBankTous,
  montantsNote,
  needsJustif,
  noteDepuis,
  personnesEntreprise,
  proposerRemboursementsFrais,
  relierRemboursementsFrais,
  resultat,
  totalFrais,
  tvaMonth,
} from '../src';
import { appliquer } from './appliquer';

// personnes, commerces et montants inventés
const JOUR = '2026-06-30';
const dossier = (plus: Partial<Dossier> = {}): Dossier => ({
  ...dossierVide(),
  cfg: {
    nom: 'Exemple Robinetterie SARL',
    siret: '123 456 789 00012',
    dirigeant: 'Paul Lenoir, Gérant',
  },
  salaries: [
    { id: 's2', nom: 'Zoé Petit' },
    { id: 's1', nom: 'Karim Blanc' },
  ],
  fiscal: {
    associes: [
      { cle: 'a1', genre: 'personne', prenom: 'Marie', nom: 'Martin', parts: 60 },
      { cle: 'a2', genre: 'societe', nom: 'Holding Exemple', forme: 'SAS', parts: 40 },
    ],
  },
  ...plus,
});
const karim: Personne = { genre: 'salarie', id: 's1', nom: 'Karim Blanc' };
const marie: Personne = { genre: 'associe', id: 'a1', nom: 'Marie Martin' };
const paul: Personne = { genre: 'dirigeant', id: '', nom: 'Paul Lenoir' };
const piece: Piece = {
  id: 'p1',
  status: 'lue',
  sens: 'achat',
  name: 'restaurant.pdf',
  fileId: 'f1',
  fournisseur: 'Brasserie du Port',
  numero: 'R-12',
  date: '2026-04-10',
  categorie: '',
  ht: 50,
  tva: 5,
  ttc: 55,
  texte: 'brasserie du port r-12 client exemple robinetterie sarl total 55,00',
};
const saisie = (plus: Partial<SaisieNote> = {}): SaisieNote => ({
  personne: karim,
  date: '2026-04-10',
  fournisseur: 'Brasserie du Port',
  libelle: 'Repas client',
  compte: '6256',
  ttc: '55',
  tva: '5',
  auNom: true,
  ...plus,
});
const ligne = (id: string, date: string, montant: number, libelle: string): LigneBanque => ({
  id,
  date,
  montant,
  libelle,
});
let n = 0;
const id = (): string => 'note' + ++n;
const faire = (d: Dossier, r: ResultatSaisie): Dossier => {
  if (!r.ok) throw new Error(r.message);
  return appliquer(d, r.modifications);
};
const noter = (d: Dossier, s: Partial<SaisieNote> = {}, p: Piece | null = null): Dossier =>
  faire(d, enregistrerNote(d, { p }, saisie(s), id));
const ecritures = (d: Dossier) =>
  entries(d, () => true).map((e) => [e.j, e.c, e.de, e.cr, e.aux] as const);
const controle = (d: Dossier, cle: string) =>
  controlesDetailles(d, 2026, JOUR).C.find((c) => c.cle === cle);

describe('les personnes de l’entreprise', () => {
  it('propose les salariés, le gérant et les associés par leur nom', () => {
    expect(personnesEntreprise(dossier())).toEqual([
      { titre: 'Salariés', personnes: [karim, { genre: 'salarie', id: 's2', nom: 'Zoé Petit' }] },
      { titre: 'Gérant', personnes: [paul] },
      { titre: 'Associé', personnes: [marie] },
    ]);
  });
  it('ne montre qu’une fois un gérant associé, même écrit nom d’abord', () => {
    const d = dossier({ cfg: { dirigeant: 'MARTIN Marie, Présidente' }, salaries: [] });
    expect(personnesEntreprise(d)).toEqual([{ titre: 'Associé', personnes: [marie] }]);
  });
  it('reste vide si personne n’est connu', () => {
    expect(personnesEntreprise(dossierVide())).toEqual([]);
  });
});

describe('créer une note depuis une facture reçue', () => {
  const d = dossier({ pieces: [piece] });

  it('reprend la facture, et voit si elle est au nom de la société', () => {
    expect(noteDepuis(d, piece, JOUR)).toMatchObject({
      personne: null,
      date: '2026-04-10',
      fournisseur: 'Brasserie du Port',
      ttc: 55,
      tva: 5,
      auNom: true,
    });
    const autre = (texte: string): boolean => auNomDeLaSociete(d, { ...piece, texte });
    expect(autre('Client : Karim Blanc')).toBe(false);
    expect(autre('SIREN 123456789')).toBe(true);
    expect(autre('')).toBe(false);
    expect(auNomDeLaSociete(dossierVide(), piece)).toBe(false);
  });

  it('sans facture au nom de la société, tout est compté TTC', () => {
    expect(montantsNote({ ttc: '55', tva: '5', auNom: true })).toEqual({ ttc: 55, tva: 5, ht: 50 });
    expect(montantsNote({ ttc: '55', tva: '5', auNom: false })).toEqual({
      ttc: 55,
      tva: 0,
      ht: 55,
    });
  });

  it.each([
    ['un salarié', karim, '4286'],
    ['un associé', marie, '455'],
    ['un gérant non associé', paul, '468'],
  ] as const)('note ce qui est dû à %s dans son compte', (_nom, personne, compte) => {
    const f = noter(d, { personne }, piece);
    expect(ecritures(f)).toEqual([
      ['HA', '6256', 50, 0, ''],
      ['HA', '44566', 5, 0, ''],
      ['HA', compte, 0, 55, personne.nom],
    ]);
    expect(f.achats[0]).toMatchObject({ justif: { id: 'f1' }, avance: personne });
    expect(f.pieces[0]?.achatId).toBe(f.achats[0]?.id);
    expect(tvaMonth(f, 2026, 4).ded).toBe(5);
    expect(resultat(f, 2026).net).toBeLessThan(0);
    const B = bilanData(f, 2026);
    expect(B?.ecart).toBe(0);
  });

  it('la facture n’est plus « sans paiement », et rien ne la relie à la banque', () => {
    expect(controle(d, 'sans-paiement')?.n).toBe(1);
    const f = noter(
      { ...d, banque: [ligne('b1', '2026-04-10', -55, 'CB BRASSERIE DU PORT')] },
      {},
      piece,
    );
    expect(controle(f, 'sans-paiement')).toBeUndefined();
    expect(controle(f, 'achats-impayes')).toBeUndefined();
    expect(matchBankTous(f, f.pieces[0] as Piece)).toBeNull();
    expect(etatReglementAchat(f, f.achats[0] as Achat)?.texte).toBe('Note de frais · Karim Blanc');
  });

  it('refuse une note incomplète, ou une facture payée par la société', () => {
    const refus = (s: Partial<SaisieNote>, p = piece): string => {
      const r = enregistrerNote(d, { p }, saisie(s), id);
      return r.ok ? '' : r.message;
    };
    expect(refus({ personne: null })).toContain('Choisis la personne');
    expect(refus({ personne: { ...paul, genre: 'autre', nom: ' ' } })).toContain('personne');
    expect(refus({ fournisseur: ' ' })).toContain('chez qui');
    expect(refus({ date: '' })).toContain('date');
    expect(refus({ ttc: '0' })).toContain('montant');
    expect(refus({ tva: '60' })).toContain('TVA');
    expect(refus({ fournisseur: 'Boutique Inconnue', compte: '' })).toContain('compte de charge');
    expect(refus({}, { ...piece, bankId: 'b1' })).toContain('déjà payée');
  });

  it('se modifie sans perdre la facture, et s’annule', () => {
    const f = noter(d, {}, piece);
    const g = noter(f, { personne: marie, auNom: false }, f.pieces[0]);
    expect(g.achats).toHaveLength(1);
    expect(g.achats[0]).toMatchObject({ avance: marie, ht: 55, tva: 0, justif: { id: 'f1' } });
    const h = faire(g, annulerNote(g, g.achats[0] as Achat));
    expect(h.achats).toEqual([]);
    expect(h.pieces).toHaveLength(1);
    expect(controle(h, 'sans-paiement')?.ids).toEqual(['p1']);
  });

  it('reste une note quand l’achat est modifié', () => {
    const f = noter(d, {}, piece);
    const a = f.achats[0] as Achat;
    const g = faire(
      f,
      enregistrerAchat(a, {
        type: 'france',
        date: '2026-04-10',
        fournisseur: 'Brasserie du Port',
        libelle: 'Repas',
        ht: '50',
        tva: '5',
        produits: [],
      }),
    );
    expect(g.achats[0]).toMatchObject({ avance: karim, ventilation: [{ compte: '6256', ht: 50 }] });
  });

  it('se tape aussi sans facture', () => {
    const f = noter(dossier(), { fournisseur: 'Parking gare', ttc: '12,50', auNom: false });
    expect(f.achats[0]).toMatchObject({ ht: 12.5, tva: 0, justif: null, avance: karim });
    expect(faire(f, annulerNote(f, f.achats[0] as Achat)).achats).toEqual([]);
  });
});

describe('rembourser', () => {
  const banque = [
    ligne('v1', '2026-04-30', -55, 'VIR KARIM BLANC'),
    ligne('v2', '2026-05-15', -85, 'VIR KARIM BLANC FRAIS'),
    ligne('v3', '2026-05-15', -85, 'CB AUTRE MAGASIN'),
    ligne('v0', '2026-01-05', -85, 'VIR KARIM BLANC'),
    { ...ligne('paie', '2026-04-30', -1500, 'VIR SALAIRE KARIM BLANC') },
  ];
  let d = dossier({ banque });
  d = noter(d, { date: '2026-04-10' });
  d = noter(d, { date: '2026-05-02', ttc: '30', auNom: false, fournisseur: 'Parking gare' });
  d = noter(d, { personne: marie, date: '2026-05-03', ttc: '100', auNom: false });
  const compte = (x: Dossier, nom: string): CompteFrais =>
    comptesFrais(x).find((c) => c.personne.nom === nom) as CompteFrais;

  it('dit ce que l’entreprise doit à chacun', () => {
    const C = comptesFrais(d);
    expect(C.map((c) => [c.personne.nom, c.role, c.ecart, c.etiquette.niveau])).toEqual([
      ['Marie Martin', 'Associé', 100, 'alerte'],
      ['Karim Blanc', 'Salarié', 85, 'alerte'],
    ]);
    expect(totalFrais(C)).toBe(185);
  });

  it('propose les virements à son nom, d’abord celui de tout ce qui est dû', () => {
    const P = proposerRemboursementsFrais(d, compte(d, 'Karim Blanc'));
    expect(P.map((x) => x.b.id)).toEqual(['v2', 'v1', 'v3']);
    expect(P[0]?.raisons).toEqual(['tout ce qui est dû', 'nom de la personne']);
    expect(P[1]?.raisons).toEqual(['montant d’une note', 'nom de la personne']);
  });

  it('un virement peut rembourser plusieurs notes, et solde le compte', () => {
    const c = compte(d, 'Karim Blanc');
    const f = faire(d, relierRemboursementsFrais(d, c, ['v2']));
    const apres = compte(f, 'Karim Blanc');
    expect(apres).toMatchObject({ du: 85, total: 85, ecart: 0 });
    expect(apres.etiquette).toEqual({ niveau: 'ok', texte: 'Tout est remboursé' });
    expect(apres.notes.map((x) => x.etat.texte)).toEqual(['Remboursée', 'Remboursée']);
    expect(ecritures(f).filter(([, , , , aux]) => aux === 'Karim Blanc')).toEqual([
      ['HA', '4286', 0, 55, 'Karim Blanc'],
      ['HA', '4286', 0, 30, 'Karim Blanc'],
      ['BQ', '4286', 85, 0, 'Karim Blanc'],
    ]);
    const v2 = f.banque.find((b) => b.id === 'v2') as LigneBanque;
    expect(needsJustif(v2)).toBe(false);
    expect(bankJustified(f, v2)).toBe(true);
    expect(justifResume(f, 2026, JOUR).manquantes.map((b) => b.id)).not.toContain('v2');
    // une charge ne naît qu'une fois : le remboursement n'en est pas une
    expect(resultat(f, 2026).net).toBe(resultat(d, 2026).net);
    // décoché, le virement redevient à classer
    const g = faire(f, relierRemboursementsFrais(f, apres, []));
    expect(g.banque.find((b) => b.id === 'v2')).toMatchObject({ lien: null, frais: null });
    expect(compte(g, 'Karim Blanc').ecart).toBe(85);
  });

  it('compte un remboursement en partie sur les notes les plus anciennes', () => {
    const c = compte(d, 'Karim Blanc');
    const r = relierRemboursementsFrais(d, c, ['v1']);
    expect(r.message).toMatch(/il reste 30,00.*Karim Blanc/);
    const f = faire(d, r);
    expect(compte(f, 'Karim Blanc').notes.map((x) => [x.ttc, x.reste, x.etat.texte])).toEqual([
      [30, 30, 'À rembourser'],
      [55, 0, 'Remboursée'],
    ]);
  });

  it('ne prend pas un virement déjà relié à autre chose', () => {
    const c = compte(d, 'Marie Martin');
    const f = faire(d, relierRemboursementsFrais(d, compte(d, 'Karim Blanc'), ['v2']));
    expect(relierRemboursementsFrais(f, c, ['v2'])).toMatchObject({ ok: false });
    const salaire = {
      ...d,
      paie: [{ id: 'x', mois: '2026-04', salarie: 'Karim Blanc', virements: ['paie'] }],
    } as unknown as Dossier;
    expect(relierRemboursementsFrais(salaire, c, ['paie'])).toMatchObject({ ok: false });
  });

  it('un virement reclassé dans un autre compte ne rembourse plus rien', () => {
    const f = faire(d, relierRemboursementsFrais(d, compte(d, 'Karim Blanc'), ['v2']));
    const g = {
      ...f,
      banque: f.banque.map((b) =>
        b.id === 'v2' ? { ...b, lien: { type: 'other' as const, id: '6063' } } : b,
      ),
    };
    expect(compte(g, 'Karim Blanc').ecart).toBe(85);
  });

  it('suit le nom du salarié corrigé dans sa fiche', () => {
    const f = { ...d, salaries: [{ id: 's1', nom: 'Karim Blanc-Durand' }] };
    expect(comptesFrais(f).map((c) => c.personne.nom)).toContain('Karim Blanc-Durand');
  });
});
