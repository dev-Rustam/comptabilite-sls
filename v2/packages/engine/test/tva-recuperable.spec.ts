import { describe, expect, it } from 'vitest';
import {
  type Dossier,
  type LigneBanque,
  type Modification,
  type Piece,
  balance,
  bankTva,
  bilanData,
  chaineDocument,
  depuisBanque,
  deduireTva,
  dossierVide,
  ecrituresDe,
  lignesBanqueAVentiler,
  pickLab,
  pickVal,
  recuperationBanque,
  reglerTvaCarburant,
  tvaAttente,
  tvaMonth,
  ventilerBanque,
  versBanque,
} from '../src';
import { appliquer } from './appliquer';

/** Un paiement de 120 € (dont 20 € de TVA lus sur sa facture), classé dans `cle`. */
const achat = (
  libelle: string,
  cle: string | null,
  plus: { tva?: number; montant?: number; fournisseur?: string } = {},
): Pick<Dossier, 'banque' | 'pieces'> => {
  const piece: Piece = {
    id: 'p-' + libelle,
    name: 'facture.pdf',
    fileId: 'f-' + libelle,
    date: '2026-03-10',
    fournisseur: plus.fournisseur ?? libelle,
    tva: plus.tva ?? 20,
    bankId: 'b-' + libelle,
  };
  const b: LigneBanque = {
    id: 'b-' + libelle,
    date: '2026-03-10',
    libelle,
    montant: plus.montant ?? -120,
    lien: cle ? { type: 'other', id: cle } : null,
    justif: { id: piece.fileId ?? '', name: 'facture.pdf', pieceId: piece.id },
  };
  return { banque: [b], pieces: [piece] };
};
const dossier = (...A: Pick<Dossier, 'banque' | 'pieces'>[]): Dossier => ({
  ...dossierVide(),
  banque: A.flatMap((a) => a.banque),
  pieces: A.flatMap((a) => a.pieces),
});
const seul = (d: Dossier): LigneBanque => d.banque[0] as LigneBanque;
/** La TVA déduite d'un paiement qui a sa facture. */
const deduite = (...a: Parameters<typeof achat>): number => {
  const d = dossier(achat(...a));
  return bankTva(d, seul(d));
};
const suite = (d: Dossier, M: readonly Modification[]): Dossier => appliquer(d, M);

describe('la TVA d’un paiement de Banque ne se récupère pas toujours en entier', () => {
  it('ne déduit rien sur un billet de train, un avion, un taxi ou une nuit d’hôtel', () => {
    for (const nom of ['SNCF VOYAGEURS', 'AIR FRANCE', 'UBER TRIP', 'TAXI G7', 'HOTEL DU LAC'])
      expect(deduite(nom, 'deplac'), nom).toBe(0);
    // un nom inconnu, mais classé en « Voyages et déplacements »
    expect(deduite('AGENCE ZED', 'deplac')).toBe(0);
    // le compte 6251 tapé à la main porte le même nom court que les péages : c'est le nom qui tranche
    expect(deduite('SNCF VOYAGEURS', 'peage')).toBe(0);
    // le libellé de la banque ne dit rien, la facture si
    expect(deduite('CB 4412 PARIS', 'peage', { fournisseur: 'SNCF Voyageurs' })).toBe(0);
  });

  it('déduit 80 % de la TVA du carburant, et toute la TVA pour des utilitaires', () => {
    expect(deduite('TOTAL ORLY', 'carbu')).toBe(16);
    expect(deduite('CB DIVERS', 'carbu')).toBe(16);
    expect(deduite('TOTALENERGIES 4412 ORLY', 'carbu')).toBe(16);
    expect(deduite('STATION ZED', 'carbu', { tva: 8.33, montant: -50 })).toBe(6.66);
    const d = dossier(achat('TOTAL ORLY', 'carbu'));
    const oui = reglerTvaCarburant(d.cfg, 100);
    const u = suite(d, oui.ok ? oui.modifications : []);
    expect(bankTva(u, seul(u))).toBe(20);
    const non = reglerTvaCarburant(u.cfg, 80);
    const v = suite(u, non.ok ? non.modifications : []);
    expect(bankTva(v, seul(v))).toBe(16);
  });

  it('garde toute la TVA de ce qui se récupère : électricité, péage, parking, repas, matériel', () => {
    for (const [nom, cle] of [
      ['EDF PRO', 'energie'],
      ['EDF PRO', 'carbu'],
      ['ZED ENERGIE', 'carbu'],
      ['TOTALENERGIES ELECTRICITE ET GAZ', 'carbu'],
      ['SANEF PEAGE', 'peage'],
      ['PARKING AEROPORT', 'peage'],
      ['PARKING INDIGO', 'deplac'],
      ['RESTAURANT ZED', 'repas'],
      ['HOTEL DU LAC', 'repas'],
      ['BRICOMAN', 'fourn'],
      ['FRET SNCF', '6241'],
      ['HOTEL DU LAC', '6257'],
    ] as const)
      expect(deduite(nom, cle), `${nom} en ${cle}`).toBe(20);
  });

  it('dit pourquoi, et combien', () => {
    const lire = (nom: string, cle: string): unknown => {
      const d = dossier(achat(nom, cle));
      return recuperationBanque(d, seul(d));
    };
    expect(lire('TOTAL ORLY', 'carbu')).toMatchObject({ lue: 20, permise: 16, recup: '80' });
    expect(lire('SNCF', 'deplac')).toMatchObject({ lue: 20, permise: 0, recup: 'non' });
    expect(lire('BRICOMAN', 'fourn')).toMatchObject({ lue: 20, permise: 20, recup: 'oui' });
  });

  it('met la part perdue dans la charge, et le bilan reste équilibré', () => {
    const d = dossier(achat('TOTAL ORLY', 'carbu'), achat('SNCF', 'deplac'));
    const E = (id: string): unknown[] => ecrituresDe(d, 'banque', id).map((e) => [e.c, e.de, e.cr]);
    expect(E('b-TOTAL ORLY')).toEqual([
      ['6061', 104, 0],
      ['44566', 16, 0],
      ['512', 0, 120],
    ]);
    expect(E('b-SNCF')).toEqual([
      ['6251', 120, 0],
      ['512', 0, 120],
    ]);
    expect(tvaMonth(d, 2026, 3).ded).toBe(16);
    const D = ecrituresDe(d, 'banque', 'b-SNCF').concat(ecrituresDe(d, 'banque', 'b-TOTAL ORLY'));
    expect(balance(D).reduce((s, l) => s + l.solde, 0)).toBeCloseTo(0, 2);
    expect(bilanData({ ...d, ouv: { capital: 1000, banque: 1000 } }, 2026)?.ecart).toBe(0);
  });

  it('laisse le comptable décider : la TVA tapée dans « Ventiler » passe avant la règle', () => {
    const d = dossier(achat('TOTAL ORLY', 'carbu'));
    expect(lignesBanqueAVentiler(d, seul(d))).toMatchObject([{ compte: '6061', ht: 104, tva: 16 }]);
    const r = deduireTva(d, seul(d), 20);
    const e = suite(d, r.ok ? r.modifications : []);
    expect(bankTva(e, seul(e))).toBe(20);
    // et retour à la règle
    expect(recuperationBanque(e, seul(e)).permise).toBe(16);
    const R = deduireTva(e, seul(e), 16);
    const f = suite(e, R.ok ? R.modifications : []);
    expect(bankTva(f, seul(f))).toBe(16);
    expect(seul(f).ventilation).toBeNull();
  });

  it('garde la catégorie choisie dans la liste, même quand deux ont le même compte', () => {
    for (const cle of ['deplac', 'peage', 'energie', 'carbu'])
      expect(pickVal(pickLab(cle))).toBe('other|' + cle);
  });

  it('garde la catégorie choisie quand on ventile sur le même compte', () => {
    const d = dossier(achat('AGENCE ZED', 'deplac'));
    const L = lignesBanqueAVentiler(d, seul(d));
    expect(L).toMatchObject([{ compte: '6251', ht: 120, tva: 0 }]);
    const r = ventilerBanque(d, seul(d), L);
    const e = suite(d, r.ok ? r.modifications : []);
    // « Voyages » et « Péages » ont le même compte : enregistrer ne passe pas de l'un à l'autre
    expect(seul(e).lien?.id).toBe('deplac');
    expect(bankTva(e, seul(e))).toBe(0);
  });

  it('n’annonce pas comme à déduire une TVA qui ne se récupère pas', () => {
    expect(tvaAttente(dossier(achat('BRICOMAN', null)), 2026, 0)).toMatchObject({ nc: 20, c: 1 });
    expect(tvaAttente(dossier(achat('SNCF', null)), 2026, 0)).toMatchObject({ nc: 0, c: 0 });
    expect(tvaAttente(dossier(achat('STATION ZED', null)), 2026, 0)).toMatchObject({ nc: 16 });
    // un justificatif pas encore relié à son paiement
    const { pieces } = achat('SNCF', null);
    const libre = pieces.map(({ bankId: _b, ...p }) => p);
    expect(tvaAttente({ ...dossierVide(), pieces: libre }, 2026, 0)).toMatchObject({ nl: 0, a: 0 });
  });

  it('l’explique dans « Relié à »', () => {
    const texte = (nom: string, cle: string): string => {
      const d = dossier(achat(nom, cle));
      return JSON.stringify(chaineDocument(d, 'banque', seul(d).id, '2026-04-01'));
    };
    expect(texte('TOTAL ORLY', 'carbu')).toContain('16,00');
    expect(texte('SNCF', 'deplac')).toContain('TVA non récupérable');
  });
});

describe('Banque et Banque bis disent la même chose', () => {
  it('reprend la TVA écrite sur la facture, avec la part récupérée', () => {
    const d = dossier(achat('TOTAL ORLY', 'carbu'), achat('SNCF', 'deplac'));
    const r = suite(d, depuisBanque(d).modifications);
    expect(r.banqueBis.map((l) => l.ventilation)).toMatchObject([
      [{ compte: '6251', ttc: 120, tva: 20, recup: 'non' }],
      [{ compte: '6061', ttc: 120, tva: 20, recup: '80' }],
    ]);
  });

  it('ne récupère pas dans Banque ce que le comptable a refusé dans Banque bis', () => {
    // une location de voiture : Banque ne peut pas la deviner, le comptable l'a dit dans Banque bis
    const { banque, pieces } = achat('LOCATION ZED', null);
    const d: Dossier = {
      ...dossier({ banque: banque.map((b) => ({ ...b, justif: null })), pieces: [] }),
      banqueBis: [
        {
          id: 'l1',
          banqueId: 'b-LOCATION ZED',
          date: '2026-03-10',
          libelle: 'LOCATION ZED',
          montant: -120,
          numero: 'BQ-2026-0001',
          validee: true,
          ventilation: [{ compte: '6135', ttc: 120, taux: 20, tva: 20, recup: 'non' }],
        },
      ],
    };
    const apres = suite(d, versBanque(d).modifications);
    expect(seul(apres).lien?.id).toBe('6135');
    // la facture arrive plus tard : sa TVA reste dans la charge
    const avecFacture: Dossier = {
      ...apres,
      banque: apres.banque.map((b) => ({ ...b, justif: banque[0]?.justif })),
      pieces,
    };
    expect(bankTva(avecFacture, seul(avecFacture))).toBe(0);
  });
});
