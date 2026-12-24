import { describe, expect, it } from 'vitest';
import {
  annualData,
  annualTotals,
  bilanData,
  capitalDeLaFiche,
  departActuel,
  dossierVide,
  enregistrerAssocie,
  enregistrerCapital,
  enregistrerDepart,
  enregistrerNouvelle,
  enregistrerOuverture,
  enregistrerStatuts,
  etatFiscal,
  ficheAssocie,
  ficheCapital,
  formeEtCapital,
  lireStatuts,
  manqueAssocie,
  mentionDuBilan,
  mentionForme,
  natureDe,
  proposerStatuts,
  retirerAssocie,
  type Dossier,
  type Modification,
  type PointFiscal,
  type ResultatSaisie,
} from '../src';

/** Applique les réglages rendus par le moteur, comme le fait l'API. */
function appliquer(d: Dossier, M: readonly Modification[]): Dossier {
  const n = { ...d };
  for (const m of M) {
    if (m.op === 'regler') {
      const cle = ({ societe: 'cfg', ouverture: 'ouv', fiscal: 'fiscal' } as const)[
        m.reglage as 'societe' | 'ouverture' | 'fiscal'
      ];
      (n as Record<string, unknown>)[cle] = m.donnees;
    } else if (m.op === 'ajouter') {
      (n as unknown as Record<string, unknown[]>)[m.collection] = [
        ...n[m.collection],
        { id: 'n' + n[m.collection].length, ...m.donnees },
      ];
    } else if (m.op === 'remplacer') {
      (n as unknown as Record<string, unknown[]>)[m.collection] = n[m.collection].map((x) =>
        x.id === m.id ? { id: m.id, ...m.donnees } : x,
      );
    }
  }
  return n;
}
const ok = (R: ResultatSaisie): Extract<ResultatSaisie, { ok: true }> => {
  if (!R.ok) throw new Error(R.message);
  return R;
};
const point = (d: Dossier, cle: string, y = 2026): PointFiscal => {
  const p = etatFiscal(d, y)
    .groupes.flatMap((g) => g.points)
    .find((x) => x.cle === cle);
  if (!p) throw new Error(cle);
  return p;
};

const societe = (): Dossier => ({
  ...dossierVide(),
  cfg: {
    nom: 'Négoce des Essais',
    forme: 'SAS',
    adr: '12 rue des Essais',
    ville: '75011 Paris',
    siret: '12345678900012',
  },
});
const SAISIE = {
  forme: 'SAS',
  capital: '5 000',
  nature: 'actions',
  parts: '500',
  cloture: '12-31',
  premierExercice: '',
};
const ASSOCIE = {
  ...ficheAssocie(undefined),
  nom: 'DUPONT',
  prenom: 'Jean',
  naissance: '1985-03-12',
  naissanceCommune: 'Lyon',
  parts: '500',
  voie: 'rue du Test',
  commune: 'Lyon',
};

describe('le capital se tape une seule fois', () => {
  it('mention des factures', () => {
    expect(formeEtCapital('SAS au capital de 5 000 €')).toEqual({ forme: 'SAS', capital: 5000 });
    expect(formeEtCapital('SARL, au capital social de 1.500,50 euros')).toEqual({
      forme: 'SARL',
      capital: 1500.5,
    });
    expect(formeEtCapital('SASU')).toEqual({ forme: 'SASU', capital: null });
    expect(mentionForme('SAS au capital de 1 €', 12000)).toBe('SAS au capital de 12 000 €');
    expect(mentionForme('', 12000)).toBe('');
  });

  it('actions ou parts, selon la forme', () => {
    for (const f of ['SAS', 'SASU', 'SA', 'Société par actions simplifiée']) {
      expect(natureDe(f), f).toBe('actions');
    }
    for (const f of ['SARL', 'EURL', 'SCI', 'SNC', '']) expect(natureDe(f), f).toBe('parts');
  });

  it('va dans le bilan et sur les factures, dans les deux sens', () => {
    const d = societe();
    const n = appliquer(d, ok(enregistrerCapital(d, SAISIE)).modifications);
    expect(n.cfg.forme).toBe('SAS au capital de 5 000 €');
    expect(n.cfg.nom).toBe('Négoce des Essais');
    // seul dans le bilan de départ, il ferait un bilan bancal : il attend le reste
    expect(n.ouv).toEqual({});
    expect(point(n, 'capital')).toMatchObject({ rempli: true, source: 'Tapé par toi' });
    expect(n.fiscal).toEqual({
      nature: 'actions',
      parts: 500,
      cloture: '12-31',
      sources: { capital: 'saisie', parts: 'saisie', cloture: 'saisie' },
    });
    // le bilan de départ est commencé : le capital y va aussi
    n.ouv = { annee: 2026, banque: 5000 };
    expect(appliquer(n, ok(enregistrerCapital(n, SAISIE)).modifications).ouv).toEqual({
      annee: 2026,
      banque: 5000,
      capital: 5000,
    });
    // changé dans la fiche de la société : le bilan suit ; la même fiche enregistrée ne change rien
    n.ouv.capital = 5000;
    const F = appliquer(n, capitalDeLaFiche(n, 'SAS au capital de 8 000 €'));
    expect(F.ouv.capital).toBe(8000);
    expect(capitalDeLaFiche(n, 'SAS')).toEqual([]);
    n.ouv.capital = 4000;
    expect(capitalDeLaFiche(n, 'SAS au capital de 5 000 €')).toEqual([]);
    // changé dans le bilan de départ : la mention des factures suit
    expect(appliquer(n, mentionDuBilan(n, 9000)).cfg.forme).toBe('SAS au capital de 9 000 €');
    expect(mentionDuBilan(n, 4000)).toEqual([]);
    expect(mentionDuBilan(d, 9000)).toEqual([]);
  });

  it('refuse une forme vide ou des nombres impossibles', () => {
    const d = societe();
    expect(enregistrerCapital(d, { ...SAISIE, forme: ' ' }).ok).toBe(false);
    expect(enregistrerCapital(d, { ...SAISIE, capital: 'abc' }).ok).toBe(false);
    expect(enregistrerCapital(d, { ...SAISIE, parts: '1,5' }).ok).toBe(false);
  });

  it('le formulaire du bilan d’ouverture garde ce qu’il ne montre pas', () => {
    const avant = { nouvelle: 'oui', capitalNonVerse: 5000, tiers: [{ compte: '411', nom: 'X' }] };
    const M = ok(enregistrerOuverture({ annee: '2026', capital: '5000' }, avant)).modifications[0];
    expect(M).toMatchObject({ donnees: { annee: 2026, capital: 5000, ...avant } });
  });
});

describe('associés', () => {
  it('ajout, modification, retrait', () => {
    let d = societe();
    d = appliquer(d, ok(enregistrerAssocie(d, null, ASSOCIE, '2026-06-01')).modifications);
    // le total des parts suit tant que personne ne l'a donné
    expect(d.fiscal.parts).toBe(500);
    expect(d.fiscal.associes).toHaveLength(1);
    expect(d.fiscal.sources?.associes).toBe('saisie');
    const holding = {
      ...ficheAssocie(undefined),
      genre: 'societe',
      nom: 'Holding',
      siren: '111 222 333',
      forme: 'SARL',
      parts: '100',
    };
    d = appliquer(d, ok(enregistrerAssocie(d, null, holding, '2026-06-01')).modifications);
    // les champs d'une personne ne restent pas sur une société
    expect(d.fiscal.associes?.[1]).toEqual({
      genre: 'societe',
      nom: 'Holding',
      forme: 'SARL',
      siren: '111222333',
      parts: 100,
      pays: 'France',
    });
    d = appliquer(d, [retirerAssocie(d, 0)]);
    expect(d.fiscal.associes?.map((a) => a.nom)).toEqual(['Holding']);
  });

  it('refuse ce qui est impossible', () => {
    const d = societe();
    const essai = (x: Partial<typeof ASSOCIE>): boolean =>
      enregistrerAssocie(d, null, { ...ASSOCIE, ...x }, '2026-06-01').ok;
    expect(essai({ nom: '' })).toBe(false);
    expect(essai({ parts: '0' })).toBe(false);
    expect(essai({ parts: '2,5' })).toBe(false);
    expect(essai({ naissance: '2027-01-01' })).toBe(false);
    expect(essai({ genre: 'societe', siren: '12' })).toBe(false);
  });

  it('l’identité complète n’est demandée qu’à partir de 10 % du capital', () => {
    expect(manqueAssocie({ nom: 'PETIT', parts: 9 }, 100)).toEqual([]);
    expect(manqueAssocie({ nom: 'GRAND', parts: 10 }, 100)).toEqual([
      'prénom',
      'date de naissance',
      'ville de naissance',
      'adresse',
    ]);
    expect(manqueAssocie({ genre: 'societe', nom: 'H', parts: 50, pays: 'Belgique' }, 100)).toEqual(
      ['forme juridique', 'adresse'],
    );
  });
});

describe('statuts lus puis validés', () => {
  const S = lireStatuts(
    'Société par actions simplifiée. Le capital social est fixé à 5 000 euros, divisé en 500 actions. ' +
      "L'exercice social se termine le 31 décembre. Monsieur Jean DUPONT, né le 12 mars 1985 à Lyon (69), demeurant 1 rue du Test, 69003 Lyon.",
  );
  const doc = {
    fichier: {
      id: 'f'.repeat(32) + '.pdf',
      name: 'statuts.pdf',
      type: 'application/pdf',
      size: 10,
    },
    maintenant: '2026-06-01T10:00:00.000Z',
    aujourdhui: '2026-06-01',
  };

  it('propose, signale ce qui change, enregistre et range le document', () => {
    let d = societe();
    d.cfg.forme = 'SAS, société par actions simplifiée au capital de 1 000 €';
    const P = proposerStatuts(d, S);
    // le libellé choisi pour les factures est gardé
    expect(P.saisie.forme).toBe('SAS, société par actions simplifiée');
    expect(P.saisie.capital).toBe('5 000');
    expect(P.avant).toEqual({ capital: '1 000 €' });
    expect(P.absents).toEqual([]);
    d = appliquer(d, ok(enregistrerStatuts(d, P.saisie, S.associes, doc)).modifications);
    expect(d.cfg.forme).toBe('SAS, société par actions simplifiée au capital de 5 000 €');
    expect(d.fiscal.sources).toEqual({
      capital: 'statuts',
      parts: 'statuts',
      cloture: 'statuts',
      associes: 'statuts',
    });
    expect(d.documents).toMatchObject([{ type: 'statuts', nom: 'Statuts à jour', archive: false }]);
    // relu une seconde fois : pas de doublon ; une nouvelle version archive l'ancienne
    d = appliquer(d, ok(enregistrerStatuts(d, P.saisie, null, doc)).modifications);
    expect(d.documents).toHaveLength(1);
    const v2 = { ...doc, fichier: { ...doc.fichier, id: 'e'.repeat(32) + '.pdf' } };
    d = appliquer(d, ok(enregistrerStatuts(d, P.saisie, null, v2)).modifications);
    expect(d.documents.map((x) => x.archive)).toEqual([true, false]);
    expect(d.fiscal.associes).toHaveLength(1);
  });

  it('dit ce qui n’a pas été trouvé', () => {
    const P = proposerStatuts(societe(), lireStatuts('rien'));
    expect(P.absents).toHaveLength(5);
    expect(P.saisie.forme).toBe('SAS');
  });
});

describe('société créée pendant l’année', () => {
  const versement = (lien: string) => ({
    id: 'b1',
    date: '2026-02-03',
    libelle: 'Dépôt de capital',
    montant: 5000,
    lien: { type: 'other' as const, id: lien },
  });

  it.each(['perso', '4561'])(
    'le capital arrivé sur un relevé (classé %s) n’est pas compté deux fois',
    (compte) => {
      let d = societe();
      d = appliquer(d, ok(enregistrerCapital(d, SAISIE)).modifications);
      d = appliquer(d, ok(enregistrerNouvelle(d, 2026, true)).modifications);
      d.banque = [versement(compte)];
      const B = bilanData(d, 2026);
      expect(B?.A['084']).toBe(5000);
      expect(B?.A['072']).toBe(0);
      expect(B?.P['120']).toBe(5000);
      expect(B?.P['172']).toBe(0);
      expect(B?.ecart).toBe(0);
      // même chose dans les comptes annuels, à l'ouverture comme à la clôture
      for (const y of [2025, 2026]) {
        const T = annualTotals(annualData(d, y, 2026));
        expect(T?.actif, String(y)).toBe(5000);
        expect(T?.passif, String(y)).toBe(5000);
      }
      expect(point(d, 'depart')).toMatchObject({ rempli: true });
      expect(point(d, 'bilan')).toMatchObject({ rempli: true, source: 'Calculé' });
    },
  );

  it('le capital déjà en banque au départ', () => {
    let d = societe();
    expect(enregistrerNouvelle(d, 2026, false).ok).toBe(false);
    d = appliquer(d, ok(enregistrerCapital(d, SAISIE)).modifications);
    d = appliquer(d, ok(enregistrerNouvelle(d, 2026, false)).modifications);
    expect(bilanData(d, 2026)).toMatchObject({ ecart: 0, banque: 5000 });
    // le capital est corrigé : le départ suit
    d = appliquer(d, ok(enregistrerCapital(d, { ...SAISIE, capital: '6000' })).modifications);
    expect(d.ouv).toMatchObject({ capital: 6000, banque: 6000 });
  });

  it('un versement mal classé est signalé, avec le geste à faire', () => {
    let d = societe();
    d = appliquer(d, ok(enregistrerCapital(d, SAISIE)).modifications);
    d = appliquer(d, ok(enregistrerNouvelle(d, 2026, true)).modifications);
    d.banque = [versement('ventes')];
    expect(point(d, 'depart')).toMatchObject({
      rempli: false,
      action: 'banque',
      manque: expect.stringContaining("Apport ou retrait d'associé") as string,
    });
  });
});

describe('où en est le dossier', () => {
  it('compte ce qui est rempli et dit ce qui manque', () => {
    let d = societe();
    const E = etatFiscal(d, 2026);
    expect(E.total).toBe(10);
    expect(E.remplis).toBe(3);
    expect(E.phrase).toBe('3 informations remplies sur 10');
    expect(point(d, 'associes').manque).toContain('Dépose les statuts');

    d = appliquer(d, ok(enregistrerCapital(d, SAISIE)).modifications);
    expect(point(d, 'depart')).toMatchObject({ rempli: false, action: 'depart' });
    // le capital seul ne fait pas un bilan de départ, et il est proposé quand on le tape à la main
    expect(point({ ...d, ouv: { capital: 5000 } }, 'depart').rempli).toBe(false);
    expect(departActuel(d, 2026).champs[0]).toMatchObject({ cle: 'capital', valeur: '5000,00' });
    d = appliquer(
      d,
      ok(enregistrerAssocie(d, null, { ...ASSOCIE, parts: '300' }, '2026-06-01')).modifications,
    );
    expect(point(d, 'associes').manque).toContain('300 actions en tout');
    d = appliquer(d, ok(enregistrerAssocie(d, 0, ASSOCIE, '2026-06-01')).modifications);
    expect(point(d, 'associes')).toMatchObject({ rempli: true, valeur: 'Jean DUPONT' });

    d = appliquer(
      d,
      ok(
        enregistrerDepart(
          d,
          'fec',
          2026,
          { capital: '5000', ran: '1000', banque: '6000' },
          [],
          null,
        ),
      ).modifications,
    );
    expect(point(d, 'depart')).toMatchObject({ rempli: true, source: 'Lu dans le FEC' });
    // la source du capital reste celle des statuts ou de la saisie
    expect(point(d, 'capital').source).toBe('Tapé par toi');
    d.banque = [
      {
        id: 'b1',
        date: '2026-01-10',
        libelle: 'x',
        montant: -10,
        lien: { type: 'other', id: 'frais' },
      },
    ];
    expect(etatFiscal(d, 2026)).toMatchObject({
      remplis: 10,
      phrase: 'Tout est rempli.',
      alertes: [],
    });
    d.banque.push({ id: 'b2', date: '2026-01-11', libelle: 'y', montant: -30 });
    expect(point(d, 'banque').manque).toContain('30,00');
  });

  it('une entreprise individuelle n’a ni parts ni associés', () => {
    const d = societe();
    d.cfg.forme = 'EI, entreprise individuelle';
    expect(etatFiscal(d, 2026).total).toBe(8);
  });

  it('prévient quand l’exercice n’est pas l’année civile', () => {
    const d = societe();
    d.cfg.creation = '2025-10-01';
    d.fiscal = { cloture: '06-30', premierExercice: '2026-06-30' };
    expect(etatFiscal(d, 2026).alertes).toHaveLength(2);
    expect(ficheCapital(d).cloture).toBe('06-30');
  });

  it('avant le premier exercice, montre le premier exercice', () => {
    const d = societe();
    d.ouv = { annee: 2026, capital: 1000, banque: 1000 };
    expect(etatFiscal(d, 2024).annee).toBe(2026);
  });
});
