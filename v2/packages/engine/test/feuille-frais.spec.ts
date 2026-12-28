import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import {
  type Achat,
  type Dossier,
  type EnteteFeuille,
  type FabriquePdf,
  type Personne,
  type SaisieTrajet,
  chaineDocument,
  champsGardes,
  checks,
  choixNotes,
  completerModele,
  comptesFrais,
  dernierTrajet,
  dossierVide,
  enregistrerTrajet,
  entries,
  enteteFeuille,
  feuilleFrais,
  fournisseurs,
  messagesTrajet,
  montantTrajet,
  noteFraisPdf,
  preciserNote,
  rubriqueFrais,
} from '../src';
import { appliquer } from './appliquer';

// personnes, commerces et montants inventés
const camille: Personne = { genre: 'salarie', id: 's1', nom: 'Camille Essai' };
const JOUR = '2026-05-12';
const note = (id: string, o: Partial<Achat>): Achat => ({
  id,
  type: 'france',
  date: '2026-05-04',
  fournisseur: 'Boutique',
  ht: 10,
  tva: 0,
  justif: { id: 'f' + id, name: id + '.pdf' },
  avance: camille,
  ventilation: [{ compte: '6063', ht: Number(o.ht ?? 10) }],
  ...o,
});
const dossier = (achats: Achat[], o: Partial<Dossier> = {}): Dossier => ({
  ...dossierVide(),
  cfg: { nom: 'Atelier Exemple', siret: '123 456 789 00012', dirigeant: 'Paul Lenoir, Gérant' },
  salaries: [{ id: 's1', nom: 'Camille Essai', emploi: 'Responsable des ventes' }],
  achats,
  ...o,
});
const trajet = (o: Partial<SaisieTrajet> = {}): SaisieTrajet => ({
  personne: camille,
  date: '2026-05-04',
  trajet: ' Reims – Paris ',
  km: '150',
  // une indemnité inventée pour l'essai : le logiciel n'en propose aucune
  taux: '0,333',
  vehicule: 'Citadine 5 CV',
  ...o,
});
const compte = (d: Dossier) => {
  const [c] = comptesFrais(d);
  if (!c) throw new Error('aucune note');
  return c;
};
const ecritures = (d: Dossier) => entries(d, () => true).map((e) => [e.c, e.de, e.cr]);
const VIDE: EnteteFeuille = { poste: '', objet: '', depart: '', retour: '', vehicule: '' };
const nouveau: FabriquePdf = (o) => new jsPDF(o);
/** Les textes écrits dans un PDF, dans l'ordre. */
const textes = (pdf: { output(t: 'arraybuffer'): ArrayBuffer }): string =>
  [
    ...Buffer.from(pdf.output('arraybuffer'))
      .toString('latin1')
      .matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g),
  ]
    .map((m) => (m[1] ?? '').replace(/\\(.)/g, '$1').replace(/\x80/g, '€'))
    .join('\n');

describe('trajets en voiture', () => {
  it('distance × indemnité, sans TVA ni facture à fournir', () => {
    expect(montantTrajet({ km: '150', taux: '0,333' })).toBe(49.95);
    const d0 = dossier([]);
    const r = enregistrerTrajet(null, trajet(), () => 't1');
    if (!r.ok) throw new Error(r.message);
    expect(r.message).toMatch(/^Trajet enregistré · 49,95\s€ à rembourser à Camille Essai$/);
    const d = appliquer(d0, r.modifications);
    expect(d.achats[0]).toMatchObject({
      libelle: 'Reims – Paris',
      ht: 49.95,
      tva: 0,
      detailFrais: { km: 150, taux: 0.333, vehicule: 'Citadine 5 CV' },
      ventilation: [{ compte: '6251', ht: 49.95 }],
    });
    expect(compte(d)).toMatchObject({ du: 49.95, ecart: 49.95 });
    // la dépense au 6251, la dette au compte du salarié
    expect(ecritures(d)).toEqual([
      ['6251', 49.95, 0],
      ['4286', 0, 49.95],
    ]);
    // rien ne réclame de facture, et personne n'est ajouté aux fournisseurs
    expect(
      checks(d, 2026, JOUR)
        .C.map((c) => c.txt)
        .join(),
    ).not.toContain('sans justificatif');
    expect(fournisseurs(d, 2026)).toEqual([]);
    expect(chaineDocument(d, 'achat', 't1', JOUR)[0]).toMatchObject({ niveau: 'ok' });

    // corrigé : même fiche, nouveau montant
    const a = d.achats[0] as Achat;
    const c = enregistrerTrajet(a, trajet({ km: 100, vehicule: '' }), () => 'autre');
    if (!c.ok) throw new Error(c.message);
    const apres = appliquer(d, c.modifications);
    expect(apres.achats).toHaveLength(1);
    expect(apres.achats[0]).toMatchObject({ id: 't1', ht: 33.3, detailFrais: { km: 100 } });
    // l'achat réécrit avec un autre montant n'est plus un trajet
    expect(champsGardes(a, 49.95).champs.detailFrais).toEqual(a.detailFrais);
    expect(champsGardes(a, 60).champs.detailFrais).toEqual({ vehicule: 'Citadine 5 CV' });
  });

  it('refuse ce qui manque, avec une phrase pour chaque champ', () => {
    for (const [o, message] of [
      [{ personne: null }, messagesTrajet.personne],
      [{ date: '' }, messagesTrajet.date],
      [{ trajet: ' ' }, messagesTrajet.trajet],
      [{ km: '' }, messagesTrajet.km],
      [{ km: '-5' }, messagesTrajet.km],
      [{ km: '999999' }, messagesTrajet.km],
      [{ taux: '' }, messagesTrajet.taux],
      [{ taux: '52' }, messagesTrajet.taux],
    ] as const)
      expect(enregistrerTrajet(null, trajet(o), () => 'x')).toEqual({ ok: false, message });
  });

  it('le dernier trajet remplit le suivant', () => {
    const t = (id: string, date: string): Achat =>
      note(id, { date, detailFrais: { km: 5, taux: 1 } });
    expect(dernierTrajet([t('a', '2026-01-02'), t('b', '2026-03-02'), note('c', {})])?.id).toBe(
      'b',
    );
    expect(dernierTrajet([note('c', {})])).toBeUndefined();
  });
});

describe('feuille de note de frais', () => {
  const NOTES = [
    note('hotel', {
      fournisseur: 'Hôtel du Port',
      ht: 180,
      date: '2026-05-05',
      detailFrais: { quantite: 2 },
    }),
    note('resto', { fournisseur: 'Brasserie du Port', libelle: 'Déjeuner client', ht: 50, tva: 5 }),
    note('taxi', { fournisseur: 'Taxi Inventé', ht: 40, date: '2026-04-28' }),
    note('km', {
      fournisseur: 'Trajet en voiture',
      libelle: 'Reims – Paris',
      ht: 49.95,
      justif: null,
      detailFrais: { km: 150, taux: 0.333, vehicule: 'Citadine 5 CV' },
    }),
  ];

  it('range chaque note, et le choix fait à la main l’emporte', () => {
    expect(NOTES.map(rubriqueFrais)).toEqual(['hebergement', 'repas', 'autres', 'deplacement']);
    const taxi = NOTES[2] as Achat;
    const r = preciserNote(taxi, { rubrique: 'repas', quantite: 3 });
    if (!r.ok) throw new Error(r.message);
    const d = appliquer(dossier(NOTES), r.modifications);
    const apres = d.achats.find((a) => a.id === 'taxi') as Achat;
    expect(rubriqueFrais(apres)).toBe('repas');
    // compte de repas sans aucun mot reconnu
    expect(rubriqueFrais(note('x', { ventilation: [{ compte: '6256', ht: 10 }] }))).toBe('repas');
    // 40 € ne se partagent pas en trois parts égales au centime : pas de prix unitaire faux
    const F = feuilleFrais(compte(d), ['taxi'], VIDE, JOUR);
    expect(F.tableaux[0]?.lignes[0]).toMatchObject({ quantite: 3, unite: null, total: 40 });
  });

  it('le total est celui des notes, déjà remboursé compris', () => {
    const d = dossier(NOTES, {
      banque: [
        {
          id: 'v',
          date: '2026-05-10',
          libelle: 'VIR ESSAI',
          montant: -40,
          frais: camille,
          lien: { type: 'other', id: '4286' },
        },
      ],
    });
    const c = compte(d);
    const F = feuilleFrais(
      c,
      NOTES.map((a) => a.id),
      enteteFeuille(d, c),
      JOUR,
    );
    expect(F.total).toBe(c.du);
    expect(F).toMatchObject({ total: 324.95, rembourse: 40, nom: 'Camille Essai' });
    expect(F.entete).toMatchObject({ poste: 'Responsable des ventes', vehicule: 'Citadine 5 CV' });
    expect(F.tableaux.map((t) => [t.titre, t.total])).toEqual([
      ['Déplacement', 49.95],
      ['Repas', 55],
      ['Hébergement', 180],
      ['Autres', 40],
    ]);
    expect(F.tableaux[2]?.lignes[0]).toMatchObject({ quantite: 2, unite: 90 });
    expect(choixNotes(c).map((x) => [x.texte, x.ids.length])).toEqual([
      ['À rembourser', 3],
      ['Mai 2026', 3],
      ['Avril 2026', 1],
      ['Toutes ses notes', 4],
    ]);
  });

  it('écrit le PDF, avec la couleur et la police du modèle de facture', () => {
    const d = dossier(NOTES);
    const c = compte(d);
    const entete = {
      ...enteteFeuille(d, c),
      objet: 'Salon des artisans',
      depart: '2026-05-04T08:30',
      retour: '2026-05-06',
    };
    const feuille = feuilleFrais(
      c,
      NOTES.map((a) => a.id),
      entete,
      JOUR,
    );
    const r = noteFraisPdf(nouveau, { cfg: d.cfg, feuille });
    if (!r.ok) throw new Error(r.erreur);
    expect(r.nom).toBe('note-de-frais-camille-essai-2026-05-12.pdf');
    const t = textes(r.pdf);
    for (const x of [
      'Note de frais',
      'Atelier Exemple',
      'SIRET 123 456 789 00012',
      'Responsable des ventes',
      'Salon des artisans',
      '04/05/2026 à 08:30',
      '06/05/2026',
      'Indemnité / km',
      '0,333 €',
      '49,95 €',
      '324,95 €',
      '12/05/2026',
      'Signature',
    ])
      expect(t, x).toContain(x);
    expect(t).not.toContain('Déjà remboursé');
    const autre = noteFraisPdf(nouveau, {
      cfg: d.cfg,
      feuille: feuilleFrais(c, ['taxi'], VIDE, JOUR),
      modele: completerModele({ couleur: '#1f4e79', police: 'classique' }),
    });
    if (!autre.ok) throw new Error(autre.erreur);
    const brut = Buffer.from(autre.pdf.output('arraybuffer')).toString('latin1');
    expect(brut).toContain('0.122 0.306 0.475 rg');
    expect(textes(autre.pdf)).not.toContain('Véhicule');
    expect(noteFraisPdf(nouveau, { cfg: {}, feuille: feuilleFrais(c, [], VIDE, JOUR) }).ok).toBe(
      false,
    );
  });

  it('sans nom ni SIRET de société, les mots du cadre ne sont pas coupés', () => {
    const c = compte(dossier(NOTES));
    const entete = {
      poste: 'Responsable des ventes',
      objet: 'Salon professionnel',
      depart: '2026-05-04T08:30',
      retour: '',
      vehicule: 'Citadine 5 CV',
    };
    for (const cfg of [{}, { nom: 'Atelier Exemple' }]) {
      const r = noteFraisPdf(nouveau, { cfg, feuille: feuilleFrais(c, ['taxi'], entete, JOUR) });
      if (!r.ok) throw new Error(r.erreur);
      const t = textes(r.pdf);
      for (const x of [
        'Camille Essai',
        'Responsable des ventes',
        'Salon professionnel',
        '04/05/2026 à 08:30',
        'Citadine 5 CV',
      ])
        expect(t, x).toContain(x);
    }
  });

  it('une longue feuille reprend ses titres page après page', () => {
    const L = Array.from({ length: 70 }, (_, i) =>
      note('n' + i, {
        fournisseur: 'Fournitures ' + i,
        libelle:
          i % 9
            ? ''
            : 'Un libellé assez long pour tenir sur plusieurs lignes du tableau de la feuille',
      }),
    );
    const c = compte(dossier(L));
    const r = noteFraisPdf(nouveau, {
      cfg: {},
      feuille: feuilleFrais(
        c,
        L.map((a) => a.id),
        VIDE,
        JOUR,
      ),
    });
    if (!r.ok) throw new Error(r.erreur);
    const t = textes(r.pdf);
    expect(t).toContain('Autres (suite)');
    expect(t).toContain('Page 3/3');
    for (const a of L) expect(t).toContain(String(a.fournisseur));
  });
});
