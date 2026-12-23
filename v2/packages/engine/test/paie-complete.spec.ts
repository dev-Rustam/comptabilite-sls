import { describe, expect, it } from 'vitest';
import {
  type Bulletin,
  type Dossier,
  type LigneBanque,
  type Modification,
  type ResultatSaisie,
  type Salarie,
  CHAMPS_SALARIE,
  CHAMPS_SALARIE_V2,
  bulletinDuMois,
  chercherLignes,
  checks,
  debutPeriodeConges,
  dossierVide,
  ecartPaiements,
  ecranPaie,
  enregistrerBulletinComplet,
  enregistrerBulletinSimple,
  enregistrerDsn,
  enregistrerFiche,
  eur,
  ficheComplete,
  lireModele,
  matricule,
  matriculeSuivant,
  modeleMatricule,
  nouvellesVariables,
  proposerVirements,
  r2,
  relierVirements,
  resumeSuivi,
  suiviPaie,
  virementsBulletin,
} from '../src';

const SAL: Salarie = {
  id: 's1',
  nom: 'Dupont Marie',
  emploi: 'Vendeuse',
  contrat: 'CDI',
  statut: 'noncadre',
  entree: '2026-01-05',
  naissance: '1990-04-12',
  secu: '2 90 04 00 000 000 00',
  salaireBase: 2000,
  heures: 151.67,
};
const dossier = (plus: Partial<Dossier> = {}): Dossier => ({
  ...dossierVide(),
  salaries: [SAL],
  ...plus,
});
const donnees = (m: Modification | undefined): Record<string, unknown> => {
  if (m?.op !== 'ajouter' && m?.op !== 'remplacer' && m?.op !== 'modifier') throw new Error('op');
  return m.donnees as Record<string, unknown>;
};
const accepte = (R: ResultatSaisie): Modification[] => {
  if (!R.ok) throw new Error(R.message);
  return R.modifications;
};
/** Fait et range le bulletin d'un mois. */
function faire(
  d: Dossier,
  sal: Salarie,
  mois: string,
  plus: { hs25?: number; pris?: number } = {},
) {
  const v = { ...nouvellesVariables(mois + '-01'), hs25: plus.hs25 ?? 0 };
  const { bulletin } = enregistrerBulletinComplet(d, sal, v, { acquis: 2.5, pris: plus.pris ?? 0 });
  const x: Bulletin = { ...bulletin, id: 'b' + mois };
  return { d: { ...d, paie: [...d.paie.filter((p) => p.id !== x.id), x] }, x };
}

describe('matricules', () => {
  it('préfixe et numéro, ou numéro seul', () => {
    expect([1, 2, 1000].map((n) => matricule(undefined, n))).toEqual([
      'EMP001',
      'EMP002',
      'EMP1000',
    ]);
    expect(matricule(modeleMatricule('', 1), 7)).toBe('7');
    expect(matricule(modeleMatricule('', 4), 7)).toBe('0007');
    expect(matricule(modeleMatricule(' S-', 2), 7)).toBe('S-07');
    expect(lireModele('EMP000')).toEqual({ prefixe: 'EMP', chiffres: 3 });
    // un modèle abîmé revient à celui d'origine
    expect(lireModele('EMP')).toEqual({ prefixe: 'EMP', chiffres: 3 });
  });

  it('le suivant ne reprend jamais un numéro déjà donné, même celui d’un salarié supprimé', () => {
    expect(matriculeSuivant(dossier())).toBe('EMP001');
    const d = dossier({
      salaries: [{ ...SAL, matricule: 'EMP002' }],
      paie: [{ id: 'p', mois: '2025-01', fiche: { matricule: 'EMP009' } }],
    });
    expect(matriculeSuivant(d)).toBe('EMP010');
    expect(matriculeSuivant({ ...d, cfg: { matricule: '0' } })).toBe('1');
  });
});

describe('fiche d’un salarié', () => {
  const saisie = (d: Dossier, x: Salarie | null): Record<string, string> =>
    Object.fromEntries(
      ficheComplete(d, x).groupes.flatMap((g) => g.champs.map((c) => [c.cle, c.valeur])),
    );

  it('chaque champ est dans un groupe et un seul', () => {
    const vus = ficheComplete(dossier(), null).groupes.flatMap((g) => g.champs.map((c) => c.cle));
    expect([...vus].sort()).toEqual(
      [...CHAMPS_SALARIE, ...CHAMPS_SALARIE_V2].map((c) => c.cle).sort(),
    );
  });

  it('un nouveau salarié reçoit le matricule suivant, unique dans la société', () => {
    const d = dossier({ salaries: [{ ...SAL, matricule: 'EMP001' }] });
    const s: Record<string, string> = {
      ...saisie(d, null),
      nom: 'Martin Paul',
      adr: '1 rue des Essais',
      ville: '75000 Paris',
    };
    expect(s.matricule).toBe('EMP002');
    expect(donnees(accepte(enregistrerFiche(d, null, s, false))[0])).toMatchObject({
      matricule: 'EMP002',
      adr: '1 rue des Essais',
      ville: '75000 Paris',
    });
    expect(
      donnees(accepte(enregistrerFiche(d, null, { ...s, matricule: '' }, false))[0]),
    ).toMatchObject({ matricule: 'EMP002' });
    expect(enregistrerFiche(d, null, { ...s, matricule: 'emp001' }, false)).toEqual({
      ok: false,
      message: 'Le matricule emp001 est déjà celui de Dupont Marie',
    });
  });

  it('les champs définitifs remplis ne changent plus, sauf par un super administrateur', () => {
    const x: Salarie = { ...SAL, matricule: 'EMP001' };
    const d = dossier({ salaries: [x] });
    const F = ficheComplete(d, x);
    expect(
      F.groupes.flatMap((g) => g.champs.filter((c) => c.verrouille).map((c) => c.cle)).sort(),
    ).toEqual(['entree', 'matricule', 'naissance', 'secu']);
    const s = { ...saisie(d, x), adr: '2 rue Neuve', statut: 'cadre' };
    expect(donnees(accepte(enregistrerFiche(d, x, s, false))[0])).toMatchObject({
      adr: '2 rue Neuve',
      statut: 'cadre',
      entree: '2026-01-05',
    });
    // les espaces d'un n° de Sécurité sociale ne comptent pas
    expect(enregistrerFiche(d, x, { ...s, secu: '290040000000000' }, false).ok).toBe(true);
    const faux = { ...s, entree: '2026-02-05', naissance: '1991-04-12' };
    expect(enregistrerFiche(d, x, faux, false)).toEqual({
      ok: false,
      message:
        "La date d'entrée, la date de naissance sont définitifs : seul un super administrateur peut corriger.",
    });
    expect(enregistrerFiche(d, x, faux, true).ok).toBe(true);
    // un champ encore vide se remplit
    const vide: Salarie = { ...x, naissance: '' };
    expect(
      ficheComplete(d, vide).groupes[0]?.champs.find((c) => c.cle === 'naissance'),
    ).toMatchObject({ verrouille: false });
    expect(enregistrerFiche(d, vide, s, false).ok).toBe(true);
  });

  it('une DSN garde les champs définitifs, les congés et les virements', () => {
    const x: Salarie = { ...SAL, matricule: 'EMP001' };
    const vieux: Bulletin = { id: 'p1', mois: '2026-03', congesPris: 3, virements: ['v'] };
    const d = dossier({ salaries: [x], paie: [vieux] });
    const R = {
      ok: true as const,
      titre: '',
      lignes: [
        {
          salarie: { id: 's1', creation: false, donnees: { ...SAL, naissance: '1980-01-01' } },
          bulletin: { id: 'p1', donnees: { mois: '2026-03', salId: 's1' } },
          message: '',
        },
        {
          salarie: { id: 's2', creation: true, donnees: { nom: 'Martin Paul' } },
          bulletin: null,
          message: '',
        },
        {
          salarie: { id: 's3', creation: true, donnees: { nom: 'Durand Luc' } },
          bulletin: null,
          message: '',
        },
      ],
    } as unknown as Parameters<typeof enregistrerDsn>[1];
    const L = enregistrerDsn(d, R, false).map(donnees);
    expect(L[0]?.naissance).toBe('1990-04-12');
    expect(L[1]).toMatchObject({ congesPris: 3, virements: ['v'], fiche: { statut: 'noncadre' } });
    expect([L[2]?.matricule, L[3]?.matricule]).toEqual(['EMP002', 'EMP003']);
    expect(donnees(enregistrerDsn(d, R, true)[0]).naissance).toBe('1980-01-01');
  });
});

describe('numéro, congés et cumuls du bulletin', () => {
  it('la période de congés commence le 1er juin, ou le 1er avril avec une caisse', () => {
    expect(debutPeriodeConges('2026-05', false)).toBe('2025-06');
    expect(debutPeriodeConges('2026-06', false)).toBe('2026-06');
    expect(debutPeriodeConges('2026-03', true)).toBe('2025-04');
    expect(debutPeriodeConges('2026-04', true)).toBe('2026-04');
  });

  it('se comptent d’après les bulletins enregistrés', () => {
    let d = dossier();
    const X: Bulletin[] = [];
    for (const [mois, plus] of [
      ['2026-04', { hs25: 4 }],
      ['2026-05', { pris: 2 }],
      ['2026-06', {}],
      ['2026-07', { pris: 1.5 }],
    ] as const) {
      const R = faire(d, SAL, mois, plus);
      d = R.d;
      X.push(R.x);
    }
    const [avril, mai, , juillet] = X as [Bulletin, Bulletin, Bulletin, Bulletin];
    const S = suiviPaie(d, SAL, juillet);
    const somme = (f: (x: Bulletin) => unknown): number =>
      r2(X.reduce((s, x) => s + Number(f(x)), 0));
    expect(S.numero).toBe(4);
    expect(S.cumuls).toEqual({
      brut: somme((x) => x.brut),
      net: somme((x) => x.net),
      netImp: somme((x) => x.detail?.netImp),
      heures: r2(4 * 151.67 + 4),
    });
    // depuis le 1er juin : 2 mois acquis, 1,5 jour pris ; en tout il reste 10 − 3,5
    expect(S.conges).toEqual({
      debut: '2026-06-01',
      acquis: 5,
      pris: 1.5,
      restants: 6.5,
      caisse: false,
    });
    expect(suiviPaie(d, SAL, avril)).toMatchObject({ numero: 1, cumuls: { brut: avril.brut } });
    // refaire un mois ne le compte pas deux fois
    const encore = enregistrerBulletinComplet(d, SAL, nouvellesVariables('2026-05-01'), {
      acquis: 2.5,
      pris: 0,
    });
    expect(encore.modifications[0]).toMatchObject({ op: 'remplacer', id: mai.id });
    expect(suiviPaie(d, SAL, encore.bulletin)).toMatchObject({
      numero: 2,
      conges: { restants: 5 },
    });
    // une autre année repart de zéro, sauf le numéro et les congés
    const janvier = faire(d, SAL, '2027-01');
    expect(suiviPaie(janvier.d, SAL, janvier.x)).toMatchObject({
      numero: 5,
      annee: 2027,
      cumuls: { brut: janvier.x.brut },
      conges: { restants: 9 },
    });
    // le mois rouvert reprend ce qui y était tapé
    expect(bulletinDuMois(d, SAL, '2026-04').variables.hs25).toBe(4);
    expect(bulletinDuMois(d, SAL, '2026-05').conges).toEqual({ acquis: 2.5, pris: 2 });
    expect(bulletinDuMois(d, SAL, '2026-09')).toEqual({
      variables: nouvellesVariables('2026-09-01'),
      conges: { acquis: 2.5, pris: 0 },
    });
    expect(bulletinDuMois(d, { ...SAL, contrat: 'Stage' }, '2026-09').conges.acquis).toBe(0);
  });

  it('ajoute ce que le salarié avait avant, l’année donnée seulement', () => {
    const sal: Salarie = {
      ...SAL,
      repriseBulletins: 14,
      repriseConges: 8.5,
      repriseAnnee: 2026,
      repriseBrut: 4000,
      repriseNet: 3000,
      repriseImposable: 3200.5,
      repriseHeures: 303.34,
    };
    const { d, x } = faire(dossier({ salaries: [sal] }), sal, '2026-03');
    const S = suiviPaie(d, sal, x);
    expect(S.numero).toBe(15);
    expect(S.conges.restants).toBe(11);
    expect(S.cumuls).toEqual({
      brut: 6000,
      net: r2(3000 + Number(x.net)),
      netImp: r2(3200.5 + Number(x.detail?.netImp)),
      heures: 455.01,
    });
    const suivante = faire(d, sal, '2027-01');
    expect(suiviPaie(suivante.d, sal, suivante.x).cumuls.brut).toBe(2000);
  });

  it('un bulletin recopié compte ; sans net imposable, ce cumul est « à compléter »', () => {
    const simple = {
      mois: '2026-01',
      salarie: ' dupont  marie',
      brut: 1000,
      net: 780,
      pas: 0,
      cotSal: '',
      cotPat: 100,
    };
    const recopie = (plus: object): Bulletin => ({
      id: 't1',
      ...donnees(accepte(enregistrerBulletinSimple(null, { ...simple, ...plus }))[0]),
    });
    const d1 = dossier({ paie: [recopie({}), { id: 'autre', mois: '2026-01', salarie: 'Paul' }] });
    const { d, x } = faire(d1, SAL, '2026-02');
    const S = suiviPaie(d, SAL, x);
    expect(S).toMatchObject({
      numero: 2,
      cumuls: { brut: 3000, netImp: null, heures: null },
      aCompleter: ['2026-01'],
    });
    expect(resumeSuivi(S, eur)).toContainEqual(['Cumul imposable', 'à compléter']);
    const complet = { ...d, paie: [recopie({ netImp: '800,10', heures: '75' }), x] };
    const T = suiviPaie(complet, SAL, x);
    expect(T.aCompleter).toEqual([]);
    expect(T.cumuls.netImp).toBe(r2(800.1 + Number(x.detail?.netImp)));
    expect(T.cumuls.heures).toBe(226.67);
  });

  it('le bulletin garde l’adresse du jour où il est fait', () => {
    const sal = { ...SAL, adr: '1 rue des Essais', matricule: 'EMP001', anciennete: '2020-02-01' };
    expect(faire(dossier(), sal, '2026-03').x.fiche).toEqual({
      adr: '1 rue des Essais',
      emploi: 'Vendeuse',
      statut: 'noncadre',
      matricule: 'EMP001',
      entree: '2026-01-05',
      anciennete: '2020-02-01',
      secu: SAL.secu,
    });
  });
});

describe('virement d’un salaire', () => {
  const b = (id: string, date: string, montant: number, libelle: string): LigneBanque => ({
    id,
    date,
    montant,
    libelle,
  });
  const { d: d0, x } = faire(dossier(), SAL, '2026-03');
  const net = Number(x.net);
  const banque = [
    b('acompte', '2026-03-15', -500, 'VIR ACOMPTE DUPONT'),
    b('solde', '2026-04-28', -r2(net - 500 - 0.03), 'VIR SEPA MARIE DUPONT'),
    b('presque', '2026-04-02', -r2(net + 0.04), 'VIREMENT EMIS'),
    b('loin', '2026-12-02', -net, 'VIR DUPONT'),
    b('autre', '2026-04-02', -99, 'CB ESSAI'),
    b('recu', '2026-04-02', net, 'VIR RECU DUPONT'),
  ];
  const d: Dossier = { ...d0, banque };
  const manque = (z: Dossier): boolean =>
    checks(z, 2026, '2026-12-31').C.some((c) => c.txt.includes('sans virement retrouvé'));

  it('propose par montant et par nom, dans les trois mois', () => {
    expect(virementsBulletin(d, x).etat.texte).toBe('Pas trouvé');
    expect(manque(d)).toBe(true);
    expect(proposerVirements(d, x).map((p) => [p.b.id, p.raisons])).toEqual([
      ['acompte', ['nom du salarié']],
      ['solde', ['nom du salarié']],
      ['presque', [expect.stringMatching(/^à 0,04.€ près$/)]],
    ]);
  });

  it('relie plusieurs virements, dit l’écart, et les classe en salaires', () => {
    const L = accepte(relierVirements(d, x, ['acompte', 'solde']));
    expect(L).toEqual([
      {
        op: 'modifier',
        collection: 'paie',
        id: x.id,
        donnees: { virements: ['acompte', 'solde'] },
      },
      ...['acompte', 'solde'].map((id) => ({
        op: 'modifier',
        collection: 'banque',
        id,
        donnees: { lien: { type: 'other', id: 'salaire' } },
      })),
    ]);
    const relie = { ...x, virements: ['acompte', 'solde'] };
    const apres: Dossier = { ...d, paie: [relie] };
    expect(ecranPaie(apres, 2026).lignes[0]?.etat).toEqual({
      niveau: 'alerte',
      texte: expect.stringMatching(/^2 virements · il manque 0,03.€$/) as unknown,
    });
    expect(manque(apres)).toBe(false);
    // ils ne servent plus à un autre bulletin
    const second = faire(apres, SAL, '2026-04');
    expect(proposerVirements(second.d, second.x).map((p) => p.b.id)).toEqual(['presque']);
    expect(relierVirements(second.d, second.x, ['solde']).ok).toBe(false);
    // refaire le bulletin garde ses virements
    const refait = enregistrerBulletinComplet(apres, SAL, nouvellesVariables('2026-03-01'), {
      acquis: 2.5,
      pris: 0,
    });
    expect(refait.bulletin.virements).toEqual(['acompte', 'solde']);
    // des virements supprimés de la banque : retour à la recherche automatique
    expect(virementsBulletin({ ...apres, banque: [] }, relie).etat.texte).toBe('Pas trouvé');
  });

  it('écart et recherche', () => {
    const texte = (du: number, ...m: number[]): string =>
      ecartPaiements(
        du,
        m.map((v, i) => b('e' + i, '2026-01-01', -v, '')),
      ).etiquette.texte.replace(/\s/g, ' ');
    expect(texte(100, 33.33, 66.67)).toBe('Payé en entier');
    expect(texte(100, 99.97)).toBe('Il manque 0,03 €');
    expect(texte(100, 102)).toBe('2,00 € de trop');
    const trouve = (t: string): string[] => chercherLignes(banque, t).map((l) => l.id);
    expect(trouve('marie dupont')).toEqual(['solde']);
    expect(trouve('500')).toEqual(['acompte']);
    expect(trouve('500,00 €')).toEqual(['acompte']);
    expect(trouve('02/04/2026')).toEqual(['presque', 'autre', 'recu']);
    expect(trouve(' ')).toHaveLength(6);
  });
});
