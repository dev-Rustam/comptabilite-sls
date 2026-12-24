import { describe, expect, it } from 'vitest';
import {
  LU_PAR,
  apresDepot,
  apresRelecture,
  autreMonnaie,
  cibleVentilation,
  decrireVenteEnMonnaie,
  dossierVide,
  ecranPieces,
  enregistrerPiece,
  importerEnEuros,
  importerQuandMeme,
  lireVentes,
  readPiece,
  suiviPiece,
  type Dossier,
  type Facture,
  type LecturePiece,
  type LigneBanque,
  type OutilsLecture,
  type Piece,
  type VenteEnMonnaie,
  type VenteRefusee,
} from '../src';
import { appliquer } from './appliquer';
import { FACTURES_AUTRE_MONNAIE, SIRET_SOCIETE } from './v1/factures-xml';

/** Factures électroniques qui ne sont pas en euros. Tout est inventé. */

const JOUR = '2026-06-20';
const xmlDe = (numero: string): string =>
  FACTURES_AUTRE_MONNAIE.find((f) => f.xml.includes(`>${numero}<`))?.xml ?? '';

const deposee: Piece = {
  id: 'p1',
  fileId: 'f1',
  name: 'facture.xml',
  mime: 'application/xml',
  status: 'a_lire',
  bankId: null,
};
const societe = (banque: LigneBanque[] = []): Dossier => ({
  ...dossierVide(),
  cfg: { siret: SIRET_SOCIETE },
  pieces: [deposee],
  banque,
});
const paiement = (id: string, montant: number): LigneBanque => ({
  id,
  date: '2026-06-12',
  libelle: 'OUTILLAGE INVENTE',
  montant,
});
const lire = (d: Dossier, xml: string): Promise<LecturePiece> =>
  readPiece(d, deposee, { texteFichier: () => Promise.resolve(xml) } as OutilsLecture);
const piece = (d: Dossier): Piece => d.pieces[0] as Piece;

describe('monnaie d’une facture', () => {
  it('l’euro, écrit autrement ou absent, n’est pas une autre monnaie', () => {
    expect(['EUR', 'eur', ' EUR ', '', null, undefined].map(autreMonnaie)).toEqual(
      Array(6).fill(''),
    );
    expect(['USD', ' usd '].map(autreMonnaie)).toEqual(['USD', 'USD']);
  });
});

describe('justificatif dans une autre monnaie que l’euro', () => {
  it('ses montants restent vides, et l’écran dit quoi faire', async () => {
    // un paiement de 1 200 € au même nom : ce n'est pas celui de cette facture de 1 200 USD
    const d = societe([paiement('b1', -1200)]);
    const R = apresDepot(d, deposee, await lire(d, xmlDe('USD-1')));
    expect([R.lue, R.rattachee]).toEqual([false, false]);
    const apres = appliquer(d, R.modifications);
    expect(piece(apres)).toMatchObject({
      status: 'a_saisir',
      numero: 'USD-1',
      fournisseur: 'Outillage Inventé Inc.',
      ht: null,
      tva: null,
      ttc: null,
      devise: 'USD',
      bankId: null,
    });
    const dit = /^Facture en USD \(1.200,00.USD TTC\) : tape HT, TVA et TTC en euros$/;
    const [ligne] = ecranPieces(apres, 2026, JOUR).pieces;
    expect(ligne?.etat?.niveau).toBe('alerte');
    expect(ligne?.etat?.texte).toMatch(dit);
    expect(ligne).toMatchObject({ ttc: '—', corriger: 'Taper le montant', creerAchat: false });
    const S = suiviPiece(piece(apres));
    expect(S.etat).toBe('a_reviser');
    expect(S.alertes[0]).toMatch(dit);
    // ni achat ni ventilation possibles sans montant en euros
    expect(cibleVentilation(apres, piece(apres), JOUR)).toBeNull();
  });

  it('corrigé à la main, il se rattache au paiement du bon montant en euros', async () => {
    const d = societe([paiement('b1', -1200), paiement('b2', -1104)]);
    const lu = appliquer(d, apresDepot(d, deposee, await lire(d, xmlDe('USD-1'))).modifications);
    const r = enregistrerPiece(lu, piece(lu), {
      fournisseur: 'Outillage Inventé Inc.',
      numero: 'USD-1',
      date: '2026-06-10',
      categorie: '',
      ht: '920',
      tva: '184',
      ttc: '1104',
      sens: 'achat',
    });
    if (!r.ok) throw new Error(r.message);
    const fini = piece(appliquer(lu, r.modifications));
    expect(fini).toMatchObject({ status: 'lue', ht: 920, tva: 184, ttc: 1104, bankId: 'b2' });
    expect(suiviPiece(fini).alertes).toEqual([]);
  });

  it('déposé depuis un paiement, il prend le montant payé et reste à vérifier', async () => {
    const d = societe([paiement('b2', -1104)]);
    const R = apresDepot(d, deposee, await lire(d, xmlDe('USD-1')), 'b2');
    expect(R.rattachee).toBe(true);
    const p = piece(appliquer(d, R.modifications));
    expect(p).toMatchObject({ status: 'lue', ttc: 1104, bankId: 'b2', fiable: false });
    expect(suiviPiece(p)).toEqual({
      etat: 'a_reviser',
      alertes: ['Facture en USD : vérifie les montants en euros'],
    });
  });

  it('un ancien justificatif, enregistré comme s’il était en euros, se corrige avec « Relire »', async () => {
    const d = societe();
    const ancien: Piece = { ...deposee, status: 'lue', ht: 1000, tva: 200, ttc: 1200 };
    const r = apresRelecture(d, ancien, await lire(d, xmlDe('USD-1')));
    if (!r.ok) throw new Error(r.message);
    expect(r.message).toContain('Facture en USD');
    expect(piece(appliquer({ ...d, pieces: [ancien] }, r.modifications))).toMatchObject({
      status: 'a_saisir',
      ttc: null,
    });
  });
});

describe('vente dans une autre monnaie que l’euro', () => {
  const importer = async (
    d: Dossier,
    lus: { xml: string | null; lecture?: LecturePiece },
  ): Promise<VenteEnMonnaie> => {
    const r = await lireVentes(
      d,
      [{ nom: 'vente.pdf', type: 'application/pdf' }],
      {
        texte: () => Promise.reject(new Error('inutile')),
        envoyer: () => Promise.resolve({ id: 'f1', name: 'vente.pdf' }),
        xmlDuPdf: () => Promise.resolve(lus.xml),
        lire: () => Promise.resolve(lus.lecture ?? {}),
      },
      JOUR,
    );
    expect([r.docs, r.bad, r.enMonnaie.length]).toEqual([[], 0, 1]);
    return r.enMonnaie[0] as VenteEnMonnaie;
  };

  it('dit ce qui est écrit sur la facture, et réclame les deux montants', async () => {
    const d = societe();
    const v = await importer(d, { xml: xmlDe('USD-2') });
    expect(decrireVenteEnMonnaie(v).replace(/[\u202f\u00a0]/g, ' ')).toBe(
      'Facture n° USD-2 · Client Inventé Inc. · 13/06/2026 · HT 2 000,00 USD + TVA 400,00 USD = TTC 2 400,00 USD',
    );
    const essai = (ht: string, tva: string): string | undefined => {
      const r = importerEnEuros(d, v, { ht, tva }, JOUR);
      return r.ok ? undefined : r.message;
    };
    expect(essai('', '341,10')).toBe('Tape le montant HT en euros');
    expect(essai(' € ', '341,10')).toBe('Tape le montant HT en euros');
    expect(essai('1705,50', '')).toBe("Tape la TVA en euros (0 s'il n'y en a pas)");
    expect(essai('1705,50', '0')).toBeUndefined();
  });

  it('trouvée par le serveur seulement, elle attend aussi ses montants', async () => {
    const d = societe();
    const lecture = await lire(d, xmlDe('USD-2'));
    const v = await importer(d, { xml: null, lecture: { ...lecture, par: LU_PAR.facturX } });
    expect(v).toMatchObject({ lue: { numero: 'USD-2' }, monnaie: 'USD', montants: null });
    expect(decrireVenteEnMonnaie(v)).toBe('Facture n° USD-2 · 13/06/2026 · montants en USD');
  });

  it('un numéro déjà pris : refusée comme les autres, avec ses montants en euros', async () => {
    const existante: Facture = { id: 'f0', numero: 'USD-2', client: 'Client Inventé Inc.' };
    const d: Dossier = { ...societe(), factures: [existante] };
    const v = await importer(d, { xml: xmlDe('USD-2') });
    const r = importerEnEuros(d, v, { ht: '1705,50', tva: '341,10' }, JOUR);
    if (!r.ok) throw new Error(r.message);
    expect([r.import.ok, r.import.skip, r.import.modifications]).toEqual([0, 1, []]);
    const refus = r.import.refusees[0] as VenteRefusee;
    expect(refus.existante).toBe(existante);
    // « Importer quand même » ne fait pas revenir les dollars
    expect(importerQuandMeme(d, refus, JOUR).modifications[0]).toMatchObject({
      collection: 'factures',
      donnees: { totaux: { ht: 1705.5, tva: 341.1, ttc: 2046.6 } },
    });
  });
});
