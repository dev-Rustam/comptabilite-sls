import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { copieJson, hasard, jeuComplet } from '../../../../packages/engine/test/v1/jeux';
import {
  type Champ,
  type Fiche,
  type Forme,
  type Json,
  type Ligne,
  ValeurRefusee,
  decomposer,
  egal,
  nettoyer,
  recomposer,
  relations,
} from './champs';
import { formesConnues } from './dossier.service';
import { COLLECTIONS, LISTES, REGLAGES } from './tables';

type Modele = (typeof Prisma.dmmf.datamodel.models)[number];
const modeleDe = (nom: string): Modele => {
  const m = Prisma.dmmf.datamodel.models.find((x) => x.name.toLowerCase() === nom.toLowerCase());
  if (!m) throw new Error(`Modèle Prisma « ${nom} » introuvable`);
  return m;
};

const TYPES = {
  texte: ['String', false],
  decimal: ['Decimal', false],
  entier: ['Int', false],
  booleen: ['Boolean', false],
  textes: ['String', true],
  decimaux: ['Decimal', true],
} as const;

/** Les colonnes qu'une forme remplit : nom → genre. */
function colonnes(forme: Forme): Map<string, keyof typeof TYPES> {
  const liste = new Map<string, keyof typeof TYPES>();
  const poser = (col: string, genre: keyof typeof TYPES): void => {
    if (liste.has(col)) throw new Error(`Colonne « ${col} » décrite deux fois`);
    liste.set(col, genre);
  };
  for (const [cle, champ] of Object.entries<Champ>(forme.champs)) {
    if (champ.sorte === 'simple') poser(champ.col ?? cle, champ.genre);
    else if (champ.sorte === 'paire') champ.cols.forEach((c) => poser(c, 'decimal'));
    else if (champ.sorte === 'objet')
      Object.values(champ.champs).forEach((c) => poser(c.col, c.genre));
  }
  return liste;
}

/** Colonnes de service : elles ne viennent pas de la fiche. */
const SERVICE = new Set([
  'societeId',
  'id',
  'extra',
  'creeLe',
  'modifieLe',
  'rang',
  'version',
  'nomProvisoire',
]);

function verifierForme(modele: Modele, forme: Forme, cleParent?: string): void {
  const attendues = colonnes(forme);
  for (const [col, genre] of attendues) {
    const champ = modele.fields.find((f) => f.name === col);
    expect(champ, `${modele.name}.${col}`).toBeDefined();
    expect([champ?.type, champ?.isList], `${modele.name}.${col}`).toEqual([...TYPES[genre]]);
    // une colonne simple doit pouvoir rester vide : c'est ce qui garde « absent » distinct de « zéro » ou « non »
    if (!champ?.isList)
      expect(champ?.isRequired, `${modele.name}.${col} doit accepter NULL`).toBe(false);
  }
  const extra = modele.fields.find((f) => f.name === 'extra');
  expect([extra?.type, extra?.isRequired], `${modele.name}.extra`).toEqual(['String', false]);
  // aucune colonne de la table n'est oubliée par la forme
  const oubliees = modele.fields
    .filter(
      (f) =>
        f.kind === 'scalar' &&
        !SERVICE.has(f.name) &&
        f.name !== cleParent &&
        !attendues.has(f.name),
    )
    .map((f) => f.name);
  expect(oubliees, `colonnes de ${modele.name} sans champ`).toEqual([]);
}

describe('les formes collent au schéma de la base', () => {
  it('chaque champ a sa colonne, du bon type, et aucune colonne n’est oubliée', () => {
    for (const { modele, forme, filles } of formesConnues()) {
      const m = modeleDe(modele);
      verifierForme(m, forme);
      for (const fille of filles) {
        const relation = m.fields.find((f) => f.name === fille.relation);
        expect(relation?.kind, `${m.name}.${fille.relation}`).toBe('object');
        expect(relation?.isList, `${m.name}.${fille.relation}`).toBe(fille.multiple);
        const mf = modeleDe(relation?.type ?? '');
        // la clé qui relie la ligne fille à sa fiche
        const cleParent = mf.fields.find(
          (f) => f.name.endsWith('Id') && f.name !== 'societeId',
        )?.name;
        verifierForme(mf, fille.forme, cleParent);
        expect(mf.fields.some((f) => f.name === 'rang')).toBe(fille.multiple);
      }
    }
  });

  it('les douze listes et les quatre réglages de la v1 sont tous là, plus ceux de la v2 : dossier fiscal, modèles de facture et Situation', () => {
    expect(Object.keys(LISTES).sort()).toEqual([...COLLECTIONS].sort());
    expect(COLLECTIONS).toHaveLength(13);
    expect(Object.keys(REGLAGES).sort()).toEqual([
      'fiscal',
      'modeles',
      'ouverture',
      'situation',
      'social',
      'societe',
      'taux',
    ]);
  });
});

/** Ce que la base rend pour une ligne écrite : mêmes valeurs, `extra` passé par du JSON. */
function commeEnBase(forme: Forme, ligne: Ligne): Ligne {
  const copie: Ligne = { ...ligne };
  for (const { relation, forme: f, multiple } of relations(forme)) {
    const v = ligne[relation];
    if (multiple) {
      copie[relation] = ((v as Ligne[] | undefined) ?? []).map((x) => commeEnBase(f, x)).reverse();
    } else copie[relation] = v ? commeEnBase(f, v as Ligne) : null;
  }
  return copie;
}

/** Ce qu'une ligne garde à part, dans sa colonne `extra`. */
const reste = (ligne: Ligne | undefined): Fiche =>
  typeof ligne?.extra === 'string' ? (JSON.parse(ligne.extra) as Fiche) : {};

const allerRetour = (forme: Forme, fiche: Fiche): Fiche =>
  recomposer(forme, commeEnBase(forme, decomposer(forme, fiche)));

describe('rangement d’une fiche', () => {
  const facture = LISTES.factures.forme;

  it('une fiche propre va entièrement dans ses colonnes, les montants en décimaux exacts', () => {
    const fiche: Fiche = {
      numero: 'F-2026-0007',
      client: 'Client Exemple',
      date: '2026-03-14',
      taux: 20,
      payee: false,
      lignes: [
        { desc: 'Pose', qte: 2, pu: 0.1 + 0.2, pid: 'p1' },
        { desc: '', qte: 1.5, pu: 1234.56 },
      ],
      totaux: { ht: 1852.44, tva: 370.49, ttc: 2222.93 },
      fichier: { id: 'a'.repeat(32) + '.pdf', name: 'facture.pdf' },
      relances: ['2026-04-20'],
    };
    const ligne = decomposer(facture, fiche);
    expect(ligne.extra).toBeNull();
    expect(ligne).toMatchObject({
      numero: 'F-2026-0007',
      payee: false,
      importee: null,
      echeance: null,
    });
    expect(Prisma.Decimal.isDecimal(ligne.taux)).toBe(true);
    expect(String(ligne.totauxTtc)).toBe('2222.93');
    const lignes = ligne.lignes as Ligne[];
    expect(lignes.map((l) => l.rang)).toEqual([0, 1]);
    // 0,1 + 0,2 n'est pas 0,3 en JavaScript : la base garde exactement le même nombre
    expect(String(lignes[0]?.pu)).toBe('0.30000000000000004');
    expect(lignes[1]).toMatchObject({ desc: '', pid: null, extra: null });
    expect(allerRetour(facture, fiche)).toEqual(fiche);
  });

  it('ce qui ne rentre pas dans une colonne est gardé à part, et ressort tel quel', () => {
    const fiche: Fiche = {
      numero: 12,
      taux: '5,5',
      payee: 'oui',
      datePaiement: null,
      relances: [],
      champInconnu: { a: [1, { b: null }] },
      id: 'copie-de-l-identifiant',
      lignes: [{ desc: 'Ligne', qte: '2', pu: 10, couleur: 'bleu' }, { pu: 1e-40 }],
      totaux: { ht: 10, tva: '2', ttc: 12 },
      fichier: {},
    };
    const ligne = decomposer(facture, fiche);
    expect(ligne).toMatchObject({
      numero: null,
      taux: null,
      payee: null,
      datePaiement: null,
      relances: [],
    });
    expect(Object.keys(reste(ligne)).sort()).toEqual(
      [
        'champInconnu',
        'datePaiement',
        'fichier',
        'id',
        'numero',
        'payee',
        'relances',
        'taux',
        'totaux',
      ].sort(),
    );
    // dans une ligne fille, seul le champ fautif part à part
    const lignes = ligne.lignes as Ligne[];
    expect(lignes[0]).toMatchObject({ desc: 'Ligne', qte: null });
    expect(reste(lignes[0])).toEqual({ qte: '2', couleur: 'bleu' });
    expect(String(lignes[0]?.pu)).toBe('10');
    // un nombre trop petit pour la colonne décimale n'est pas arrondi : il est gardé à part
    expect(lignes[1]).toMatchObject({ pu: null });
    expect(reste(lignes[1])).toEqual({ pu: 1e-40 });
    expect(allerRetour(facture, fiche)).toEqual(fiche);
  });

  it('une liste qui n’est pas une liste de fiches reste entière à part', () => {
    for (const lignes of [[], 'texte', [1, 2], [{ desc: 'a' }, null], null] as Json[]) {
      const fiche: Fiche = { numero: 'F1', lignes };
      const ligne = decomposer(facture, fiche);
      expect(ligne.lignes).toEqual([]);
      expect(reste(ligne)).toEqual({ lignes });
      expect(allerRetour(facture, fiche)).toEqual(fiche);
    }
  });

  it('bulletin de paie : détail et lignes de cotisation dans leurs tables, anciens formats gardés', () => {
    const paie = LISTES.paie.forme;
    const fiche: Fiche = {
      mois: '2026-01',
      salarie: 'Salarié Exemple',
      brut: 295.44,
      net: 233.03,
      genere: true,
      variables: {
        mois: '2026-01',
        hs25: 0,
        hs50: 0,
        prime: 0,
        absence: 0,
        datePaie: '2026-01-31',
      },
      detail: {
        brut: 295.44,
        net: 233.03,
        pmss: 4005,
        lignes: [
          { g: 'Santé', lab: 'Maladie', base: 295.44, ts: null, tp: 13, s: 0, p: 38.41 },
          {
            g: 'Retraite',
            lab: 'Vieillesse plafonnée',
            base: 295.44,
            ts: 6.9,
            tp: 8.55,
            s: 20.39,
            p: 25.26,
          },
        ],
      },
      dsn: { fichier: 'dsn.txt', net: 233.03, pas: null, rnf: 240.1, brut: 295.44 },
    };
    const ligne = decomposer(paie, fiche);
    expect((ligne.lignes as Ligne[]).map((l) => l.lab)).toEqual([
      'Maladie',
      'Vieillesse plafonnée',
    ]);
    // un `null` écrit en toutes lettres dans une ligne est gardé, pas confondu avec « absent »
    expect((ligne.lignes as Ligne[])[0]).toMatchObject({ ts: null });
    expect(reste((ligne.lignes as Ligne[])[0])).toEqual({ ts: null });
    expect((ligne.detail as Ligne).extra).toBeNull();
    expect(reste(ligne)).toEqual({ dsn: fiche.dsn });
    expect(allerRetour(paie, fiche)).toEqual(fiche);

    // ancien bulletin : lignes rangées sous « L », ou détail vide
    for (const detail of [
      { brut: 100, L: [{ g: 'Santé', lab: 'Maladie', s: 1, p: 2 }] },
      {},
      null,
    ] as Json[]) {
      const ancien: Fiche = { mois: '2025-12', detail };
      expect(allerRetour(paie, ancien)).toEqual(ancien);
    }
  });

  it('fiche de société : prévoyance en deux colonnes, numéros en entiers', () => {
    const societe = REGLAGES.societe.forme;
    const fiche: Fiche = {
      nom: 'Atelier Exemple',
      next: 12,
      delai: 30,
      isPlafond: 42500,
      prevNc: [0.4, 0.6],
      prevCa: null,
      idcc: ['1596', '1597'],
    };
    const ligne = decomposer(societe, fiche);
    expect(ligne).toMatchObject({ next: 12, prevCaSal: null, idcc: ['1596', '1597'] });
    expect(reste(ligne)).toEqual({ prevCa: null });
    expect(String(ligne.prevNcPat)).toBe('0.6');
    expect(allerRetour(societe, fiche)).toEqual(fiche);
    for (const bizarre of [
      { next: '12' },
      { next: 1.5 },
      { next: 2 ** 31 },
      { prevNc: [1] },
      { prevNc: [1, '2'] },
      { idcc: [] },
      { idcc: [1596] },
    ] as Fiche[]) {
      expect(allerRetour(societe, bizarre)).toEqual(bizarre);
    }
  });

  it('aller-retour exact sur des dossiers entiers, valeurs tordues comprises', () => {
    for (let graine = 1; graine <= 24; graine++) {
      const d = copieJson(jeuComplet(graine)) as unknown as Record<string, unknown>;
      for (const collection of COLLECTIONS) {
        for (const fiche of d[collection] as Fiche[]) {
          expect(
            allerRetour(LISTES[collection].forme, fiche),
            `${collection} ${JSON.stringify(fiche.id)}`,
          ).toEqual(fiche);
        }
      }
      for (const { forme, dossier } of Object.values(REGLAGES)) {
        expect(allerRetour(forme, d[dossier] as Fiche), dossier).toEqual(d[dossier]);
      }
    }
  });

  it('aller-retour exact sur des fiches au hasard : n’importe quelle valeur à n’importe quelle place', () => {
    const h = hasard(20261222);
    const valeurs: Json[] = [
      null,
      true,
      false,
      0,
      -1,
      1.005,
      1e21,
      1e-7,
      1e-31,
      1.2345678901234567e19,
      2 ** 31,
      '',
      'texte',
      '12,5',
      [],
      {},
      [1, 'a', null],
      { id: 'x', name: 3 },
      [{ k: 'v' }],
      [[]],
      0.1 + 0.2,
    ];
    for (const [nom, { forme }] of [...Object.entries(LISTES), ...Object.entries(REGLAGES)]) {
      const cles = [...Object.keys(forme.champs), 'inconnu', 'id', 'extra', 'rang'];
      for (let i = 0; i < 400; i++) {
        const fiche: Fiche = {};
        for (const cle of cles) if (h.chance(0.5)) fiche[cle] = copieJson(h.choix(valeurs));
        // de vraies lignes filles de temps en temps
        for (const [cle, champ] of Object.entries<Champ>(forme.champs)) {
          if ((champ.sorte === 'liste' || champ.sorte === 'unique') && h.chance(0.3)) {
            const fille = (): Fiche => {
              const f: Fiche = {};
              for (const c of [...Object.keys(champ.forme.champs), 'inconnu']) {
                if (h.chance(0.5)) f[c] = copieJson(h.choix(valeurs));
              }
              return f;
            };
            fiche[cle] = champ.sorte === 'liste' ? [fille(), fille(), fille()] : fille();
          }
        }
        const lue = allerRetour(forme, fiche);
        if (!egal(lue, fiche)) expect(lue, `${nom} n° ${i}`).toEqual(fiche);
      }
    }
  });
});

describe('égalité et nettoyage', () => {
  it('égalité de valeurs JSON', () => {
    expect(egal({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 })).toBe(true);
    expect(egal([1, 2], [2, 1])).toBe(false);
    expect(egal({ a: undefined }, {})).toBe(false);
    expect(egal(null, undefined)).toBe(false);
    expect(egal(0, '0')).toBe(false);
    expect(egal([], {})).toBe(false);
  });

  it('retire ce que PostgreSQL ne sait pas garder, sans toucher au reste', () => {
    expect(
      nettoyer({
        texte: 'a\u0000b',
        'cl\u0000e': ['x\u0000', '\ud83d\ude00 ok', 'seul \ud800 ici'],
        n: -0,
        vide: undefined,
      }),
    ).toEqual({
      texte: 'ab',
      cle: ['x', '😀 ok', 'seul \ufffd ici'],
      n: 0,
    });
    expect(Object.is((nettoyer({ n: -0 }) as Fiche).n, 0)).toBe(true);
    const sain = { a: 'é\n\t€', b: [1.5, true, null, { c: '' }] };
    expect(nettoyer(sain)).toEqual(sain);
  });

  it('refuse une clé __proto__, un nombre impossible ou trop de niveaux', () => {
    expect(() => nettoyer(JSON.parse('{"a":{"__proto__":{"x":1}}}'))).toThrow(ValeurRefusee);
    expect(() => nettoyer({ a: Number.NaN })).toThrow(ValeurRefusee);
    expect(() => nettoyer({ a: Number.POSITIVE_INFINITY })).toThrow(ValeurRefusee);
    expect(() => nettoyer({ a: () => 1 })).toThrow(ValeurRefusee);
    let profond: Json = 1;
    for (let i = 0; i < 60; i++) profond = [profond];
    expect(() => nettoyer(profond)).toThrow(ValeurRefusee);
    expect(({} as { x?: number }).x).toBeUndefined();
  });
});
