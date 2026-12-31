import { describe, expect, it } from 'vitest';
import {
  MAXIMUM_CABINET,
  type Achat,
  type Dossier,
  type Droits,
  type LigneVentilee,
  type Piece,
  type ResultatSaisie,
  type SaisieAchat,
  type SaisieNote,
  achatAModifier,
  achatsTropDeduits,
  annulerFacture,
  bilanData,
  buyT,
  chaineDocument,
  cibleVentilation,
  creerAchatDePiece,
  creerAchatVentile,
  deduireTvaAchat,
  dossierVide,
  ecrituresDe,
  enregistrerAchat,
  enregistrerNote,
  factureAchat,
  lireDroits,
  montantsNote,
  noteDepuis,
  raccourciChoisi,
  recuperationAchat,
  refusModification,
  reglerTvaCarburant,
  relierPaiementsPiece,
  suivreRegleTva,
  totauxArticles,
  tvaMonth,
  ventilerAchat,
} from '../src';
import { appliquer } from './appliquer';

// commerces, personnes et montants inventés
const JOUR = '2026-06-30';
const SOCIETE = { nom: 'Exemple Robinetterie SARL', siret: '123 456 789 00012' };
const dossier = (plus: Partial<Dossier> = {}): Dossier => ({
  ...dossierVide(),
  cfg: { ...SOCIETE },
  ...plus,
});
/** Une facture de 110 € dont 10 € de TVA. */
const piece = (fournisseur: string, categorie = '', plus: Partial<Piece> = {}): Piece => ({
  id: 'p1',
  status: 'lue',
  sens: 'achat',
  name: 'facture.pdf',
  fileId: 'f1',
  fournisseur,
  categorie,
  date: '2026-04-10',
  ht: 100,
  tva: 10,
  ttc: 110,
  texte: 'client exemple robinetterie sarl',
  ...plus,
});
const achat = (fournisseur: string, plus: Partial<Achat> = {}): Achat => ({
  id: 'a1',
  type: 'france',
  date: '2026-04-10',
  fournisseur,
  ht: 100,
  tva: 10,
  ...plus,
});
const faire = (d: Dossier, r: ResultatSaisie): Dossier => {
  if (!r.ok) throw new Error(r.message);
  return appliquer(d, r.modifications);
};
const seul = (d: Dossier): Achat => d.achats[0] as Achat;
const l = (compte: string, ht = 0, cle = ''): LigneVentilee => ({
  compte,
  libelle: '',
  ht,
  tva: 0,
  ...(cle ? { cle } : {}),
});
/** L'achat créé d'un clic depuis un justificatif. */
const cree = (p: Piece, cfg: Dossier['cfg'] = SOCIETE): Achat => {
  const d = dossier({ pieces: [p], cfg });
  return seul(faire(d, creerAchatDePiece(d, p, JOUR)));
};

describe('un achat créé depuis une facture ne déduit que la TVA permise', () => {
  it('rien sur un train ou un hôtel, 80 % sur un plein : le reste va dans la charge', () => {
    expect(cree(piece('SNCF Voyageurs', 'deplac'))).toMatchObject({
      ht: 110,
      tva: 0,
      tvaFacture: 10,
    });
    expect(cree(piece('Agence Zed', 'deplac'))).toMatchObject({ ht: 110, tva: 0 });
    expect(cree(piece('Station Zed', 'carbu'))).toMatchObject({ ht: 102, tva: 8, tvaFacture: 10 });
    expect(cree(piece('Station Zed', 'carbu'), { ...SOCIETE, tvaCarburant: 100 })).toMatchObject({
      ht: 100,
      tva: 10,
    });
  });

  it('tout sur le reste, et la fiche est alors celle de la v1', () => {
    for (const [nom, cat] of [
      ['Bricoman', 'fourn'],
      ['EDF Pro', 'energie'],
      ['Sanef péage', 'peage'],
      ['Brasserie du Port', 'repas'],
      ['Mercure Outillage', ''],
      ['Fret SNCF', ''],
      ['Nespresso France', ''],
    ] as const) {
      const a = cree(piece(nom, cat));
      expect(a, nom).toMatchObject({ ht: 100, tva: 10 });
      expect(a, nom).not.toHaveProperty('tvaFacture');
      expect(a, nom).not.toHaveProperty('ventilation');
    }
  });

  it('sans catégorie, un nom sûr dit aussi le compte : la charge ne reste pas en 607', () => {
    expect(cree(piece('SNCF Voyageurs'))).toMatchObject({
      tva: 0,
      ventilation: [{ compte: '6251', ht: 110 }],
    });
    expect(cree(piece('TotalEnergies Orly'))).toMatchObject({
      tva: 8,
      ventilation: [{ compte: '6061', ht: 102 }],
    });
  });

  it('la TVA, les écritures et le bilan suivent', () => {
    const p = piece('SNCF Voyageurs', 'deplac');
    const d0 = dossier({ pieces: [p], ouv: { capital: 1000, banque: 1000 } });
    const d = faire(d0, creerAchatDePiece(d0, p, JOUR));
    expect(tvaMonth(d, 2026, 4).ded).toBe(0);
    expect(ecrituresDe(d, 'achats', seul(d).id).map((e) => [e.c, e.de, e.cr])).toEqual([
      ['6251', 110, 0],
      ['401', 0, 110],
    ]);
    expect(bilanData(d, 2026)?.ecart).toBe(0);
    expect(JSON.stringify(chaineDocument(d, 'achat', seul(d).id, JOUR))).toContain(
      'TVA non récupérable',
    );
  });

  it('aussi quand la ventilation ou plusieurs paiements créent l’achat', () => {
    const p = piece('SNCF Voyageurs');
    const d = dossier({
      pieces: [p],
      banque: [
        { id: 'b1', date: '2026-04-10', montant: -60, libelle: 'CB SNCF' },
        { id: 'b2', date: '2026-04-11', montant: -50, libelle: 'CB SNCF' },
      ],
    });
    // ce qui est montré avant d'enregistrer est ce qui sera enregistré
    const cible = cibleVentilation(d, p, JOUR);
    expect(cible).toMatchObject({ genre: 'achat', achat: { ht: 110, tva: 0 } });
    expect(seul(faire(d, creerAchatVentile(d, p, JOUR, [l('6251')])))).toMatchObject({
      ht: 110,
      tva: 0,
    });
    // rangé en fournitures : la TVA redevient déductible
    const autre = seul(faire(d, creerAchatVentile(d, p, JOUR, [l('6063')])));
    expect(autre).toMatchObject({ ht: 100, tva: 10, ventilation: [{ compte: '6063', ht: 100 }] });
    expect(autre.tvaFacture ?? null).toBeNull();
    const paye = faire(d, relierPaiementsPiece(d, p, ['b1', 'b2']));
    expect(seul(paye)).toMatchObject({ ht: 110, tva: 0 });
    expect(buyT(seul(paye)).paye).toBe(110);
  });

  it('plusieurs paiements déjà classés en « Voyages » : la catégorie suit', () => {
    const p = piece('Agence Zed');
    const lien = { type: 'other' as const, id: 'deplac' };
    const d = dossier({
      pieces: [p],
      banque: [
        { id: 'b1', date: '2026-04-10', montant: -60, libelle: 'CB ZED', lien },
        { id: 'b2', date: '2026-04-11', montant: -50, libelle: 'CB ZED', lien },
      ],
    });
    expect(seul(faire(d, relierPaiementsPiece(d, p, ['b1', 'b2'])))).toMatchObject({ tva: 0 });
  });
});

describe('le formulaire d’un achat', () => {
  const saisie = (plus: Partial<SaisieAchat> = {}): SaisieAchat => ({
    type: 'france',
    date: '2026-04-10',
    fournisseur: 'SNCF Voyageurs',
    libelle: '',
    ht: '100',
    tva: '10',
    produits: [],
    ...plus,
  });
  const taper = (plus: Partial<SaisieAchat>, a: Achat | null = null): Achat => {
    const d = dossier({ achats: a ? [a] : [] });
    return seul(faire(d, enregistrerAchat(d, a, saisie(plus))));
  };

  it('on tape la facture : la règle dit ce qui se déduit', () => {
    expect(taper({})).toMatchObject({ ht: 110, tva: 0, tvaFacture: 10 });
    expect(taper({ fournisseur: 'Bricoman' })).toMatchObject({ ht: 100, tva: 10 });
    expect(taper({ type: 'import' })).toMatchObject({ ht: 100, tva: 0 });
    expect(taper({ type: 'import' })).not.toHaveProperty('tvaFacture');
  });

  it('on peut en décider autrement, sans dépasser la facture', () => {
    expect(taper({ deduite: '10' })).toMatchObject({ ht: 100, tva: 10, tvaFacture: 10 });
    expect(taper({ deduite: '2' })).toMatchObject({ ht: 108, tva: 2, tvaFacture: 10 });
    expect(taper({ deduite: '' })).toMatchObject({ ht: 110, tva: 0 });
    const d = dossier();
    for (const deduite of ['12', '-1'])
      expect(enregistrerAchat(d, null, saisie({ deduite }))).toMatchObject({ ok: false });
  });

  it('rouvrir et enregistrer ne change rien', () => {
    for (const depart of [
      taper({}),
      taper({ deduite: '10' }),
      taper({ fournisseur: 'Bricoman' }),
      { ...achat('Agence Zed', { cat: 'deplac' }), ht: 110, tva: 0, tvaFacture: 10 },
    ]) {
      const f = factureAchat(depart);
      expect(f).toEqual({ ht: 100, tva: 10 });
      const R = recuperationAchat(SOCIETE, depart);
      const encore = taper(
        {
          fournisseur: depart.fournisseur ?? '',
          ...f,
          deduite: R.deduite === R.permise ? null : R.deduite,
        },
        achatAModifier(depart),
      );
      expect([encore.ht, encore.tva, encore.tvaFacture ?? null]).toEqual([
        depart.ht,
        depart.tva,
        depart.tvaFacture ?? null,
      ]);
    }
  });
});

describe('une note de frais', () => {
  const karim = { genre: 'salarie' as const, id: 's1', nom: 'Karim Blanc' };
  const note = (plus: Partial<SaisieNote> = {}): SaisieNote => ({
    personne: karim,
    date: '2026-04-10',
    fournisseur: 'SNCF Voyageurs',
    libelle: 'Rendez-vous client',
    compte: '6251',
    ttc: '110',
    tva: '10',
    auNom: true,
    ...plus,
  });
  const d = dossier();
  const noter = (s: SaisieNote): Achat =>
    seul(
      faire(
        d,
        enregistrerNote(d, {}, s, () => 'n1'),
      ),
    );

  it('suit la même règle, et la personne est toujours remboursée en entier', () => {
    const train = noter(note());
    expect(train).toMatchObject({ ht: 110, tva: 0, tvaFacture: 10 });
    expect(buyT(train).paye).toBe(110);
    expect(montantsNote(d, note())).toMatchObject({ ttc: 110, tva: 0, ht: 110, lue: 10 });
    expect(noter(note({ fournisseur: 'Hôtel du Lac' }))).toMatchObject({ tva: 0 });
    expect(noter(note({ fournisseur: 'Total Orly', compte: '6061' }))).toMatchObject({ tva: 8 });
    // un plein au supermarché : seul le raccourci choisi dit que c'est du carburant
    const plein = noter(note({ fournisseur: 'Super Zed', compte: '6061', cat: 'carbu' }));
    expect(plein).toMatchObject({ tva: 8, cat: 'carbu' });
    expect(noter(note({ fournisseur: 'Hôtel du Lac', compte: '6256' }))).toMatchObject({ tva: 10 });
  });

  it('laisse décider autrement, et refuse plus que la facture', () => {
    expect(noter(note({ deduite: '10' }))).toMatchObject({ ht: 100, tva: 10, tvaFacture: 10 });
    expect(enregistrerNote(d, {}, note({ deduite: '11' }), () => 'n1').ok).toBe(false);
  });

  it('sans facture au nom de la société, aucune TVA', () => {
    const a = noter(note({ auNom: false }));
    expect(a).toMatchObject({ ht: 110, tva: 0 });
    expect(a).not.toHaveProperty('tvaFacture');
  });

  it('se rouvre comme elle a été enregistrée', () => {
    const rouvrir = (a: Achat): SaisieNote => noteDepuis(dossier({ achats: [a] }), null, JOUR, a);
    const vu = (s: SaisieNote): unknown[] => [s.auNom, Number(s.tva), s.deduite ?? null];
    expect(vu(rouvrir(noter(note())))).toEqual([true, 10, null]);
    expect(vu(rouvrir(noter(note({ deduite: '10' }))))).toEqual([true, 10, 10]);
    expect(vu(rouvrir(noter(note({ auNom: false }))))).toEqual([false, 0, null]);
    // une note d'avant la règle garde sa TVA tant que personne ne la change
    const ancienne = { ...noter(note({ deduite: '10' })), tvaFacture: null };
    expect(vu(rouvrir(ancienne))).toEqual([true, 10, 10]);
    expect(rouvrir(noter(note({ compte: '6061', cat: 'carbu' }))).cat).toBe('carbu');
  });

  it('devient une note sans suivre une ancienne TVA', () => {
    const p = piece('SNCF Voyageurs');
    const avec = dossier({ pieces: [p] });
    const s = noteDepuis(avec, p, JOUR);
    expect(s).toMatchObject({ tva: 10, auNom: true, compte: '6251' });
    const a = seul(
      faire(
        avec,
        enregistrerNote(avec, { p }, { ...s, personne: karim }, () => 'n'),
      ),
    );
    expect(a).toMatchObject({ ht: 110, tva: 0, tvaFacture: 10 });
  });
});

describe('changer de compte, ou d’avis', () => {
  it('la TVA suit le compte tant qu’on n’a pas choisi un montant', () => {
    const d = dossier({ achats: [achat('Agence Zed')] });
    // « Voyages et déplacements » et « Péages et parking » ont le même numéro
    const voyage = faire(d, ventilerAchat(d, seul(d), [l('6251', 0, 'deplac')]));
    expect(seul(voyage)).toMatchObject({
      ht: 110,
      tva: 0,
      tvaFacture: 10,
      cat: 'deplac',
      ventilation: [{ compte: '6251', ht: 110 }],
    });
    expect(seul(voyage).ventilation?.[0]).not.toHaveProperty('cle');
    // enregistrer à nouveau le même compte ne change rien
    const encore = faire(voyage, ventilerAchat(voyage, seul(voyage), [l('6251')]));
    expect(seul(encore)).toMatchObject({ ht: 110, tva: 0, cat: 'deplac' });
    const peage = faire(voyage, ventilerAchat(voyage, seul(voyage), [l('6251', 0, 'peage')]));
    expect(seul(peage)).toMatchObject({ ht: 100, tva: 10 });
    expect(seul(peage).tvaFacture ?? null).toBeNull();
  });

  it('un montant choisi reste, quel que soit le compte', () => {
    const d = dossier({ achats: [achat('SNCF', { cat: 'deplac' })] });
    const garde = faire(d, deduireTvaAchat(d, seul(d), 10));
    expect(seul(garde)).toMatchObject({ ht: 100, tva: 10, tvaFacture: 10 });
    const range = faire(garde, ventilerAchat(garde, seul(garde), [l('6251')]));
    expect(seul(range)).toMatchObject({ ht: 100, tva: 10, tvaFacture: 10 });
    const regle = faire(range, deduireTvaAchat(range, seul(range), 0));
    expect(seul(regle)).toMatchObject({ ht: 110, tva: 0, tvaFacture: 10 });
  });

  it('réparti sur plusieurs comptes, la TVA ne bouge plus toute seule', () => {
    const d = dossier({
      achats: [achat('Hôtel du Lac', { cat: 'deplac', ht: 110, tva: 0, tvaFacture: 10 })],
    });
    const r = faire(d, ventilerAchat(d, seul(d), [l('6251', 80), l('6256', 30)]));
    expect(seul(r)).toMatchObject({ ht: 110, tva: 0, tvaFacture: 10 });
    expect(recuperationAchat(d.cfg, seul(r)).note).toContain('plusieurs comptes');
    // récupérer la TVA du repas change le montant à répartir : l'écran le dit
    expect(deduireTvaAchat(r, seul(r), 2)).toMatchObject({
      ok: true,
      alerte: expect.stringContaining('ventilation') as string,
    });
  });

  it('voitures ou utilitaires : les achats et les notes déjà enregistrés suivent', () => {
    const plein = (id: string, plus: Partial<Achat> = {}): Achat => ({
      ...achat('Station Zed', { cat: 'carbu', ht: 102, tva: 8, tvaFacture: 10 }),
      id,
      ...plus,
    });
    const d = dossier({
      achats: [plein('suit'), plein('choisi', { ht: 105, tva: 5 }), achat('Bricoman')],
    });
    const cent = faire(d, reglerTvaCarburant(d, 100));
    expect(cent.cfg.tvaCarburant).toBe(100);
    expect(cent.achats.map((a) => [a.ht, a.tva])).toEqual([
      [100, 10],
      [105, 5],
      [100, 10],
    ]);
    const retour = faire(cent, reglerTvaCarburant(cent, 80));
    expect(retour.achats.map((a) => [a.ht, a.tva])).toEqual([
      [102, 8],
      [105, 5],
      [100, 10],
    ]);
  });

  it('un compte limité règle ses véhicules sans toucher aux achats qu’il ne peut pas écrire', () => {
    const plein = (id: string, plus: Partial<Achat> = {}): Achat => ({
      ...achat('Station Zed', { cat: 'carbu', ht: 102, tva: 8, tvaFacture: 10 }),
      id,
      ...plus,
    });
    const avance = { genre: 'salarie', id: 's1', nom: 'Camille Essai' } as const;
    const d = dossier({ achats: [plein('achat'), plein('note', { avance })] });
    const ecrits = (ouvert: Partial<Droits> | null): string[] => {
      const droits = ouvert && lireDroits(ouvert, MAXIMUM_CABINET);
      const r = reglerTvaCarburant(d, 100, droits);
      if (!r.ok) return [r.message];
      for (const m of r.modifications) expect(refusModification(droits, m)).toBeNull();
      return r.modifications.map((m) => (m.op === 'regler' ? m.reglage : 'id' in m ? m.id : ''));
    };
    expect(ecrits(null)).toEqual(['societe', 'achat', 'note']);
    expect(ecrits({ banque: 'faire', achats: 'faire' })).toEqual(['societe', 'achat', 'note']);
    expect(ecrits({ banque: 'faire', achats: 'voir' })).toEqual(['societe']);
    expect(ecrits({ banque: 'faire', bulletins: 'faire' })).toEqual(['societe', 'note']);
  });

  it('les articles se comparent au hors taxe de la facture, pas à la dépense comptée', () => {
    const a = achat('Station Zed', { cat: 'carbu', ht: 102, tva: 8, tvaFacture: 10 });
    expect(totauxArticles({ genre: 'achat', achat: a })).toEqual({ ht: 100, ttc: 110 });
  });

  it('le raccourci n’est retenu que s’il a été choisi en toutes lettres', () => {
    expect(raccourciChoisi('Carburant (6061)')).toBe('carbu');
    expect(raccourciChoisi('Voyages et déplacements (6251)')).toBe('deplac');
    for (const v of ['6061', '6251 · Voyages et déplacements', '', 'carburant'])
      expect(raccourciChoisi(v)).toBe('');
  });
});

describe('les achats d’avant la règle', () => {
  const d = dossier({
    achats: [
      achat('SNCF', { cat: 'deplac' }),
      { ...achat('Station Zed', { cat: 'carbu' }), id: 'a2', date: '2026-05-02' },
      { ...achat('Bricoman'), id: 'a3' },
      { ...achat('Hôtel du Lac', { ventilation: [{ compte: '6251', ht: 100 }] }), id: 'a4' },
      { ...achat('SNCF', { cat: 'deplac', tvaFacture: 10 }), id: 'choisi' },
      { ...achat('SNCF', { cat: 'deplac', avoir: true, ht: -100, tva: -10 }), id: 'avoir' },
    ],
  });

  it('ne bougent pas tout seuls, mais sont signalés', () => {
    expect(achatsTropDeduits(d).map((x) => [x.a.id, x.deduite, x.permise])).toEqual([
      ['a2', 10, 8],
      ['a1', 10, 0],
      ['a4', 10, 0],
    ]);
  });

  it('se corrigent d’un coup, ou se gardent un par un', () => {
    const corrige = faire(d, suivreRegleTva(d));
    expect(achatsTropDeduits(corrige)).toEqual([]);
    expect(corrige.achats.map((a) => a.tva)).toEqual([0, 8, 10, 0, 10, -10]);
    expect(corrige.achats.map((a) => buyT(a).paye)).toEqual(d.achats.map((a) => buyT(a).paye));
    const garde = faire(d, deduireTvaAchat(d, seul(d), 10));
    expect(achatsTropDeduits(garde).map((x) => x.a.id)).toEqual(['a2', 'a4']);
  });
});

describe('un avoir rend la TVA qui avait été déduite, pas plus', () => {
  const avoir = (nom: string): Piece =>
    piece(nom, '', { id: 'p2', fileId: 'f2', sens: 'avoir', date: '2026-05-02', numero: 'AV-1' });
  const apres = (d: Dossier, genre: 'achat' | 'piece', id: string): Achat => {
    const p = d.pieces.find((x) => x.id === 'p2') as Piece;
    return faire(d, annulerFacture(d, p, { genre, id })).achats.find((a) => a.avoir) as Achat;
  };

  it('sur un achat : rien pour un train, tout si on avait tout déduit', () => {
    const base = achat('SNCF', { cat: 'deplac' });
    const pieces = [avoir('SNCF')];
    const rien = dossier({ pieces, achats: [{ ...base, ht: 110, tva: 0, tvaFacture: 10 }] });
    expect(apres(rien, 'achat', 'a1')).toMatchObject({ ht: -110, tva: 0 });
    const tout = dossier({ pieces, achats: [{ ...base, tvaFacture: 10 }] });
    expect(apres(tout, 'achat', 'a1')).toMatchObject({ ht: -100, tva: -10 });
    const materiel = dossier({ pieces: [avoir('Bricoman')], achats: [achat('Bricoman')] });
    const a = apres(materiel, 'achat', 'a1');
    expect(a).toMatchObject({ ht: -100, tva: -10 });
    expect(a).not.toHaveProperty('tvaFacture');
  });

  it('sur un paiement de Banque : la même part que lui', () => {
    const paye = (cle: string, nom: string): Dossier =>
      dossier({
        pieces: [piece(nom, '', { bankId: 'b1' }), avoir(nom)],
        banque: [
          {
            id: 'b1',
            date: '2026-04-10',
            montant: -110,
            libelle: 'CB ' + nom,
            lien: { type: 'other', id: cle },
            justif: { id: 'f1', name: 'facture.pdf', pieceId: 'p1' },
          },
        ],
      });
    expect(apres(paye('deplac', 'SNCF'), 'piece', 'p1')).toMatchObject({ ht: -110, tva: 0 });
    expect(apres(paye('carbu', 'Station Zed'), 'piece', 'p1')).toMatchObject({ ht: -102, tva: -8 });
    expect(apres(paye('fourn', 'Bricoman'), 'piece', 'p1')).toMatchObject({ ht: -100, tva: -10 });
  });
});
