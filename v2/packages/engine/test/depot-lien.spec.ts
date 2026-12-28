import { describe, expect, it } from 'vitest';
import {
  type Dossier,
  type Piece,
  apresDepot,
  apresRelecture,
  avecDepot,
  chaineDocument,
  comptesFrais,
  controlesDetailles,
  depotDePiece,
  dossierVide,
  ecartDepot,
  ecranPieces,
  elementsControle,
  enregistrerNote,
  etatHorsBanque,
  fraisAValider,
  lireDepot,
  matchBank,
  messagesLien,
  noteDepuis,
  payeParSociete,
  personneDuNom,
  phraseDepot,
} from '../src';
import { appliquer } from './appliquer';

// personnes, commerces et montants inventés
const AUJOURDHUI = '2026-05-12';
const depot = (moyen: 'carte' | 'perso'): Piece['depot'] => ({
  qui: { genre: 'salarie', id: 's1', nom: 'Camille Essai' },
  moyen,
  ttc: 24.5,
  motif: 'repas avec un client',
});
const piece = (moyen: 'carte' | 'perso', o: Partial<Piece> = {}): Piece => ({
  id: 'p1',
  fileId: 'x.jpg',
  name: 'ticket.jpg',
  ajoute: AUJOURDHUI,
  status: 'a_lire',
  depot: depot(moyen),
  ...o,
});
const dossier = (p: Piece, o: Partial<Dossier> = {}): Dossier => ({
  ...dossierVide(),
  salaries: [
    { id: 's1', nom: 'ESSAI Camille' },
    { id: 's2', nom: 'Dupré Alix' },
    { id: 's3', nom: 'Alix Dupré' },
  ],
  banque: [
    { id: 'vieux', date: '2025-02-03', libelle: 'CB BRASSERIE', montant: -24.5 },
    { id: 'b1', date: '2026-05-12', libelle: 'CB BRASSERIE DU PORT', montant: -24.5 },
  ],
  pieces: [p],
  ...o,
});
const ILLISIBLE = { status: 'a_saisir', err: 'Montant à taper', texte: '' };

describe('justificatif déposé par un lien', () => {
  it('vérifie ce qui est tapé', () => {
    const s = { nom: '  Camille   Essai ', moyen: 'perso', ttc: '24,50', motif: 'repas' };
    expect(lireDepot(s)).toEqual({
      ok: true,
      depot: { nom: 'Camille Essai', moyen: 'perso', ttc: 24.5, motif: 'repas' },
    });
    for (const [o, message] of [
      [{ nom: ' ' }, messagesLien.nom],
      [{ nom: { a: 1 } }, messagesLien.nom],
      [{ moyen: 'cheque' }, messagesLien.moyen],
      [{ ttc: '' }, messagesLien.montant],
      [{ ttc: '-3' }, messagesLien.montant],
      [{ ttc: '9999999' }, messagesLien.montant],
    ] as const)
      expect(lireDepot({ ...s, ...o })).toEqual({ ok: false, message });
    const long = lireDepot({ ...s, nom: 'x'.repeat(500), motif: 'y'.repeat(500) });
    expect(long.ok && [long.depot.nom.length, long.depot.motif.length]).toEqual([80, 200]);
  });

  it('reconnaît la personne à son nom, sans choisir entre deux homonymes', () => {
    const d = dossier(piece('carte'));
    expect(personneDuNom(d, 'camille essai')).toMatchObject({ genre: 'salarie', id: 's1' });
    expect(personneDuNom(d, 'Alix Dupré')).toEqual({ genre: 'autre', id: '', nom: 'Alix Dupré' });
    expect(personneDuNom(d, ' Inconnu ')).toEqual({ genre: 'autre', id: '', nom: 'Inconnu' });
    expect(
      depotDePiece(
        { genre: 'autre', id: '', nom: 'A' },
        { nom: 'A', moyen: 'carte', ttc: 3, motif: '' },
      ),
    ).toEqual({ qui: { genre: 'autre', id: '', nom: 'A' }, moyen: 'carte', ttc: 3 });
  });

  it('carte de la société : le montant tapé suffit à retrouver le paiement du jour', () => {
    const p = piece('carte');
    const d = dossier(p);
    const R = apresDepot(d, p, ILLISIBLE);
    expect(R).toMatchObject({ lue: true, rattachee: true });
    const apres = appliquer(d, R.modifications);
    // celui du jour, pas le vieux paiement du même montant
    expect(apres.pieces[0]).toMatchObject({ bankId: 'b1', ttc: 24.5, date: AUJOURDHUI });
    expect(apres.banque.find((b) => b.id === 'b1')?.justif).toMatchObject({ pieceId: 'p1' });
    // une lecture réussie n'est jamais remplacée par ce qui a été tapé
    const lue = { status: 'lue', ttc: 30, date: '2026-05-11' };
    expect(avecDepot(p, lue)).toBe(lue);
    expect(ecartDepot({ ...p, ...lue })).toMatch(/^Montant tapé au dépôt : 24,50/);
    expect(ecartDepot({ ...p, ttc: 24.5 })).toBe('');
  });

  it('son argent : jamais rapproché de la banque, une note à valider', () => {
    const p = piece('perso');
    const d = dossier(p);
    const R = apresDepot(d, p, { ...ILLISIBLE, iaPaiement: 'b1' });
    expect(R).toMatchObject({ lue: true, rattachee: false });
    const lu = appliquer(d, R.modifications);
    const np = lu.pieces[0] as Piece;
    expect(np.bankId ?? null).toBeNull();
    expect(matchBank(lu, np)).toBeNull();
    expect(apresRelecture(lu, np, { status: 'lue', ttc: 24.5, iaPaiement: 'b1' })).toMatchObject({
      modifications: [{ collection: 'pieces' }],
    });
    expect(fraisAValider(lu, np)).toBe(true);
    expect(etatHorsBanque(lu, np)?.texte).toBe('Note de frais à valider · Camille Essai');
    expect(phraseDepot(np)).toBe(
      'Déposé par Camille Essai · payé avec son argent · repas avec un client',
    );
    expect(ecranPieces(lu, 2026, AUJOURDHUI).pieces[0]).toMatchObject({
      creerAchat: false,
      horsBanque: true,
    });
    expect(ecranPieces(lu, 2026, AUJOURDHUI).pieces[0]?.lecture).toBe(
      'montant tapé au dépôt · à vérifier',
    );
    // « Relié à » et le schéma des connexions disent aussi qu'il reste à valider
    const chaine = chaineDocument(lu, 'piece', 'p1', AUJOURDHUI);
    expect(chaine.map((m) => m.cle)).toEqual(['justificatif', 'achat', 'comptabilite']);
    expect(chaine[1]).toMatchObject({ nom: 'Note de frais', texte: 'À valider · Camille Essai' });
    // rien n'est dû tant que ce n'est pas validé
    expect(comptesFrais(lu)).toEqual([]);

    const { C } = controlesDetailles(lu, 2026, AUJOURDHUI);
    expect(C.find((c) => c.cle === 'sans-paiement')).toBeUndefined();
    const c = C.find((x) => x.cle === 'frais-a-valider');
    expect(c).toMatchObject({
      n: 1,
      ids: ['p1'],
      txt: '1 note de frais à valider, envoyée par lien',
    });
    expect(elementsControle(lu, c as never, AUJOURDHUI)[0]?.detail).toContain('Camille Essai');

    // la note est déjà remplie : il reste à choisir le fournisseur et le compte
    const s = noteDepuis(lu, np, AUJOURDHUI);
    expect(s).toMatchObject({
      personne: { genre: 'salarie', id: 's1' },
      ttc: 24.5,
      libelle: 'repas avec un client',
      date: AUJOURDHUI,
    });
    const note = enregistrerNote(
      lu,
      { p: np },
      { ...s, fournisseur: 'Brasserie du Port', compte: '6257' },
      () => 'n1',
    );
    if (!note.ok) throw new Error(note.message);
    const fin = appliquer(lu, note.modifications);
    expect(fraisAValider(fin, fin.pieces[0] as Piece)).toBe(false);
    expect(comptesFrais(fin)[0]).toMatchObject({ du: 24.5, ecart: 24.5 });
  });

  it('« Payé par la société » : le paiement est de nouveau cherché', () => {
    const p = piece('perso', { status: 'lue', ttc: 24.5, date: AUJOURDHUI });
    const d = dossier(p);
    const R = payeParSociete(p);
    if (!R.ok) throw new Error(R.message);
    const apres = appliquer(d, R.modifications);
    expect(matchBank(apres, apres.pieces[0] as Piece)?.id).toBe('b1');
    expect(payeParSociete({ id: 'autre' }).ok).toBe(false);
  });
});
