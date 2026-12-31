import { describe, expect, it } from 'vitest';
import {
  type Dossier,
  type Ecriture,
  type LigneBanque,
  type LigneVentilee,
  type Modification,
  type Piece,
  type ResultatSaisie,
  achatAModifier,
  ajouterRegle,
  apercuEcritures,
  balance,
  bankTva,
  checks,
  cibleVentilation,
  creerAchatVentile,
  delierBanque,
  dossierVide,
  ecranImmos,
  ecranBanque,
  ecrituresDe,
  enregistrerAchat,
  entries,
  ficheImmo,
  fournisseurs,
  formeVentilation,
  lienLab,
  lignesBanqueAVentiler,
  linkBank,
  numeroCompte,
  ongletsSuivi,
  proposerCompteAchat,
  r2,
  refusVentilationBanque,
  relevesParMois,
  resultat,
  salesMatches,
  suiviAchat,
  suiviPiece,
  texteCompte,
  tvaMonth,
  ventilationAchat,
  ventilerAchat,
  ventilerBanque,
  ventilerVente,
} from '../src';

/** `expect.stringContaining`, typé. */
const contient = (t: string): unknown => expect.stringContaining(t);
const tout = (): boolean => true;
const l = (compte: string, ht: number, tva = 0, libelle = ''): LigneVentilee => ({
  compte,
  libelle,
  ht,
  tva,
});

function dossier(): Dossier {
  return {
    ...dossierVide(),
    factures: [
      {
        id: 'f1',
        numero: 'F-1',
        client: 'Client Exemple',
        date: '2026-03-02',
        taux: 20,
        lignes: [{ desc: 'Pose', qte: 1, pu: 1000 }],
      },
    ],
    achats: [
      {
        id: 'a1',
        type: 'france',
        date: '2026-03-03',
        fournisseur: 'Fournitures Exemple',
        ht: 100,
        tva: 20,
        justif: { id: 'x.pdf', name: 'x.pdf' },
      },
      {
        id: 'a2',
        type: 'import',
        date: '2026-03-04',
        fournisseur: 'Usine Exemple',
        ht: 1000,
        droits: 50,
        base: 1050,
        tvaImport: 210,
      },
    ],
    banque: [
      { id: 'b1', date: '2026-03-05', libelle: 'CB MAGASIN ESSAI', montant: -120 },
      { id: 'b2', date: '2026-03-06', libelle: 'REMISE CARTES', montant: 117 },
    ],
  };
}

/** Enregistre dans le dossier ce que le moteur demande. */
function appliquer(d: Dossier, r: ResultatSaisie | Modification[]): Dossier {
  if (!Array.isArray(r) && !r.ok) throw new Error(r.message);
  for (const m of Array.isArray(r) ? r : r.modifications) {
    if (m.op !== 'modifier') continue;
    const L = d[m.collection] as { id: string }[];
    Object.assign(L.find((x) => x.id === m.id) ?? {}, m.donnees);
  }
  return d;
}

const montants = (E: readonly Ecriture[]): unknown[] => E.map((e) => [e.c, e.de, e.cr]);
function equilibre(d: Dossier): void {
  const E = entries(d, tout);
  const parPiece = new Map<string, number>();
  for (const e of E) parPiece.set(e.p, r2((parPiece.get(e.p) ?? 0) + e.de - e.cr));
  expect([...parPiece.values()].every((v) => v === 0)).toBe(true);
}
const banque = (d: Dossier, id: string): LigneBanque =>
  d.banque.find((b) => b.id === id) as LigneBanque;

describe('ventilation d’une vente et d’un achat', () => {
  it('une vente se répartit sur plusieurs comptes de produits, la TVA ne bouge pas', () => {
    const d = dossier();
    const avant = tvaMonth(d, 2026, 3);
    appliquer(d, ventilerVente(d.factures[0]!, [l('707', 333.33), l('706', 666.67)]));
    expect(montants(ecrituresDe(d, 'factures', 'f1'))).toEqual([
      ['411', 1200, 0],
      ['707', 0, 333.33],
      ['706', 0, 666.67],
      ['44571', 0, 200],
    ]);
    expect(tvaMonth(d, 2026, 3)).toEqual(avant);
    expect(resultat(d, 2026).ca).toBe(1000);
    equilibre(d);
  });

  it('un achat se répartit sur plusieurs comptes de charges ; une remise passe au crédit', () => {
    const d = dossier();
    const res = resultat(d, 2026).res;
    appliquer(d, ventilerAchat(d, d.achats[0]!, [l('6063', 80), l('6241', 30), l('609', -10)]));
    expect(montants(ecrituresDe(d, 'achats', 'a1'))).toEqual([
      ['6063', 80, 0],
      ['6241', 30, 0],
      ['609', 0, 10],
      ['44566', 20, 0],
      ['401', 0, 120],
    ]);
    expect(resultat(d, 2026).res).toBe(res);
    equilibre(d);
  });

  it('un import ventilé garde ses droits de douane en 607 et sa TVA autoliquidée', () => {
    const d = dossier();
    appliquer(d, ventilerAchat(d, d.achats[1]!, [l('607', 900), l('6063', 100)]));
    const B = balance(ecrituresDe(d, 'achats', 'a2'));
    expect(B.map((b) => [b.c, b.solde])).toEqual([
      ['401', -1050],
      ['4452', -210],
      ['44566', 210],
      ['6063', 100],
      ['607', 950],
    ]);
  });

  it('refuse ce qui ne tombe pas juste, un compte inconnu ou du mauvais côté', () => {
    const [f] = dossier().factures;
    const [a] = dossier().achats;
    expect(ventilerVente(f!, [l('707', 500), l('706', 499.99)])).toMatchObject({
      ok: false,
      message: contient('Il reste 0,01'),
    });
    expect(ventilerAchat(dossierVide(), a!, [l('6063', 80), l('6241', 30)])).toMatchObject({
      ok: false,
      message: contient('de trop'),
    });
    expect(ventilerAchat(dossierVide(), a!, [l('707', 100)]).ok).toBe(false);
    expect(ventilerVente(f!, [l('607', 1000)]).ok).toBe(false);
    expect(ventilerAchat(dossierVide(), a!, [l('699999', 100)]).ok).toBe(false);
    expect(ventilerAchat(dossierVide(), a!, []).ok).toBe(false);
    for (const faux of [null, 'x', [null], [{ compte: '607', ht: '100' }], [{ compte: 607 }]])
      expect(formeVentilation('achat', faux)).not.toBe('');
    expect(formeVentilation('achat', [{ compte: '607', ht: 10.001 }])).not.toBe('');
  });

  it('modifier l’achat garde la ventilation si elle tombe juste, sinon le dit', () => {
    const d = dossier();
    appliquer(d, ventilerAchat(d, d.achats[0]!, [l('6063', 80), l('6241', 20)]));
    const a = { ...d.achats[0]!, suivi: 'pret', remarque: 'vu' };
    const saisie = {
      type: 'france',
      date: '2026-03-03',
      fournisseur: 'Fournitures Exemple',
      libelle: '',
      ht: 100,
      tva: 20,
      produits: [],
    };
    const meme = enregistrerAchat(d, a, saisie);
    expect(meme).toMatchObject({
      modifications: [
        {
          donnees: {
            suivi: 'pret',
            remarque: 'vu',
            ventilation: [
              { compte: '6063', ht: 80 },
              { compte: '6241', ht: 20 },
            ],
          },
        },
      ],
    });
    const autre = enregistrerAchat(d, a, { ...saisie, ht: 90 });
    expect(autre).toMatchObject({ ok: true, alerte: contient('ventilation') });
    if (autre.ok) expect(autre.modifications[0]).not.toHaveProperty('donnees.ventilation');
    // une ligne seule suit le nouveau montant
    const seule = enregistrerAchat(
      d,
      { ...a, ventilation: [{ compte: '6063', ht: 100 }] },
      { ...saisie, ht: 90 },
    );
    expect(seule).toMatchObject({
      modifications: [{ donnees: { ventilation: [{ compte: '6063', ht: 90 }] } }],
    });
  });

  it('un achat modifié depuis l’écran garde le compte de sa catégorie', () => {
    const a = { ...dossier().achats[0]!, cat: 'repas' };
    const r = enregistrerAchat(dossierVide(), achatAModifier(a), {
      type: 'france',
      date: '2026-03-03',
      fournisseur: 'Restaurant Exemple',
      libelle: '',
      ht: 50,
      tva: 5,
      produits: [],
    });
    if (!r.ok || r.modifications[0]?.op !== 'remplacer') throw new Error('refusé');
    expect(ventilationAchat({ id: 'a1', ...r.modifications[0].donnees })).toEqual([
      { compte: '6256', libelle: '', ht: 50, tva: 0 },
    ]);
  });

  it('une ventilation qui ne tombe plus juste est ignorée et signalée', () => {
    const [a] = dossier().achats;
    const perimee = {
      ...a!,
      ventilation: [
        { compte: '6063', ht: 80 },
        { compte: '6241', ht: 30 },
      ],
    };
    expect(ventilationAchat(perimee)).toEqual([{ compte: '607', libelle: '', ht: 100, tva: 0 }]);
    expect(suiviAchat(perimee).etat).toBe('a_reviser');
  });

  it('propose le compte choisi la dernière fois pour ce fournisseur', () => {
    const d = dossier();
    d.achats[0]!.ventilation = [{ compte: '6064', ht: 100 }];
    const neuf = { ...d.achats[0]!, id: 'a9', ventilation: null };
    expect(proposerCompteAchat(d, neuf)).toEqual({
      compte: '6064',
      raison: 'comme la dernière fois',
    });
    expect(proposerCompteAchat(d, { ...neuf, fournisseur: 'Garage Exemple' }).compte).toBe('61551');
    expect(proposerCompteAchat(d, { ...neuf, fournisseur: 'Inconnu' }).compte).toBe('607');
  });
});

describe('ventilation d’une opération bancaire', () => {
  it('une dépense répartie déduit la TVA de chaque part, si la facture est là', () => {
    const d = dossier();
    const V = [l('6063', 50, 10), l('6256', 60)];
    const r = ventilerBanque(d, banque(d, 'b1'), V);
    expect(r).toMatchObject({ ok: true, alerte: contient('Sans facture') });
    appliquer(d, r);
    // sans facture : tout est compté TTC
    expect(bankTva(d, banque(d, 'b1'))).toBe(0);
    expect(montants(ecrituresDe(d, 'banque', 'b1'))).toEqual([
      ['6063', 60, 0],
      ['6256', 60, 0],
      ['512', 0, 120],
    ]);
    equilibre(d);
    banque(d, 'b1').justif = { id: 'y.pdf', name: 'y.pdf' };
    expect(bankTva(d, banque(d, 'b1'))).toBe(10);
    expect(tvaMonth(d, 2026, 3).ded).toBe(30);
    expect(montants(ecrituresDe(d, 'banque', 'b1'))).toEqual([
      ['6063', 50, 0],
      ['6256', 60, 0],
      ['44566', 10, 0],
      ['512', 0, 120],
    ]);
    equilibre(d);
    expect(ecranBanque(d, 2026, 0).lignes.find((x) => x.b.id === 'b1')?.classement).toBe(
      'Ventilé sur 2 comptes',
    );
  });

  it('la part en immobilisation a sa TVA en 44562 et sa fiche à créer', () => {
    const d = dossier();
    banque(d, 'b1').justif = { id: 'y.pdf', name: 'y.pdf' };
    appliquer(d, ventilerBanque(d, banque(d, 'b1'), [l('2183', 80, 16), l('6063', 20, 4)]));
    expect(montants(ecrituresDe(d, 'banque', 'b1'))).toEqual([
      ['2183', 80, 0],
      ['6063', 20, 0],
      ['44562', 16, 0],
      ['44566', 4, 0],
      ['512', 0, 120],
    ]);
    expect(ecranImmos(d, 2026).sansFiche.map((b) => b.id)).toEqual(['b1']);
    expect(ficheImmo(d, null, 'b1', '2026-03-10')).toMatchObject({ compte: '2183' });
    equilibre(d);
  });

  it('un encaissement net de commission : vente, TVA collectée et commission', () => {
    const d = dossier();
    appliquer(d, ventilerBanque(d, banque(d, 'b2'), [l('707', 100, 20), l('627', -3)]));
    expect(montants(ecrituresDe(d, 'banque', 'b2'))).toEqual([
      ['512', 117, 0],
      ['707', 0, 100],
      ['627', 3, 0],
      ['44571', 0, 20],
    ]);
    const t = tvaMonth(d, 2026, 3);
    expect([t.ventesHT, t.coll]).toEqual([1100, 220]);
    equilibre(d);
    // ventilée à la main, elle n'est plus reprise par le rapprochement automatique
    d.factures[0]!.totaux = { ht: 97.5, tva: 19.5, ttc: 117 };
    expect(salesMatches(d)).toEqual([]);
  });

  it('refuse une TVA impossible et un total faux', () => {
    const d = dossier();
    const b1 = banque(d, 'b1');
    const v = (...L: LigneVentilee[]) => refusVentilationBanque(b1, L);
    expect(v(l('6063', 100, 20))).toBe('');
    expect(v(l('6063', 90, 30))).toContain('20 %');
    expect(v(l('616', 100, 20))).toBe('');
    expect(v(l('6451', 100, 20))).toContain('6451');
    expect(v(l('6063', 100, 10))).toContain('Il reste 10,00');
    const b2 = banque(d, 'b2');
    expect(refusVentilationBanque(b2, [l('707', 110.9, 6.1)])).toContain('20 %');
  });

  it('sur un seul compte avec la TVA habituelle, c’est un classement ordinaire', () => {
    const d = dossier();
    const r = ventilerBanque(d, banque(d, 'b2'), [l('707', 97.5, 19.5)]);
    expect(r).toMatchObject({
      modifications: [
        { id: 'b2', donnees: { lien: { type: 'other', id: 'ventes' }, ventilation: null } },
      ],
    });
  });

  it('une opération à classer s’ouvre avec le compte proposé, jamais vide si on en connaît un', () => {
    const d = dossier();
    const loyer: LigneBanque = {
      id: 'b3',
      date: '2026-03-07',
      libelle: 'PRLV LOYER BUREAU',
      montant: -800,
    };
    expect(lignesBanqueAVentiler(d, loyer)).toEqual([
      { compte: '6132', libelle: '', ht: 800, tva: 0 },
    ]);
    expect(lignesBanqueAVentiler(d, { ...loyer, libelle: 'XYZ' })[0]?.compte).toBe('');
  });

  it('changer le classement efface l’ancienne ventilation', () => {
    const d = dossier();
    appliquer(d, ventilerBanque(d, banque(d, 'b1'), [l('6063', 60), l('6256', 60)]));
    expect(delierBanque(banque(d, 'b1'))[0]).toMatchObject({
      donnees: { lien: null, ventilation: null },
    });
    appliquer(d, linkBank(d, 'b1', '6064'));
    expect(montants(ecrituresDe(d, 'banque', 'b1'))).toEqual([
      ['6064', 120, 0],
      ['512', 0, 120],
    ]);
    expect(lienLab(d, banque(d, 'b1').lien)).toContain('6064');
  });

  it('une facture manque tant qu’une des parts en demande une', () => {
    const d = dossier();
    appliquer(d, ventilerBanque(d, banque(d, 'b1'), [l('580', 60), l('6256', 60)]));
    expect(checks(d, 2026, '2026-04-01').miss.map((b) => b.id)).toEqual(['b1']);
    appliquer(d, ventilerBanque(d, banque(d, 'b1'), [l('580', 60), l('455', 60)]));
    expect(checks(d, 2026, '2026-04-01').miss).toEqual([]);
  });

  it('une règle écrite par l’utilisateur passe avant les propositions habituelles', () => {
    const d = { ...dossier(), achats: [] };
    expect(ajouterRegle({}, 'ab', '6063').ok).toBe(false);
    expect(ajouterRegle({}, 'magasin', '999').ok).toBe(false);
    const r = ajouterRegle({ nom: 'Essai' }, 'Magasin essai', '6064');
    if (!r.ok || r.modifications[0]?.op !== 'regler') throw new Error('refusé');
    d.cfg = r.modifications[0].donnees;
    expect(d.cfg.nom).toBe('Essai');
    expect(ecranBanque(d, 2026, 0).sug.b1).toBe('other|6064');
  });
});

describe('suivi des documents', () => {
  it('range tout seul, sauf si l’utilisateur a choisi', () => {
    const [a, imp] = dossier().achats;
    expect(suiviAchat(a!).etat).toBe('pret');
    expect(suiviAchat(imp!)).toEqual({ etat: 'a_reviser', alertes: ['Justificatif manquant'] });
    expect(suiviAchat({ ...imp!, suivi: 'pret' }).etat).toBe('pret');
    expect(suiviPiece({ id: 'p', status: 'a_lire' }).etat).toBe('en_cours');
    expect(suiviPiece({ id: 'p', status: 'a_saisir' }).etat).toBe('a_reviser');
    const O = ongletsSuivi(['pret', 'a_reviser', 'archive', 'pret']);
    expect(O.map((o) => [o.cle, o.n])).toEqual([
      ['boite', 3],
      ['a_reviser', 1],
      ['pret', 2],
      ['a_valider', 0],
      ['archive', 1],
    ]);
  });

  it('archiver ne change aucun calcul', () => {
    const d = dossier();
    const avant = entries(d, tout);
    for (const x of [...d.factures, ...d.achats, ...d.banque]) x.suivi = 'archive';
    expect(entries(d, tout)).toEqual(avant);
  });

  it('relevés par mois et texte des comptes', () => {
    expect(relevesParMois(dossier(), 2026)).toEqual([
      { mois: '2026-03', n: 2, debit: 120, credit: 117, aRapprocher: 2 },
    ]);
    for (const c of ['6063', '6061', '707', '6226', '6251', '2183'])
      expect(numeroCompte(texteCompte(c)), texteCompte(c)).toBe(c);
  });
});

describe('ventilation depuis un justificatif', () => {
  const J = '2026-04-01';
  const piece: Piece = {
    id: 'p1',
    fileId: 'p1.pdf',
    name: 'facture.pdf',
    status: 'lue',
    sens: 'achat',
    date: '2026-03-05',
    fournisseur: 'Fournitures Exemple',
    ht: 100,
    tva: 20,
    ttc: 120,
  };

  it('va dans l’achat, le paiement ou la facture auxquels le document est relié', () => {
    const d = dossier();
    const genre = (p: Partial<Piece>): string | undefined =>
      cibleVentilation(d, { ...piece, ...p }, J)?.genre;
    expect(cibleVentilation(d, { ...piece, achatId: 'a1' }, J)).toMatchObject({
      genre: 'achat',
      achat: { id: 'a1' },
      nouveau: false,
    });
    expect(genre({ bankId: 'b1' })).toBe('banque');
    banque(d, 'b1').lien = { type: 'buy', id: 'a1' };
    expect(cibleVentilation(d, { ...piece, bankId: 'b1' }, J)).toMatchObject({
      achat: { id: 'a1' },
      nouveau: false,
    });
    banque(d, 'b2').lien = { type: 'inv', id: 'f1' };
    expect(genre({ bankId: 'b2' })).toBe('vente');
    expect(cibleVentilation(d, piece, J)).toMatchObject({ genre: 'achat', nouveau: true });
    expect(genre({ ttc: null })).toBeUndefined();
    expect(genre({ sens: 'autre' })).toBeUndefined();
  });

  it('crée l’achat avec sa ventilation, et l’aperçu montre les écritures avant d’enregistrer', () => {
    const d = dossier();
    const refus = creerAchatVentile(d, piece, J, [l('6063', 60), l('6241', 30)]);
    expect(refus.ok).toBe(false);
    const r = creerAchatVentile(d, piece, J, [l('6063', 60), l('6241', 40)]);
    if (!r.ok) throw new Error(r.message);
    const cree = r.modifications.find((m) => m.op === 'remplacer' && m.collection === 'achats');
    if (cree?.op !== 'remplacer') throw new Error('achat absent');
    expect(montants(apercuEcritures(d, r.modifications, 'achats', cree.id))).toEqual([
      ['6063', 60, 0],
      ['6241', 40, 0],
      ['44566', 20, 0],
      ['401', 0, 120],
    ]);
    // un aperçu n'enregistre rien
    expect(d.achats).toHaveLength(2);
  });

  it('les fournisseurs réunissent leurs achats de l’année, malgré les accents et majuscules', () => {
    const d = dossier();
    d.achats.push({ ...d.achats[0]!, id: 'a3', fournisseur: 'FOURNITURES EXEMPLE', justif: null });
    d.achats.push({ ...d.achats[0]!, id: 'a4', date: '2025-03-03' });
    expect(fournisseurs(d, 2026).find((f) => /fournitures/i.test(f.nom))).toMatchObject({
      n: 2,
      ht: 200,
      paye: 240,
      manquants: 1,
    });
  });
});
