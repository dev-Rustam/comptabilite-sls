import { describe, expect, it } from 'vitest';
import {
  dossierVide,
  enregistrerDsn,
  importDsn,
  parseDsn,
  r2,
  resumeImportDsn,
  type Dossier,
  type ImportDsn,
  type Modification,
  type Salarie,
} from '../src';

/** Des personnes, des dates et des montants inventés : seules Lina et Marc ont un numéro. */
interface Personne {
  nom: string;
  prenoms: string;
  sexe: '01' | '02';
  naissance: string;
  nir?: string;
  base: number;
  matricule?: string;
  tauxAt?: string;
}
const LINA = '2000000000001';
const MARC = '1000000000002';
const PERSONNES: Personne[] = [
  { nom: 'ALPHA', prenoms: 'BRUNO', sexe: '01', naissance: '01011990', base: 2100 },
  { nom: 'BRAVO', prenoms: 'MARC', sexe: '01', naissance: '02021991', nir: MARC, base: 2200 },
  { nom: 'CHARLIE', prenoms: 'Lina', sexe: '02', naissance: '03031992', nir: LINA, base: 2300 },
  { nom: 'DELTA', prenoms: 'PAUL', sexe: '01', naissance: '04041993', base: 2400 },
  { nom: 'ECHO', prenoms: 'JEAN LUC', sexe: '01', naissance: '05051994', base: 2500 },
];

/** Une DSN dans l'ordre de la norme : chaque personne, son contrat, son versement, sa paie. */
function dsn(personnes: readonly Personne[], paye = true, mois = '03'): string {
  const L = ["S20.G00.05.001,'01'", `S20.G00.05.005,'01${mois}2026'`, "S21.G00.06.001,'123456789'"];
  personnes.forEach((p, i) => {
    if (p.nir) L.push(`S21.G00.30.001,'${p.nir}'`);
    L.push(
      `S21.G00.30.002,'${p.nom}'`,
      `S21.G00.30.004,'${p.prenoms}'`,
      `S21.G00.30.005,'${p.sexe}'`,
      `S21.G00.30.006,'${p.naissance}'`,
      ...(p.matricule ? [`S21.G00.30.019,'${p.matricule}'`] : []),
      `S21.G00.30.020,'NUMERO-TEMPORAIRE-${i}'`,
      "S21.G00.40.001,'01022026'",
      `S21.G00.40.006,'${p.nom === 'CHARLIE' ? 'COMPTABLE' : 'VENDEUR'}'`,
      "S21.G00.40.007,'01'",
      ...(p.tauxAt ? [`S21.G00.40.043,'${p.tauxAt}'`] : []),
      "S21.G00.50.001,'31032026'",
      "S21.G00.50.006,'0.00'",
    );
    for (const type of ['001', '002', '003', '010']) {
      L.push(
        `S21.G00.51.001,'01${mois}2026'`,
        `S21.G00.51.002,'28${mois}2026'`,
        `S21.G00.51.011,'${type}'`,
        `S21.G00.51.013,'${(paye || type === '010' ? p.base : 0).toFixed(2)}'`,
      );
    }
  });
  return L.join('\r\n') + '\r\n';
}

const NOMS = PERSONNES.map((p) => `${p.nom} ${p.prenoms}`);
const TOTAL = 11500;
type Reussi = Extract<ImportDsn, { ok: true }>;
function importer(d: Dossier, texte: string, administrateur = true): Reussi {
  let rang = 0;
  const R = importDsn(d, parseDsn(texte), 'dsn.txt', () => 'n' + ++rang, administrateur);
  if (!R.ok) throw new Error(R.erreur);
  return R;
}
/** Le dossier après l'enregistrement de l'import. */
function apres(d: Dossier, lot: readonly Modification[]): Dossier {
  const suite = { ...d, salaries: [...d.salaries], paie: [...d.paie] };
  lot.forEach((m, i) => {
    if (m.op === 'regler' && m.reglage === 'taux') {
      suite.taux = m.donnees;
      return;
    }
    if (m.op !== 'ajouter' && m.op !== 'remplacer') throw new Error(m.op);
    const L = suite[m.collection as 'salaries' | 'paie'] as { id: string }[];
    const id = m.op === 'remplacer' ? m.id : 'b' + i;
    const x = { ...m.donnees, id };
    const k = L.findIndex((y) => y.id === id);
    if (k < 0) L.push(x);
    else L[k] = x;
  });
  return suite;
}

describe('DSN avec des salariés sans numéro de Sécurité sociale', () => {
  it('chaque personne est lue à part, avec ses propres données', () => {
    const D = parseDsn(dsn(PERSONNES));
    expect(D?.ind.map((p) => `${p.nom} ${p.prenoms}`)).toEqual(NOMS);
    expect(D?.ind.map((p) => p.nir)).toEqual(['', MARC, LINA, '', '']);
    expect(D?.ind.map((p) => [p.contrats.length, p.vers.length, p.rem.length])).toEqual(
      PERSONNES.map(() => [1, 1, 4]),
    );
    expect(D?.ind[2]).toMatchObject({ sexe: 'Femme', naissance: '1992-03-03' });
  });

  it('deux personnes qui se suivent sans rien entre elles sont bien deux', () => {
    const D = parseDsn(
      [
        "S21.G00.30.002,'UN'",
        "S21.G00.30.004,'A'",
        "S21.G00.30.002,'DEUX'",
        "S21.G00.30.004,'B'",
        `S21.G00.30.001,'${MARC}'`,
        "S21.G00.30.002,'TROIS'",
      ].join('\n'),
    );
    expect(D?.ind.map((p) => [p.nir, p.nom, p.prenoms])).toEqual([
      ['', 'UN', 'A'],
      ['', 'DEUX', 'B'],
      [MARC, 'TROIS', ''],
    ]);
  });

  it('une fiche et un bulletin par personne, sans mélanger les salaires', () => {
    const d = dossierVide();
    const R = importer(d, dsn(PERSONNES));
    expect(R.lignes.map((l) => l.salarie.donnees.nom)).toEqual(NOMS);
    expect(R.lignes.map((l) => l.bulletin?.donnees.brut)).toEqual(PERSONNES.map((p) => p.base));
    expect(R.lignes.map((l) => !!l.avis)).toEqual(PERSONNES.map((p) => !p.nir));
    expect(resumeImportDsn(R.lignes)).toBe('5 salariés dans la DSN : 5 fiches créées.');
    const s = apres(d, enregistrerDsn(d, R, false));
    expect(new Set(s.salaries.map((x) => x.matricule)).size).toBe(5);
    // la même DSN une seconde fois : les mêmes fiches, les mêmes bulletins
    const R2 = importer(s, dsn(PERSONNES), false);
    expect(resumeImportDsn(R2.lignes)).toBe('5 salariés dans la DSN : 5 fiches mises à jour.');
    const s2 = apres(s, enregistrerDsn(s, R2, false));
    expect([s2.salaries.length, s2.paie.length]).toEqual([5, 5]);
  });

  it('sans salaire dans le mois : les fiches sont créées, sans bulletin', () => {
    const R = importer(dossierVide(), dsn(PERSONNES, false));
    expect(R.lignes).toHaveLength(5);
    expect(R.lignes.every((l) => l.bulletin === null)).toBe(true);
    expect(R.lignes.map((l) => l.salarie.donnees.salaireBase)).toEqual(
      PERSONNES.map((p) => p.base),
    );
  });

  it('le numéro déjà saisi est gardé quand la DSN n’en donne pas', () => {
    const fiche: Salarie = { id: 's1', nom: 'Echo Jean Luc', secu: '1 00 00 00 000 003' };
    const R = importer({ ...dossierVide(), salaries: [fiche] }, dsn(PERSONNES));
    const l = R.lignes[4];
    expect(l?.salarie).toMatchObject({ id: 's1', creation: false });
    expect(l?.salarie.donnees.secu).toBe('1 00 00 00 000 003');
    expect(l?.avis).toBeUndefined();
    expect(resumeImportDsn(R.lignes)).toBe(
      '5 salariés dans la DSN : 4 fiches créées, 1 fiche mise à jour.',
    );
  });

  describe('après un import qui avait mélangé les personnes', () => {
    // ce que l'ancienne lecture laissait : Echo avec le numéro de Lina et trois salaires en un
    const avant: Dossier = {
      ...dossierVide(),
      salaries: [
        { id: 'marc', nom: 'BRAVO MARC', secu: MARC, matricule: 'EMP001', entree: '2026-02-01' },
        { id: 'echo', nom: 'ECHO JEAN LUC', secu: LINA, matricule: 'EMP002', sexe: 'Homme' },
      ],
      paie: [
        { id: 'p1', salId: 'marc', mois: '2026-03', brut: 2200 },
        { id: 'p2', salId: 'echo', mois: '2026-03', brut: 2300 + 2400 + 2500 },
      ],
    };

    it('importer de nouveau la DSN remet chacun à sa place', () => {
      const R = importer(avant, dsn(PERSONNES));
      expect(resumeImportDsn(R.lignes)).toBe(
        '5 salariés dans la DSN : 3 fiches créées, 2 fiches mises à jour.',
      );
      const s = apres(avant, enregistrerDsn(avant, R, true));
      expect(s.salaries.map((x) => x.nom).sort()).toEqual([...NOMS].sort());
      expect(s.salaries.find((x) => x.nom === 'CHARLIE Lina')).toMatchObject({
        secu: LINA,
        sexe: 'Femme',
        salaireBase: 2300,
        emploi: 'COMPTABLE',
      });
      expect(s.salaries.find((x) => x.id === 'echo')).toMatchObject({
        secu: '',
        salaireBase: 2500,
        naissance: '1994-05-05',
      });
      expect(s.paie).toHaveLength(5);
      expect(s.paie.find((p) => p.id === 'p2')?.brut).toBe(2500);
      expect(r2(s.paie.reduce((t, p) => t + Number(p.brut), 0))).toBe(TOTAL);
    });

    it('un comptable ne peut pas effacer le numéro : le compte rendu le dit', () => {
      const R = importer(avant, dsn(PERSONNES), false);
      expect(R.lignes[4]?.avis).toEqual([
        "Sa fiche porte le numéro de Sécurité sociale de CHARLIE Lina : demande à un administrateur de l'effacer.",
      ]);
      const s = apres(avant, enregistrerDsn(avant, R, false));
      expect(s.salaries.find((x) => x.id === 'echo')?.secu).toBe(LINA);
      // et l'import suivant ne les confond plus
      const R2 = importer(s, dsn(PERSONNES), false);
      expect(R2.lignes.every((l) => !l.salarie.creation)).toBe(true);
      expect(R2.lignes[2]?.salarie.donnees.nom).toBe('CHARLIE Lina');
      expect(R2.lignes[4]?.salarie.id).toBe('echo');
    });
  });

  describe('matricules et taux accident du travail', () => {
    // inventés : le logiciel de paie les numérote à l'envers de la DSN
    const EBP = PERSONNES.map((p, i) => ({ ...p, matricule: `PAIE-00${5 - i}`, tauxAt: '2.50' }));
    const matricules = (d: Dossier): (string | undefined)[] =>
      NOMS.map((n) => d.salaries.find((x) => x.nom === n)?.matricule);
    const ATTENDUS = EBP.map((p) => p.matricule);
    const cotisationAt = (l: Reussi['lignes'][number] | undefined): number | null | undefined =>
      l?.bulletin?.donnees.detail?.lignes?.find((x) => /Accidents du travail/.test(x.lab))?.tp;

    it('ceux de la DSN sont repris, et les bulletins calculés avec', () => {
      const d = dossierVide();
      const R = importer(d, dsn(EBP), false);
      expect(R.tauxAt).toEqual({ avant: 1.5, apres: 2.5 });
      expect(cotisationAt(R.lignes[0])).toBe(2.5);
      const s = apres(d, enregistrerDsn(d, R, false));
      expect(matricules(s)).toEqual(ATTENDUS);
      expect(s.taux).toMatchObject({ at: 2.5 });
      expect(s.salaries.every((x) => x.at == null)).toBe(true);
      expect(s.paie.map((p) => p.fiche?.matricule)).toEqual(ATTENDUS);
      // une seconde fois : rien ne change
      const R2 = importer(s, dsn(EBP), false);
      expect(R2.tauxAt).toBeUndefined();
      expect(matricules(apres(s, enregistrerDsn(s, R2, false)))).toEqual(ATTENDUS);
    });

    it('un administrateur aligne les fiches existantes, un comptable est prévenu', () => {
      const avant = {
        ...dossierVide(),
        salaries: [
          { id: 'a', nom: 'ALPHA BRUNO', matricule: 'PAIE-001' },
          { id: 'e', nom: 'ECHO JEAN LUC', matricule: 'EMP002' },
        ],
      };
      // ALPHA et ECHO échangent : ECHO reçoit le matricule qu'ALPHA laisse
      const R = importer(avant, dsn(EBP));
      expect(matricules(apres(avant, enregistrerDsn(avant, R, true)))).toEqual(ATTENDUS);
      const C = importer(avant, dsn(EBP), false);
      const s = apres(avant, enregistrerDsn(avant, C, false));
      expect(matricules(s)).toEqual(['PAIE-001', ...ATTENDUS.slice(1, 4), 'EMP002']);
      expect(C.lignes[0]?.avis?.join(' ')).toContain(
        'Son matricule est PAIE-001 ici et PAIE-005 dans la DSN : seul un administrateur',
      );
    });

    it('un matricule déjà porté par quelqu’un d’autre n’est pas donné deux fois', () => {
      const avant: Dossier = {
        ...dossierVide(),
        salaries: [{ id: 'z', nom: 'ZOULOU Anne', matricule: 'paie-004' }],
      };
      const doublon = EBP.map((p, i) => (i === 4 ? { ...p, matricule: 'PAIE-005' } : p));
      const R = importer(avant, dsn(doublon));
      expect(R.lignes[1]?.avis).toEqual([
        'Le matricule PAIE-004 de la DSN est déjà celui de ZOULOU Anne.',
      ]);
      expect(R.lignes[4]?.avis?.at(-1)).toBe(
        'Le matricule PAIE-005 de la DSN est déjà celui de ALPHA BRUNO.',
      );
      const s = apres(avant, enregistrerDsn(avant, R, true));
      expect(s.salaries).toHaveLength(6);
      expect(new Set(s.salaries.map((x) => x.matricule?.toLowerCase())).size).toBe(6);
    });

    it('des taux différents : chacun a le sien dans sa fiche, celui de la société reste', () => {
      const deux = EBP.map((p, i) => (i === 0 ? { ...p, tauxAt: '1.50' } : p));
      const d = dossierVide();
      const R = importer(d, dsn(deux));
      expect(R.tauxAt).toBeUndefined();
      expect(R.lignes.map(cotisationAt)).toEqual([1.5, 2.5, 2.5, 2.5, 2.5]);
      expect(R.lignes[1]?.avis?.[0]).toMatch(/^Son taux accident du travail est 2,50.%/);
      const s = apres(d, enregistrerDsn(d, R, true));
      expect(s.salaries.map((x) => x.at ?? null)).toEqual([null, 2.5, 2.5, 2.5, 2.5]);
      // le mois suivant, un seul taux : il redevient celui de la société
      const R2 = importer(s, dsn(EBP, true, '04'));
      expect(R2.tauxAt).toEqual({ avant: 1.5, apres: 2.5 });
      const s2 = apres(s, enregistrerDsn(s, R2, true));
      expect(s2.salaries.every((x) => x.at == null)).toBe(true);
    });

    it('une DSN plus ancienne garde son taux pour son bulletin, sans changer celui d’aujourd’hui', () => {
      const d = dossierVide();
      const s = apres(d, enregistrerDsn(d, importer(d, dsn(EBP)), true));
      const ancienne = EBP.map((p) => ({ ...p, tauxAt: '2.00' }));
      const R = importer(s, dsn(ancienne, true, '02'));
      expect(R.tauxAt).toBeUndefined();
      expect(cotisationAt(R.lignes[0])).toBe(2);
      const s2 = apres(s, enregistrerDsn(s, R, true));
      expect(s2.taux).toMatchObject({ at: 2.5 });
      expect(s2.salaries.every((x) => x.at == null)).toBe(true);
    });
  });
});
