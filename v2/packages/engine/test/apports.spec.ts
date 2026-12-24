import { describe, expect, it } from 'vitest';
import {
  accepterArgent,
  aideApports,
  aideBiensDepart,
  alerteBienAncien,
  annualData,
  annualTotals,
  apporteurDe,
  apportsDe,
  bilanData,
  biensDe,
  biensRattachables,
  completerStatuts,
  controleAssocie,
  controleDepart,
  dateApport,
  departActuel,
  dossierVide,
  enregistrerAssocie,
  enregistrerCapital,
  enregistrerDepart,
  enregistrerFicheImmo,
  enregistrerNouvelle,
  enregistrerStatuts,
  entries,
  etatFiscal,
  ficheAssocie,
  ficheCapital,
  ficheImmo,
  liasseComplete,
  lireStatuts,
  num,
  proposerArgent,
  r2,
  retirerAssocie,
  statutsDepuisIa,
  supprimerImmo,
  versementsCapital,
  type ChampDepart,
  type Dossier,
  type PointFiscal,
  type ResultatSaisie,
  type SaisieApports,
  type SaisieAssocie,
} from '../src';
import { appliquer } from './appliquer';

// société, associés, biens et montants inventés

const ok = (R: ResultatSaisie): Extract<ResultatSaisie, { ok: true }> => {
  if (!R.ok) throw new Error(R.message);
  return R;
};
const refus = (R: ResultatSaisie): string => (R.ok ? '' : R.message);
const faire = (d: Dossier, R: ResultatSaisie): Dossier => appliquer(d, ok(R).modifications);
const point = (d: Dossier, cle: string, y = 2026): PointFiscal => {
  const p = etatFiscal(d, y)
    .groupes.flatMap((g) => g.points)
    .find((x) => x.cle === cle);
  if (!p) throw new Error(cle);
  return p;
};

const personne = (prenom: string, x: Partial<SaisieAssocie> = {}): SaisieAssocie => ({
  ...ficheAssocie(undefined),
  nom: 'EXEMPLE',
  prenom,
  naissance: '1985-03-12',
  naissanceCommune: 'Lyon',
  parts: '250',
  voie: 'rue du Test',
  commune: 'Lyon',
  ...x,
});
const CAMIONNETTE = {
  id: null,
  libelle: 'Camionnette',
  compte: '2182',
  valeur: '5 000',
  date: '2026-01-01',
};
const avec = (...biens: SaisieApports['biens'][number][]): SaisieApports => ({
  biens,
  retires: [],
});
const associe = (
  d: Dossier,
  s: SaisieAssocie,
  apports?: SaisieApports,
  rang: number | null = null,
): ResultatSaisie => enregistrerAssocie(d, rang, s, '2026-06-01', apports);

/** Capital de 10 000 € en 500 parts, aucun associé. */
const societe = (): Dossier =>
  faire(
    {
      ...dossierVide(),
      cfg: { nom: 'Essais', forme: 'SARL', adr: '1 rue du Test', ville: '69003 Lyon' },
    },
    enregistrerCapital(dossierVide(), {
      forme: 'SARL',
      capital: '10 000',
      nature: 'parts',
      parts: '500',
      cloture: '12-31',
      premierExercice: '',
    }),
  );
/** L'exemple de départ : 5 000 € en argent par l'un, une camionnette de 5 000 € par l'autre. */
const moitieMoitie = (): Dossier => {
  const d = faire(societe(), associe(societe(), personne('Jean', { apportArgent: '5000' })));
  return faire(d, associe(d, personne('Marie', { titre: 'MME' }), avec(CAMIONNETTE)));
};
const recu = (id: string, montant: number, libelle = 'Virement', compte = 'perso') => ({
  id,
  date: '2026-01-05',
  libelle,
  montant,
  lien: { type: 'other' as const, id: compte },
});
const comptes = (d: Dossier, re: RegExp): number =>
  r2(
    entries(d, (x) => !!x && x <= '2026-12-31')
      .filter((e) => re.test(e.c))
      .reduce((s, e) => s + e.de - e.cr, 0),
  );
/** Le bilan et les comptes annuels tombent juste, au départ comme à la fin. */
const equilibre = (d: Dossier): void => {
  const B = bilanData(d, 2026);
  expect(B?.ecart).toBe(0);
  expect(B?.ouv.ecart).toBe(0);
  for (const y of [2025, 2026]) {
    const T = annualTotals(annualData(d, y, 2026));
    expect(T?.actif, String(y)).toBe(T?.passif);
  }
};

describe('qui a apporté quoi', () => {
  it('argent et biens, par associé et en tout, comparés au capital', () => {
    expect(apportsDe(societe())).toMatchObject({ vide: true, juste: false, total: 0 });
    const A = apportsDe(moitieMoitie());
    expect(A).toMatchObject({ argent: 5000, nature: 5000, total: 10000, juste: true });
    expect(A.phrase).toMatch(/^Ça tombe juste : 5\s000,00\s€ en argent et 5\s000,00\s€ de biens/);
    expect(A.lignes).toMatchObject([
      { nom: 'Jean EXEMPLE', parts: 250, valeurParts: 5000, argent: 5000, nature: 0 },
      { nom: 'Marie EXEMPLE', parts: 250, valeurParts: 5000, argent: 0, nature: 5000 },
    ]);
    // le capital en train d'être tapé
    expect(apportsDe(moitieMoitie(), 12000).phrase).toMatch(/il reste 2\s000,00\s€ à répartir/);
    expect(apportsDe(moitieMoitie(), 8000).phrase).toMatch(/2\s000,00\s€ de trop/);
    // la page ne le signale que lorsque tout le monde est là
    const alertes = (d: Dossier): string[] =>
      etatFiscal(d, 2026).alertes.filter((a) => a.startsWith('Apports'));
    const seul = societe();
    expect(alertes(faire(seul, associe(seul, personne('Jean', { apportArgent: '1' }))))).toEqual(
      [],
    );
    expect(alertes(moitieMoitie())).toEqual([]);
    const d = moitieMoitie();
    const court = faire(d, associe(d, personne('Jean', { apportArgent: '4000' }), undefined, 0));
    expect(alertes(court)[0]).toMatch(/il reste 1\s000,00\s€ à répartir/);
  });

  it('un bien apporté est une immobilisation, avec sa durée habituelle', () => {
    const d = moitieMoitie();
    expect(d.immos).toMatchObject([
      {
        libelle: 'Camionnette',
        compte: '2182',
        valeur: 5000,
        dateAcq: '2026-01-01',
        dateService: '2026-01-01',
        duree: 5,
        mode: 'lineaire',
        horsBanque: false,
        apporteur: 'a2',
      },
    ]);
    expect(apporteurDe(d, d.immos[0]!)).toBe('Marie EXEMPLE');
    expect(biensDe(d, 1)).toEqual([{ ...CAMIONNETTE, id: 'n0', valeur: '5000,00' }]);
    expect(biensDe(d, 0)).toEqual([]);
    expect(biensDe(d, null)).toEqual([]);
    expect(dateApport(d)).toBe('2026-01-01');
  });

  it('refuse une saisie incomplète', () => {
    const d = societe();
    const essai = (x: Partial<typeof CAMIONNETTE>): string =>
      refus(associe(d, personne('Jean'), avec({ ...CAMIONNETTE, ...x })));
    expect(essai({ libelle: ' ' })).toContain('Dis ce qu’est le bien');
    expect(essai({ valeur: '' })).toContain('tape sa valeur');
    expect(essai({ valeur: '-3' })).toContain('tape sa valeur');
    expect(essai({ date: '' })).toContain("il manque la date d'apport");
    expect(refus(associe(d, personne('Jean', { apportArgent: '-1' })))).toContain('négatif');
    // une ligne laissée vide ne compte pas
    const vide = associe(d, personne('Jean'), avec({ ...CAMIONNETTE, libelle: '', valeur: '' }));
    expect(faire(d, vide).immos).toEqual([]);
  });

  it('la fenêtre d’un associé compare à la valeur de ses parts', () => {
    const d = societe();
    const voir = (x: Partial<SaisieAssocie>, valeur = ''): ReturnType<typeof controleAssocie> =>
      controleAssocie(d, personne('Jean', x), [{ ...CAMIONNETTE, valeur }]);
    expect(voir({ apportArgent: '3000' }, '2000')).toMatchObject({ juste: true, argent: null });
    expect(voir({ apportArgent: '1000' }, '2000')).toMatchObject({ juste: false, argent: 3000 });
    expect(voir({ apportArgent: '1000' }, '2000').phrase).toMatch(/il manque 2\s000,00/);
    // les biens valent déjà plus que ses parts : rien à proposer
    expect(voir({}, '6000')).toMatchObject({ juste: false, argent: null });
    expect(voir({ parts: '' }, '6000').phrase).toMatch(/^En tout : 6\s000,00\s€ de biens\.$/);
    expect(aideApports(d)).toContain('entre directement dans les immobilisations');
    expect(aideApports({ ...d, ouv: { annee: 2026, capital: 1 } })).toContain('existait déjà');
    expect(aideBiensDepart(d, true, 2026)).toBe('');
    expect(aideBiensDepart(moitieMoitie(), true, 2026)).toContain('tout seuls');
    expect(aideBiensDepart(moitieMoitie(), false, 2026)).toContain('créée en 2026');
  });

  it('un clic complète avec de l’argent ce qui manque à chacun', () => {
    let d = societe();
    d = faire(d, associe(d, personne('Jean')));
    expect(proposerArgent(d)).toBeNull(); // la moitié des parts n'a pas de propriétaire
    d = faire(d, associe(d, personne('Marie'), avec({ ...CAMIONNETTE, valeur: '2000' })));
    expect(proposerArgent(d)?.montant).toBe(8000);
    d = faire(d, accepterArgent(d));
    expect(d.fiscal.associes?.map((a) => a.apportArgent)).toEqual([5000, 3000]);
    expect(apportsDe(d).juste).toBe(true);
    expect(accepterArgent(d).ok).toBe(false);
  });

  it('la clé d’un associé ne bouge pas quand la liste change', () => {
    let d = moitieMoitie();
    d = faire(d, retirerAssocie(d, 0));
    expect(apportsDe(d).lignes).toMatchObject([{ nom: 'Marie EXEMPLE', nature: 5000 }]);
    // le bien reste à la société quand celui qui l'a apporté part
    d = faire(d, retirerAssocie(d, 0));
    expect(d.immos).toHaveLength(1);
    expect(apportsDe(d)).toMatchObject({ biens: 5000, vide: false });
    expect(apporteurDe(d, d.immos[0]!)).toBe('un ancien associé');
    expect(biensRattachables(d)).toHaveLength(1);
    d = faire(d, associe(d, personne('Paul')));
    expect(d.fiscal.associes?.[0]?.cle).toBe('a3');
  });

  it('des statuts relus ne font pas perdre les apports', () => {
    let d = moitieMoitie();
    const lus = [
      { genre: 'personne', nom: 'EXEMPLE', prenom: 'Marie', parts: 250 },
      { genre: 'personne', nom: 'EXEMPLE', prenom: 'Jean', parts: 250 },
    ];
    d = faire(d, enregistrerStatuts(d, ficheCapital(d), lus, null));
    expect(apportsDe(d).lignes).toMatchObject([
      { nom: 'Marie EXEMPLE', nature: 5000 },
      { nom: 'Jean EXEMPLE', argent: 5000 },
    ]);
  });
});

describe('société créée pendant l’année', () => {
  it('l’argent passe par la banque, le bien entre directement dans l’actif', () => {
    let d = moitieMoitie();
    d = faire(d, enregistrerNouvelle(d, 2026, true));
    expect(d.ouv).toEqual({
      annee: 2026,
      nouvelle: 'oui',
      capital: 10000,
      capitalNonVerse: 10000,
    });
    expect(point(d, 'depart').valeur).toMatch(
      /Société créée en 2026 : 5\s000,00\s€ en argent et 5\s000,00\s€ de biens/,
    );
    const E = entries(d, (x) => !!x).filter((e) => e.d === '2026-01-01');
    expect(E).toMatchObject([
      { j: 'OD', c: '2182', l: 'Apport en nature Camionnette', de: 5000, cr: 0 },
      { j: 'OD', c: '45611', l: 'Apport en nature Camionnette', de: 0, cr: 5000 },
    ]);
    equilibre(d);
    // l'argent arrive : plus personne ne doit rien
    d.banque = [recu('v', 5000)];
    equilibre(d);
    expect(point(d, 'depart').rempli).toBe(true);
    expect(r2(num(d.ouv.capitalNonVerse) + comptes(d, /^45/))).toBe(0);
    // la camionnette s'amortit sur sa valeur d'apport : 5 000 € sur 5 ans
    expect(comptes(d, /^28182/)).toBe(-1000);
    expect(comptes(d, /^68112/)).toBe(1000);
    expect(bilanData(d, 2026)?.P['120']).toBe(10000);
    expect(bilanData(d, 2026)?.A['084']).toBe(5000);
  });

  it('la liasse : le bien est une augmentation de l’année, pas un bien de départ', () => {
    let d = moitieMoitie();
    d = faire(d, enregistrerNouvelle(d, 2026, true));
    d.banque = [recu('v', 5000)];
    const L = liasseComplete(d, 2026);
    const v = (c: string): number => L?.cases.get(c)?.montant ?? 0;
    // 2033-C, matériel de transport : début, augmentations, diminutions, fin
    expect([v('C460'), v('C462'), v('C464'), v('C466')]).toEqual([0, 5000, 0, 5000]);
    expect(v('C552')).toBe(1000);
  });

  it('le capital déjà en banque au départ : seulement l’argent', () => {
    let d = moitieMoitie();
    d = faire(d, enregistrerNouvelle(d, 2026, false));
    expect(d.ouv).toMatchObject({ capital: 10000, banque: 5000, capitalNonVerse: 5000 });
    equilibre(d);
    expect(point(d, 'depart').rempli).toBe(true);
    // la valeur du bien est corrigée : l'argent suit
    d = faire(d, associe(d, personne('Marie'), avec({ ...biensDe(d, 1)[0]!, valeur: '4000' }), 1));
    expect(d.ouv).toMatchObject({ banque: 6000, capitalNonVerse: 4000 });
    expect(d.immos).toHaveLength(1);
    equilibre(d);
    // le capital change : le bien, lui, ne change pas
    d = faire(d, enregistrerCapital(d, { ...ficheCapital(d), capital: '12000' }));
    expect(d.ouv).toMatchObject({ capital: 12000, banque: 8000, capitalNonVerse: 4000 });
    equilibre(d);
    // supprimé depuis les immobilisations : tout le capital redevient de l'argent
    d = appliquer(d, supprimerImmo(d, d.immos[0]!.id));
    expect(d.ouv).toMatchObject({ capital: 12000, banque: 12000 });
    expect(d.ouv.capitalNonVerse).toBeUndefined();
    equilibre(d);
  });

  it('des biens ajoutés après coup, puis retirés', () => {
    for (const dansReleves of [true, false]) {
      let d = societe();
      d = faire(d, associe(d, personne('Jean', { parts: '500' })));
      d = faire(d, enregistrerNouvelle(d, 2026, dansReleves));
      const depart = d.ouv;
      d = faire(d, associe(d, personne('Jean', { parts: '500' }), avec(CAMIONNETTE), 0));
      equilibre(d);
      const id = d.immos[0]!.id;
      const sans = (supprimer: boolean): Dossier =>
        faire(
          d,
          associe(
            d,
            personne('Jean', { parts: '500' }),
            { biens: [], retires: [{ id, supprimer }] },
            0,
          ),
        );
      expect(sans(true).immos).toEqual([]);
      expect(sans(true).ouv).toEqual(depart);
      equilibre(sans(true));
      // détaché seulement : il reste dans les immobilisations
      expect(sans(false).immos).toMatchObject([{ libelle: 'Camionnette', apporteur: '' }]);
      expect(sans(false).ouv).toEqual(depart);
    }
  });

  it('refuse des biens qui valent plus que le capital, ou d’avant l’exercice', () => {
    let d = societe();
    d = faire(d, associe(d, personne('Jean')));
    d = faire(d, enregistrerNouvelle(d, 2026, true));
    const essai = (x: Partial<typeof CAMIONNETTE>): string =>
      refus(associe(d, personne('Jean'), avec({ ...CAMIONNETTE, ...x }), 0));
    expect(essai({ valeur: '10000,01' })).toContain("c'est plus que le capital");
    expect(essai({ date: '2025-12-30' })).toContain('avant le 1er janvier 2026');
    d = faire(d, associe(d, personne('Jean'), avec(CAMIONNETTE), 0));
    const C = ficheCapital(d);
    expect(refus(enregistrerCapital(d, { ...C, capital: '4000' }))).toContain(
      'plus que le capital',
    );
    // apporté avant de répondre « ma société vient d'être créée »
    let e = societe();
    e = faire(e, associe(e, personne('Jean'), avec({ ...CAMIONNETTE, date: '2025-12-30' })));
    expect(refus(enregistrerNouvelle(e, 2026, true))).toContain('30/12/2025');
  });

  it('un stock apporté est le stock de départ des produits', () => {
    let d = societe();
    d = faire(d, associe(d, personne('Jean', { apportArgent: '8000', apportStock: '2000' })));
    d = faire(d, enregistrerNouvelle(d, 2026, true));
    expect(d.ouv.capitalNonVerse).toBe(8000);
    expect(point(d, 'depart')).toMatchObject({ rempli: false, action: 'stock' });
    d.produits = [{ id: 'p', nom: 'Carton', stockInit: 100, coutInit: 20 }];
    d.banque = [recu('v', 8000)];
    expect(point(d, 'depart').rempli).toBe(true);
    equilibre(d);
    // il fait partie du bilan de départ : on ne le perd pas avec l'associé
    expect(refus(retirerAssocie(d, 0))).toContain('de stock');
    d = faire(d, associe(d, personne('Jean', { apportArgent: '10000' }), undefined, 0));
    expect(d.ouv.capitalNonVerse).toBe(10000);
    expect(retirerAssocie(d, 0).ok).toBe(true);
    // un capital apporté seulement en marchandises
    let e = societe();
    e = faire(e, associe(e, personne('Jean', { parts: '500', apportStock: '10000' })));
    e = faire(e, enregistrerNouvelle(e, 2026, true));
    e.produits = [{ id: 'p', nom: 'Carton', stockInit: 100, coutInit: 100 }];
    expect(point(e, 'depart').rempli).toBe(true);
    equilibre(e);
  });

  it('cherche l’argent, pas tout le capital, dans les relevés', () => {
    const d = moitieMoitie();
    d.banque = [recu('client', 10000), recu('v', 5000)];
    expect(versementsCapital(d, 2026).map((v) => v.id)).toEqual(['v']);
    // un virement par associé : il les faut tous
    let e = societe();
    e = faire(e, associe(e, personne('Jean', { apportArgent: '7000' })));
    e = faire(e, associe(e, personne('Marie', { apportArgent: '3000' })));
    e.banque = [recu('1', 7000)];
    expect(versementsCapital(e, 2026)).toEqual([]);
    e.banque = [recu('1', 7000), recu('2', 3000, 'Virement', 'ventes')];
    expect(versementsCapital(e, 2026).map((v) => v.montant)).toEqual([7000, 3000]);
    e = faire(e, enregistrerNouvelle(e, 2026, true));
    expect(point(e, 'depart')).toMatchObject({ rempli: false, action: 'banque' });
    // tout en biens : rien à attendre en banque
    let f = societe();
    f = faire(f, associe(f, personne('Jean'), avec({ ...CAMIONNETTE, valeur: '10000' })));
    f.banque = [recu('client', 10000)];
    expect(versementsCapital(f, 2026)).toEqual([]);
  });
});

describe('taper les montants', () => {
  const saisie = (d: Dossier): Partial<Record<ChampDepart, string>> =>
    Object.fromEntries(departActuel(d, 2026).champs.map((c) => [c.cle, c.valeur]));

  it('société créée dans l’année : les biens sont comptés tout seuls, et elle le reste', () => {
    let d = moitieMoitie();
    d = faire(d, enregistrerNouvelle(d, 2026, true));
    const S = saisie(d);
    // la ligne du capital à verser ne montre que l'argent
    expect(S).toMatchObject({ capital: '10000,00', capitalNonVerse: '5000,00', immoBrut: '' });
    expect(controleDepart(d, 2026, S)).toMatchObject({ equilibre: true });
    const double = controleDepart(d, 2026, { ...S, immoBrut: '5000' });
    expect(double.equilibre).toBe(false);
    expect(double.texte).toContain('sont déjà comptés');
    // la moitié de l'argent était déjà en banque
    const corrige = { ...S, capitalNonVerse: '2500', banque: '2500' };
    d = faire(d, enregistrerDepart(d, 'saisie', 2026, corrige, [], null));
    expect(d.ouv).toEqual({
      annee: 2026,
      nouvelle: 'oui',
      capital: 10000,
      capitalNonVerse: 7500,
      banque: 2500,
    });
    equilibre(d);
    expect(saisie(d)).toMatchObject({ capitalNonVerse: '2500,00', banque: '2500,00' });
    // un bien d'avant l'exercice n'entrerait nulle part
    expect(refus(enregistrerDepart(d, 'saisie', 2027, corrige, [], null))).toContain('Camionnette');
  });

  it('des bénéfices passés : la société existait déjà, ses biens se tapent', () => {
    let d = moitieMoitie();
    d = faire(d, enregistrerNouvelle(d, 2026, true));
    const S = { capital: '10000', ran: '300', immoBrut: '5000', banque: '5300' };
    expect(controleDepart(d, 2026, S).equilibre).toBe(true);
    d = faire(d, enregistrerDepart(d, 'saisie', 2026, S, [], null));
    expect(d.ouv.nouvelle).toBeUndefined();
    // aucun bien compté deux fois
    expect(entries(d, (x) => !!x).some((e) => e.c === '45611')).toBe(false);
    equilibre(d);
  });

  it('société plus ancienne : les apports informent, sans changer un montant', () => {
    let d = societe();
    d = faire(
      d,
      enregistrerDepart(d, 'saisie', 2026, { capital: '10000', banque: '10000' }, [], null),
    );
    const avant = d.ouv;
    d = faire(d, associe(d, personne('Marie'), avec({ ...CAMIONNETTE, date: '2022-05-02' })));
    expect(d.ouv).toEqual(avant);
    expect(alerteBienAncien(d)).toContain(
      '« Matériel et logiciels, prix d’achat » du bilan de départ',
    );
    expect(etatFiscal(d, 2026).alertes).toContain(alerteBienAncien(d));
    expect(entries(d, (x) => !!x).some((e) => e.c === '45611')).toBe(false);
    d.ouv = { annee: 2026, capital: 10000, banque: 5000, immoBrut: 5000 };
    expect(alerteBienAncien(d)).toBe('');
    equilibre(d);
  });
});

describe('depuis les immobilisations', () => {
  it('une fiche peut dire quel associé a apporté le bien', () => {
    let d = societe();
    // un associé d'avant, sans clé
    d.fiscal.associes = [{ genre: 'personne', prenom: 'Jean', nom: 'EXEMPLE', parts: 500 }];
    d = faire(d, enregistrerNouvelle(d, 2026, false));
    const F = ficheImmo(d, null, null, '2026-02-01');
    const S = { ...F, libelle: 'Four', compte: '2154', valeur: '3000', tva: '600' };
    d = faire(d, enregistrerFicheImmo(d, null, S, '', 'a1'));
    expect(d.immos).toMatchObject([{ apporteur: 'a1', horsBanque: false, tva: 0 }]);
    expect(d.ouv).toMatchObject({ banque: 7000, capitalNonVerse: 3000 });
    expect(apportsDe(d).lignes[0]).toMatchObject({ nature: 3000 });
    equilibre(d);
    // acheté finalement, et payé hors banque : un fournisseur à payer, plus d'apport
    const im = d.immos[0]!;
    d = faire(d, enregistrerFicheImmo(d, im, { ...S, horsBanque: true, tva: '' }, '', ''));
    expect(d.immos).toMatchObject([{ apporteur: '', horsBanque: true }]);
    expect(d.ouv).toMatchObject({ banque: 10000 });
    equilibre(d);
    expect(
      refus(enregistrerFicheImmo(d, d.immos[0], { ...S, valeur: '10001' }, '', 'a1')),
    ).toContain('plus que le capital');
    // un achat ordinaire n'est pas touché
    const M = ok(enregistrerFicheImmo(d, null, S, '', '')).modifications;
    expect(M).toHaveLength(1);
    expect(M[0]).not.toHaveProperty('donnees.apporteur');
  });
});

describe('les statuts parlent d’un apport en nature', () => {
  it('seulement s’il est chiffré', () => {
    const lu = (t: string): true | undefined => lireStatuts(t).apportNature;
    expect(
      lu('Apports en nature : Madame EXEMPLE apporte une camionnette évaluée à 5 000 €.'),
    ).toBe(true);
    expect(lu('Il est fait apport en nature d’un four professionnel, évalué à 3 000 euros.')).toBe(
      true,
    );
    expect(lu('Apports en numéraire : 5 000 euros. Apports en nature : néant. Total 5 000 €')).toBe(
      undefined,
    );
    expect(lu('Il n’est fait aucun apport en nature. Le capital est fixé à 5 000 euros.')).toBe(
      undefined,
    );
    expect(lu('Le commissaire évalue chaque apport en nature.')).toBe(undefined);
  });

  it('dans la réponse de l’IA', () => {
    const S = statutsDepuisIa({ forme: 'SARL', apport_en_nature: true });
    expect(S.apportNature).toBe(true);
    expect(statutsDepuisIa({ apport_en_nature: 'oui' }).apportNature).toBeUndefined();
    expect(completerStatuts(lireStatuts('SARL'), S).apportNature).toBe(true);
  });
});
