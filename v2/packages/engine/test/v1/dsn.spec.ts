import { afterAll, describe, expect, it } from 'vitest';
import {
  DSN_NAT,
  dsnDate,
  dsnTexte,
  importDsn,
  parseDsn,
  type Dossier,
  type ImportDsn,
} from '../../src';
import { chargerV1, type Ecriture, type V1 } from './charger';
import { copieJson, hasard, jeuComplet } from './jeux';

const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8];
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const jjmmaaaa = (iso: string): string => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

interface OptionsDsn {
  /** Mois déclaré (AAAA-MM), ou rien pour une DSN sans mois. */
  mois?: string;
  siren?: string;
}

/** Une DSN inventée : des salariés du dossier (retrouvés par leur numéro ou leur nom) et des nouveaux. */
function dsnInventee(d: Dossier, graine: number, options: OptionsDsn = {}): string {
  const h = hasard(graine * 31 + 7);
  const mois = options.mois;
  const debut = (mois ?? '2026-06') + '-01';
  const fin = (mois ?? '2026-06') + '-28';
  const L: string[] = [
    "S10.G00.00.001,'Logiciel de paie inventé'",
    "S20.G00.05.001,'01'",
    ...(mois ? [`S20.G00.05.005,'${jjmmaaaa(debut)}'`] : []),
    `S21.G00.06.001,'${options.siren ?? String(d.cfg.siret).replace(/\D/g, '').slice(0, 9)}'`,
    'ligne sans rubrique, à ignorer',
  ];
  const individu = (nir: string, nom: string, prenoms: string): void => {
    L.push(`S21.G00.30.001,'${nir}'`, `S21.G00.30.002,'${nom}'`, `S21.G00.30.004,'${prenoms}'`);
    L.push(`S21.G00.30.005,'${h.choix(['01', '02', '03'])}'`);
    L.push(`S21.G00.30.006,'${h.choix([jjmmaaaa(h.date(1965, 2003)), '1985', ''])}'`);
    for (let k = 0; k < h.entier(0, 2); k++) {
      L.push(`S21.G00.40.001,'${jjmmaaaa(h.date(2015, 2026))}'`);
      L.push(`S21.G00.40.006,'${h.choix(['Magasinier', 'Chef d’équipe', ''])}'`);
      L.push(`S21.G00.40.007,'${h.choix(['01', '02', '29', '91', '77'])}'`);
      L.push(`S21.G00.40.013,'${h.choix(['151.67', '104.00'])}'`);
      L.push(`S21.G00.40.014,'${h.choix(['10', '20'])}'`);
      if (h.chance(0.25)) L.push(`S21.G00.62.001,'${jjmmaaaa(h.date(2026, 2027))}'`);
    }
    if (h.chance(0.85)) {
      L.push(`S21.G00.50.001,'${h.chance(0.8) ? jjmmaaaa(fin) : ''}'`);
      if (h.chance(0.8)) L.push(`S21.G00.50.002,'${h.montant(1200, 4000).toFixed(2)}'`);
      if (h.chance(0.8)) L.push(`S21.G00.50.004,'${h.montant(1100, 3800).toFixed(2)}'`);
      if (h.chance(0.6)) L.push(`S21.G00.50.006,'${h.choix(['0.00', '3.50', '11.20'])}'`);
      if (h.chance(0.6)) L.push(`S21.G00.50.009,'${h.montant(0, 400).toFixed(2)}'`);
    }
    const base = h.montant(1500, 4200);
    const remuneration = (
      type: string,
      montant: number,
      heures?: string,
      autreMois = false,
    ): void => {
      const quand = autreMois ? '2024-01' : (mois ?? '2026-06');
      L.push(
        `S21.G00.51.001,'${jjmmaaaa(quand + '-01')}'`,
        `S21.G00.51.002,'${jjmmaaaa(quand + '-28')}'`,
      );
      L.push(`S21.G00.51.011,'${type}'`);
      if (heures) L.push(`S21.G00.51.012,'${heures}'`);
      L.push(`S21.G00.51.013,'${montant.toFixed(2)}'`);
    };
    if (h.chance(0.85)) remuneration('001', base + h.choix([0, 0, 250.5, -120.3]));
    if (h.chance(0.3)) remuneration('001', 99.99);
    if (h.chance(0.7)) remuneration('010', base);
    if (h.chance(0.6)) remuneration('002', base, h.choix(['151.67', '0.00', '120.00']));
    if (h.chance(0.3)) remuneration('001', 5000, undefined, true);
  };
  // des salariés du dossier, retrouvés par leur numéro de Sécurité sociale…
  d.salaries
    .filter((s) => s.secu && h.chance(0.6))
    .forEach((s) => individu(String(s.secu).replace(/\s/g, ''), 'AUTRE', 'Nom'));
  // … ou par leur nom
  d.salaries
    .filter((s) => !s.secu)
    .forEach((s, i) => {
      const [premier = '', ...reste] = String(s.nom).toUpperCase().split(' ');
      // un numéro par personne : deux salariés n'ont jamais le même
      individu(h.chance(0.5) ? '' : '299019900000' + i, premier, reste.join(' '));
    });
  // et des nouveaux
  individu('1000000000001', 'NOUVEAU', 'Salarié');
  if (h.chance(0.5)) individu('2000000000002', 'NOUVELLE', 'Salariée');
  return L.join(h.chance(0.5) ? '\r\n' : '\n') + '\n';
}

/** Ce que la v1 aurait envoyé au serveur pour ce résultat de la v2. */
function ecrituresDe(r: Extract<ImportDsn, { ok: true }>): Ecriture[] {
  return r.lignes.flatMap((l): Ecriture[] => [
    l.salarie.creation
      ? ['add', 'salaries', l.salarie.donnees]
      : ['set', 'salaries/' + l.salarie.id, l.salarie.donnees],
    ...(l.bulletin
      ? [
          (l.bulletin.id
            ? ['set', 'paie/' + l.bulletin.id, l.bulletin.donnees]
            : ['add', 'paie', l.bulletin.donnees]) as Ecriture,
        ]
      : []),
  ]);
}

describe('import d’une DSN', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());
  const fichier = (nom: string, octets: Uint8Array): unknown => ({
    name: nom,
    arrayBuffer: () =>
      Promise.resolve(
        octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength),
      ),
  });

  it('natures de contrat et dates', () => {
    v1 = chargerV1();
    expect(DSN_NAT).toEqual(v1.lire('DSN_NAT'));
    const dates = ['01062026', '31122025', '1062026', '', 'abcdefgh', '2026-06-01'];
    expect(dates.map(dsnDate)).toEqual(v1.appeler('__map', 'dsnDate', dates));
    expect(dsnDate(undefined)).toBe(v1.appelerBrut('dsnDate', undefined));
  });

  it.each(GRAINES)('lecture du fichier, jeu d’essai n° %i', (graine) => {
    v1 = v1 ?? chargerV1();
    const d: Dossier = copieJson(jeuComplet(graine));
    for (const mois of ['2026-06', '2026-02', undefined]) {
      const texte = dsnInventee(d, graine, { mois });
      expect(parseDsn(texte)).toEqual(v1.appeler('parseDsn', texte));
    }
    for (const texte of ['', 'pas une DSN', "S21.G00.30.001,'sans fin de ligne"]) {
      expect(parseDsn(texte)).toEqual(v1.appeler('parseDsn', texte));
    }
  });

  it.each(GRAINES)('fiches et bulletins créés, jeu d’essai n° %i', async (graine) => {
    v1 = v1 ?? chargerV1();
    for (const mois of ['2026-06', '2025-11', undefined]) {
      const d: Dossier = copieJson(jeuComplet(graine));
      // un bulletin du mois existe déjà pour un salarié : il sera remplacé
      const connu = d.salaries.find((s) => s.secu);
      if (connu && mois)
        d.paie.push({ id: 'bulletin-existant', salId: connu.id, mois, brut: 1, net: 1 });
      v1.definir(d);
      v1.ecritures();
      const texte = dsnInventee(d, graine, { mois });
      const nom = `dsn-${graine}.txt`;
      await v1.appelerBrut('importDsn', fichier(nom, new TextEncoder().encode(texte)));

      let rang = 0;
      const r = importDsn(d, parseDsn(texte), nom, () => 'salaries-' + ++rang);
      if (!r.ok) throw new Error(r.erreur);
      expect(json(ecrituresDe(r))).toEqual(v1.ecritures());
      expect(r.titre).toBe(v1.lire(`document.querySelector('#panel h2').textContent`));
      expect(r.lignes.map((l) => l.message)).toEqual(
        v1.lire(`[...document.querySelectorAll('#panel li')].map(l=>l.textContent)`),
      );
      // les fiches créées portent les identifiants que le serveur leur a donnés
      expect(r.lignes.filter((l) => l.salarie.creation).map((l) => l.salarie.id)).toEqual(
        Array.from({ length: rang }, (_, i) => 'salaries-' + (i + 1)),
      );
      rang = 0;
      // le carnet de la v1 numérote à la suite : on repart d'une page neuve à chaque DSN
      v1.fermer();
      v1 = chargerV1();
    }
  });

  it('écart voulu : une personne présente deux fois dans la DSN n’a qu’une fiche (la v1 en créait deux)', async () => {
    v1 = v1 ?? chargerV1();
    const d: Dossier = copieJson(jeuComplet(1));
    const personne = [
      "S21.G00.30.001,'1000000000009'",
      "S21.G00.30.002,'DOUBLE'",
      "S21.G00.30.004,'Personne'",
      "S21.G00.51.001,'01062026'",
      "S21.G00.51.002,'28062026'",
      "S21.G00.51.011,'001'",
      "S21.G00.51.013,'1800.00'",
    ];
    const texte =
      [
        "S20.G00.05.005,'01062026'",
        `S21.G00.06.001,'${String(d.cfg.siret).replace(/\D/g, '').slice(0, 9)}'`,
        ...personne,
        ...personne,
      ].join('\n') + '\n';
    v1.definir(d);
    v1.ecritures();
    await v1.appelerBrut('importDsn', fichier('double.txt', new TextEncoder().encode(texte)));
    // la v1 ne voit pas la fiche qu'elle vient de créer : elle en crée une seconde
    expect(v1.ecritures().filter((e) => e[0] === 'add' && e[1] === 'salaries')).toHaveLength(2);

    let rang = 0;
    const r = importDsn(d, parseDsn(texte), 'double.txt', () => 'salaries-' + ++rang);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.lignes.map((l) => [l.salarie.creation, l.salarie.id])).toEqual([
      [true, 'salaries-1'],
      [false, 'salaries-1'],
    ]);
    expect(rang).toBe(1);
    v1.fermer();
    v1 = chargerV1();
  });

  it('écart voulu : un salarié sans numéro a sa fiche (la v1 le versait dans la précédente)', () => {
    v1 = v1 ?? chargerV1();
    const texte = [
      "S21.G00.30.002,'PREMIER'",
      "S21.G00.40.001,'01062026'",
      "S21.G00.30.001,'1000000000004'",
      "S21.G00.30.002,'DEUXIEME'",
      "S21.G00.40.001,'01062026'",
      "S21.G00.30.002,'TROISIEME'",
      "S21.G00.40.001,'01062026'",
    ].join('\n');
    const noms = (D: unknown): string[] => (D as { ind: { nom: string }[] }).ind.map((p) => p.nom);
    expect(noms(v1.appeler('parseDsn', texte))).toEqual(['TROISIEME']);
    expect(noms(parseDsn(texte))).toEqual(['PREMIER', 'DEUXIEME', 'TROISIEME']);
  });

  it('fichier illisible ou DSN d’une autre société : refusé avec le même message', async () => {
    v1 = v1 ?? chargerV1();
    const d: Dossier = copieJson(jeuComplet(3));
    v1.definir(d);
    const cas: [string, string][] = [
      ['vide.txt', 'ceci n’est pas une DSN'],
      ['autre.txt', dsnInventee(d, 3, { mois: '2026-06', siren: '999999999' })],
    ];
    for (const [nom, texte] of cas) {
      v1.message();
      v1.ecritures();
      await v1.appelerBrut('importDsn', fichier(nom, new TextEncoder().encode(texte)));
      const r = importDsn(d, parseDsn(texte), nom, () => 'x');
      expect(r.ok).toBe(false);
      expect(r.ok ? '' : r.erreur).toBe(v1.message());
      expect(v1.ecritures()).toEqual([]);
    }
  });

  it('fichier en ISO-8859-1 : les accents sont lus comme en v1', async () => {
    v1 = v1 ?? chargerV1();
    const d: Dossier = copieJson(jeuComplet(4));
    d.salaries = [];
    d.paie = [];
    v1.definir(d);
    v1.ecritures();
    const texte = [
      "S20.G00.05.005,'01062026'",
      "S21.G00.30.001,'1000000000003'",
      "S21.G00.30.002,'LEFÈVRE'",
      "S21.G00.30.004,'Zoé'",
      "S21.G00.40.001,'01012024'",
      "S21.G00.40.006,'Employée de bureau'",
      "S21.G00.40.007,'01'",
      "S21.G00.50.001,'30062026'",
      "S21.G00.50.004,'1500.00'",
      "S21.G00.51.001,'01062026'",
      "S21.G00.51.011,'001'",
      "S21.G00.51.013,'1900.00'",
    ].join('\n');
    const octets = Uint8Array.from(Buffer.from(texte, 'latin1'));
    expect(dsnTexte(octets)).toBe(texte);
    expect(dsnTexte(new TextEncoder().encode(texte))).toBe(texte);
    await v1.appelerBrut('importDsn', fichier('latin1.dsn', octets));
    const r = importDsn(d, parseDsn(dsnTexte(octets)), 'latin1.dsn', () => 'salaries-1');
    if (!r.ok) throw new Error(r.erreur);
    expect(json(ecrituresDe(r))).toEqual(v1.ecritures());
    expect(r.lignes[0]?.salarie.donnees.nom).toBe('LEFÈVRE Zoé');
    expect(r.lignes[0]?.salarie.donnees.contrat).toBe('CDI');
  });
});
