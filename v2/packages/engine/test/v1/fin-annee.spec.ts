import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUCUNE_IMMO,
  IMMO_CPT,
  OD_T,
  aucuneEcritureFinAnnee,
  champsEcriture,
  dureeProposee,
  ecranFinAnnee,
  ecranImmos,
  enregistrerEcriture,
  enregistrerImmo,
  eur,
  ficheEcriture,
  ficheImmo,
  frDate,
  messagesFinAnnee,
  num,
  planImmo,
  reprendreFacture,
  type Dossier,
  type SaisieEcriture,
  type SaisieImmo,
} from '../../src';
import { chargerV1, type V1 } from './charger';
import { copieJson, hasard, jeu } from './jeux';
import { casesV1, enV1, laisserFinir, suivreMessages } from './modifs';

const AUJOURDHUI = '2026-06-15';
const ANNEES = [2024, 2025, 2026, 2027, 2031];

/**
 * Le jeu d'essai, sans les écritures d'un type inconnu et sans libellé (elles
 * font planter l'écran de la v1), et avec des paiements classés en
 * immobilisation : certains ont une fiche, d'autres non.
 */
function dossier(graine: number): Dossier {
  const d = copieJson(jeu(graine));
  d.odinv = d.odinv.filter((o) => o.libelle || o.type !== 'inconnu');
  const sorties = d.banque.filter((b) => num(b.montant) < 0 && !b.justif);
  sorties.slice(0, 7).forEach((b, i) => {
    b.lien = { type: 'other', id: ['2183', '2154', '2182', '205', '211'][i % 5] as string };
    b.tva = i % 2 ? 0 : 41.67;
  });
  d.immos.slice(0, 3).forEach((im, i) => {
    const b = sorties[i];
    if (b) im.bankId = b.id;
  });
  return d;
}

describe('immobilisations et écritures de fin d’année : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1(AUJOURDHUI);
    messages = suivreMessages(v1);
  });
  afterAll(() => v1?.fermer());

  const json = <T>(code: string): T => JSON.parse(v1.executer(code) as string) as T;

  it.each([1, 2, 3, 4, 5])('tableau des immobilisations et alertes, jeu n° %i', (graine) => {
    const d = dossier(graine);
    let sansTva = 0;
    let sansFiche = 0;
    for (const Y of ANNEES) {
      v1.definir({ ...d, Y, Q: 0 });
      v1.executer('renderImmos()');
      const E = ecranImmos(d, Y);
      expect(casesV1(v1, '#immoBox')).toEqual([
        ...E.lignes.map((l) => [
          String(l.im.libelle ?? '') + (l.cedee ? ' ' + l.cedee : ''),
          String(l.im.compte ?? ''),
          l.service,
          eur(num(l.im.valeur)),
          l.duree,
          eur(l.dot),
          eur(l.cum),
          eur(l.vnc),
          'PlanModifier',
        ]),
        ['Total', '', '', eur(E.total.v), '', eur(E.total.d), eur(E.total.c), eur(E.total.n), ''],
      ]);
      const alertes = json<string[]>(
        `JSON.stringify([...document.querySelectorAll('#immoBox > p.hint.bad')].map((p) => p.textContent))`,
      );
      expect(alertes).toEqual([
        ...(E.alerteTva ? [E.alerteTva] : []),
        ...(E.alerteFiches
          ? [
              E.alerteFiches.debut +
                E.alerteFiches.liens.map((l) => l.texte).join(' · ') +
                E.alerteFiches.fin,
            ]
          : []),
      ]);
      expect(
        json<string[]>(
          `JSON.stringify([...document.querySelectorAll('#immoBox [data-imb]')].map((a) => a.dataset.imb))`,
        ),
      ).toEqual(E.alerteFiches ? E.alerteFiches.liens.map((l) => l.bankId) : []);
      sansTva += E.sansTva.length;
      sansFiche += E.sansFiche.length;
    }
    expect(sansTva).toBeGreaterThan(0);
    expect(sansFiche).toBeGreaterThan(4);
  });

  it('aucune immobilisation', () => {
    const d = { ...dossier(1), immos: [], banque: [] };
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('renderImmos()');
    expect(v1.lire('document.querySelector("#immoBox .empty").textContent')).toBe(
      AUCUNE_IMMO.titre + AUCUNE_IMMO.texte,
    );
    expect(ecranImmos(d, 2026).lignes).toEqual([]);
  });

  it.each([1, 2, 3, 4, 5])(
    'écritures saisies et journal des opérations diverses, jeu n° %i',
    (graine) => {
      const d = dossier(graine);
      let ecritures = 0;
      let extournes = 0;
      for (const Y of ANNEES) {
        v1.definir({ ...d, Y, Q: 0 });
        v1.executer('renderImmos()');
        const E = ecranFinAnnee(d, Y);
        expect(v1.lire('document.querySelector("#odBox > p.hint").textContent')).toBe(E.aide);
        expect(casesV1(v1, '#odBox table.stack')).toEqual(
          E.saisies.map((s) => [s.libelle, s.type, eur(s.montant), 'Modifier']),
        );
        expect(v1.lire('document.querySelector("#odBox h4").textContent')).toBe(E.titreJournal);
        if (E.journal.length) {
          expect(casesV1(v1, '#odBox table:not(.stack)')).toEqual([
            ...E.journal.map((e) => [
              frDate(e.d),
              e.p,
              e.c,
              e.l,
              e.de ? eur(e.de) : '',
              e.cr ? eur(e.cr) : '',
            ]),
            ['Total', eur(E.debit), eur(E.credit)],
          ]);
        } else {
          expect(
            v1.lire('[...document.querySelectorAll("#odBox > p.hint")].pop().textContent'),
          ).toBe(aucuneEcritureFinAnnee(Y));
        }
        ecritures += E.journal.length;
        if (E.titreJournal.endsWith('(et extournes du 01/01)')) extournes++;
      }
      expect(ecritures).toBeGreaterThan(10);
      expect(extournes).toBeGreaterThan(0);
    },
  );

  it('une écriture d’un type inconnu et sans libellé s’affiche (elle faisait planter l’écran de la v1)', () => {
    const d = dossier(1);
    d.odinv = [{ id: 'o'.repeat(32), type: 'inconnu', annee: 2026, libelle: '', montant: 12.5 }];
    v1.definir({ ...d, Y: 2026, Q: 0 });
    expect(() => v1.executer('renderImmos()')).toThrow();
    expect(ecranFinAnnee(d, 2026).saisies.map((s) => [s.libelle, s.type, s.montant])).toEqual([
      ['inconnu', 'inconnu', 12.5],
    ]);
  });

  it.each([1, 2, 3])('plan d’amortissement d’un bien, jeu n° %i', (graine) => {
    const d = dossier(graine);
    for (const Y of [2025, 2026, 2030]) {
      v1.definir({ ...d, Y, Q: 0 });
      v1.executer('renderImmos()');
      for (const im of d.immos) {
        v1.fenetre.__id = im.id;
        const vu = json<{
          titre: string;
          resume: string;
          lignes: { cases: string[]; q: boolean }[];
        }>(
          `{ document.querySelector('#immoBox [data-imp="' + __id + '"]').click();
            const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.startsWith("Plan d'amortissement"));
            const boite = h.parentElement;
            const r = { titre: h.textContent, resume: boite.querySelector('p.hint').textContent,
              lignes: [...boite.querySelectorAll('tbody tr')].map((tr) => ({ cases: [...tr.cells].map((td) => td.textContent), q: tr.className === 'q' })) };
            close(); JSON.stringify(r); }`,
        );
        const P = planImmo(im, Y);
        expect(P.titre).toBe(vu.titre);
        expect(P.resume).toBe(vu.resume);
        expect(
          P.lignes.map((r) => ({
            cases: [String(r.y), eur(r.base), eur(r.dot), eur(r.cum), eur(r.vnc)],
            q: r.enCours,
          })),
        ).toEqual(vu.lignes);
      }
    }
  });

  type FormImmo = {
    titre: string;
    libelle: string;
    compte: string;
    comptes: [string, string][];
    valeur: string;
    dateAcq: string;
    dateService: string;
    duree: string;
    mode: string;
    horsBanque: boolean;
    tva: string;
    sortieDate: string;
    sortiePrix: string;
    aide: string;
    supprimable: boolean;
  };

  it.each([1, 2, 3, 4])('fiche d’une immobilisation, jeu n° %i', async (graine) => {
    const d = dossier(graine);
    const h = hasard(graine + 700);
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer(`globalThis.__lireImmo = () => { const $ = (q) => document.querySelector(q); return {
      titre: [...document.querySelectorAll('h2')].pop().textContent,
      libelle: $('#im_l').value, compte: $('#im_c').value, comptes: [...$('#im_c').options].map((o) => [o.value, o.textContent]),
      valeur: $('#im_v').value, dateAcq: $('#im_d').value, dateService: $('#im_s').value, duree: $('#im_n').value, mode: $('#im_m').value,
      horsBanque: $('#im_h').checked, tva: $('#im_t').value, sortieDate: $('#im_sd').value, sortiePrix: $('#im_sp').value,
      aide: $('#im_h2').textContent, supprimable: !!$('#im_del') }; }`);
    const classees = d.banque.filter(
      (b) => b.lien && b.lien.type === 'other' && /^2/.test(b.lien.id),
    );
    const origines = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const cas = h.choix(['fiche', 'fiche', 'neuve', 'banque']);
      const im = cas === 'fiche' ? h.choix(d.immos) : null;
      const bankId = cas === 'banque' ? h.choix(classees).id : null;
      const s = {
        compte: h.choix([null, ...IMMO_CPT.map((c) => c[0])]),
        libelle: h.choix([' Ordinateur inventé ', 'Chariot']),
        valeur: h.choix(['1 500', '2 499,995', '']),
        dateAcq: h.date(2024, 2027),
        dateService: h.choix(['', '2026-09-01']),
        duree: h.choix([null, '', '3', '5,5']),
        mode: h.choix(['lineaire', 'degressif']),
        horsBanque: h.chance(0.5),
        tva: h.choix(['', '300', '499,999']),
        sortieDate: h.choix(['', '', '2027-03-31']),
        sortiePrix: h.choix(['', '0', '250,50']),
      };
      v1.ecritures();
      messages();
      v1.fenetre.__s = JSON.stringify({ id: im?.id ?? null, bankId, s });
      const vu = json<{ depart: FormImmo; apresCompte: FormImmo; avantEnvoi: FormImmo }>(
        `{ const { id, bankId, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          immoForm(id || undefined, bankId || undefined);
          const depart = __lireImmo();
          if (s.compte) { $('#im_c').value = s.compte; $('#im_c').dispatchEvent(new Event('change', { bubbles: true })); }
          const apresCompte = __lireImmo();
          $('#im_l').value = s.libelle; $('#im_v').value = s.valeur; $('#im_d').value = s.dateAcq; $('#im_s').value = s.dateService;
          if (s.duree !== null) $('#im_n').value = s.duree;
          $('#im_m').value = s.mode; $('#im_h').checked = s.horsBanque; $('#im_t').value = s.tva; $('#im_sd').value = s.sortieDate; $('#im_sp').value = s.sortiePrix;
          const avantEnvoi = __lireImmo();
          $('#fIm').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify({ depart, apresCompte, avantEnvoi }); }`,
      );
      await laisserFinir();
      const F = ficheImmo(d, im?.id, bankId, AUJOURDHUI);
      expect({
        titre: F.titre,
        libelle: F.libelle,
        compte: F.compte,
        comptes: F.comptes.map(([c, l]) => [c, c + ' · ' + l]),
        valeur: F.valeur,
        dateAcq: F.dateAcq,
        dateService: F.dateService,
        duree: F.duree,
        mode: F.mode,
        horsBanque: F.horsBanque,
        tva: F.tva,
        sortieDate: F.sortieDate,
        sortiePrix: F.sortiePrix,
        aide: F.aide,
        supprimable: !F.nouveau,
      }).toEqual(vu.depart);
      if (s.compte) {
        // changer de compte : une fiche neuve reçoit la durée d'usage du compte
        const P = dureeProposee(s.compte);
        expect(vu.apresCompte.aide).toBe(P.aide);
        expect(vu.apresCompte.duree).toBe(F.nouveau ? P.duree : F.duree);
      }
      const saisie: SaisieImmo = {
        libelle: s.libelle,
        compte: vu.avantEnvoi.compte,
        valeur: s.valeur,
        dateAcq: s.dateAcq,
        dateService: s.dateService,
        duree: vu.avantEnvoi.duree,
        mode: s.mode,
        horsBanque: s.horsBanque,
        tva: s.tva,
        sortieDate: s.sortieDate,
        sortiePrix: s.sortiePrix,
      };
      const R = enregistrerImmo(im, saisie, F.bankId);
      expect(R.ok && enV1(R.modifications), JSON.stringify(s)).toEqual(v1.ecritures());
      expect([R.message]).toEqual(messages());
      origines.add(cas);
    }
    expect(origines.size).toBe(3);

    // suppression
    const im = d.immos[0];
    if (im) {
      v1.fenetre.__id = im.id;
      v1.executer('immoForm(__id); document.querySelector("#im_del").click()');
      await laisserFinir();
      expect(v1.ecritures()).toEqual([['delete', 'immos/' + im.id]]);
      expect(messages()).toEqual([messagesFinAnnee.immoSupprimee]);
    }
  });

  type FormOd = {
    titre: string;
    type: string;
    types: [string, string][];
    factures: [string, string][];
    ref: string;
    pct: string;
    libelle: string;
    montant: string;
    tva: string;
    compte: string;
    taux: string;
    aide: string;
    facture: boolean;
    pourcentage: boolean;
    avecTva: boolean;
    avecCompte: boolean;
    avecTaux: boolean;
    libelleMontant: string;
  };

  it.each([1, 2, 3, 4, 5])(
    'écriture de fin d’année : formulaire et enregistrement, jeu n° %i',
    async (graine) => {
      const d = dossier(graine);
      const h = hasard(graine + 800);
      const impayees = d.factures.filter((f) => !f.payee);
      // une créance déjà dépréciée une autre année : la passer en perte solde sa dépréciation
      const douteuse = impayees[0];
      if (douteuse)
        d.odinv.push({
          id: 'd'.repeat(32),
          type: 'depclient',
          annee: 2024,
          cle: 'depclient-' + douteuse.id,
          montant: 100,
          libelle: 'Client douteux',
          ref: douteuse.id,
        });
      v1.definir({ ...d, Y: 2026, Q: 0 });
      v1.executer(`globalThis.__lireOd = () => { const $ = (q) => document.querySelector(q); return {
      titre: [...document.querySelectorAll('h2')].pop().textContent,
      type: $('#od_t').value, types: [...$('#od_t').options].map((o) => [o.value, o.textContent]),
      factures: [...$('#od_f').options].slice(1).map((o) => [o.value, o.textContent]), ref: $('#od_f').value,
      pct: $('#od_p').value, libelle: $('#od_l').value, montant: $('#od_m').value, tva: $('#od_tv').value, compte: $('#od_c').value, taux: $('#od_tx').value,
      aide: $('#od_h').textContent, facture: !$('#od_inv').hidden, pourcentage: !$('#od_pctl').hidden, avecTva: !$('#od_tvl').hidden,
      avecCompte: !$('#od_cl').hidden, avecTaux: !$('#od_txl').hidden, libelleMontant: $('#od_ml').firstChild.textContent }; }`);
      const attendu = (
        F: ReturnType<typeof ficheEcriture>,
        type: string,
        valeurs: Partial<FormOd>,
      ): Partial<FormOd> => {
        const C = champsEcriture(type);
        return {
          aide: C.aide,
          facture: C.facture,
          pourcentage: C.pourcentage,
          avecTva: C.tva,
          avecCompte: C.compte,
          avecTaux: C.taux,
          libelleMontant: C.libelleMontant,
          ...valeurs,
        };
      };
      let refus = 0;
      let soldes = 0;
      const types = new Set<string>();
      for (let i = 0; i < 32; i++) {
        const auHasard = h.chance(0.45) ? h.choix(d.odinv) : null;
        // le premier essai est toujours un refus : une dépréciation de créance sans facture
        const o = i === 0 ? null : auHasard;
        const s = {
          type: h.choix([null, ...Object.keys(OD_T)]),
          facture: h.choix([null, '', ...impayees.slice(0, 4).map((f) => f.id)]),
          pct: h.choix([null, '', '50', '33,3']),
          libelle: h.choix([null, '', ' Litige inventé ', 'Assurance 2027']),
          montant: h.choix([null, '1 200', '349,995']),
          tva: h.choix([null, '', '240']),
          compte: h.choix([
            null,
            '',
            '6226 · Honoraires',
            '616',
            'Carburant (6061)',
            'texte libre',
          ]),
          taux: h.choix([null, '', '45']),
        };
        if (i === 0) {
          s.type = 'depclient';
          s.facture = '';
        }
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify({ id: o?.id ?? null, s });
        const vu = json<{
          depart: FormOd;
          apresType: FormOd;
          avantFacture: FormOd;
          apresFacture: FormOd;
          avantEnvoi: FormOd;
        }>(
          `{ const { id, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          const changer = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
          odForm(id || undefined);
          const depart = __lireOd();
          if (s.type) changer($('#od_t'), s.type);
          const apresType = __lireOd();
          if (s.libelle !== null) $('#od_l').value = s.libelle;
          if (s.pct !== null) { $('#od_p').value = s.pct; $('#od_p').dispatchEvent(new Event('input', { bubbles: true })); }
          const avantFacture = __lireOd();
          if (s.facture !== null) changer($('#od_f'), s.facture);
          const apresFacture = __lireOd();
          if (s.montant !== null) $('#od_m').value = s.montant;
          if (s.tva !== null) $('#od_tv').value = s.tva;
          if (s.compte !== null) $('#od_c').value = s.compte;
          if (s.taux !== null) $('#od_tx').value = s.taux;
          const avantEnvoi = __lireOd();
          $('#fOd').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify({ depart, apresType, avantFacture, apresFacture, avantEnvoi }); }`,
        );
        await laisserFinir();
        const F = ficheEcriture(d, o?.id, 2026);
        const C0 = champsEcriture(F.type);
        expect({
          titre: F.titre,
          type: F.type,
          types: F.types,
          factures: F.factures.map((f) => [f.id, f.texte]),
          ref: F.ref,
          pct: F.pct,
          libelle: F.libelle,
          montant: F.montant,
          tva: F.tva,
          compte: F.compte || C0.compteParDefaut,
          taux: F.taux,
          ...attendu(F, F.type, {}),
        }).toEqual(vu.depart);
        // changement de type : champs montrés, aide, compte proposé pour une provision
        const type = s.type ?? F.type;
        const C = champsEcriture(type);
        expect(attendu(F, type, { compte: vu.depart.compte || C.compteParDefaut })).toEqual(
          Object.fromEntries(
            Object.entries(vu.apresType).filter(([k]) =>
              [
                'aide',
                'facture',
                'pourcentage',
                'avecTva',
                'avecCompte',
                'avecTaux',
                'libelleMontant',
                'compte',
              ].includes(k),
            ),
          ),
        );
        // choix de la facture : montant, TVA et libellé repris
        if (s.facture !== null) {
          const f = d.factures.find((x) => x.id === s.facture);
          const repris = reprendreFacture(f, type, vu.avantFacture.pct, vu.avantFacture.libelle);
          expect({
            montant: repris.montant ?? vu.avantFacture.montant,
            tva: repris.tva ?? vu.avantFacture.tva,
            libelle: repris.libelle ?? vu.avantFacture.libelle,
          }).toEqual({
            montant: vu.apresFacture.montant,
            tva: vu.apresFacture.tva,
            libelle: vu.apresFacture.libelle,
          });
        }
        const saisie: SaisieEcriture = {
          type: vu.avantEnvoi.type,
          ref: vu.avantEnvoi.ref,
          pct: vu.avantEnvoi.pct,
          libelle: vu.avantEnvoi.libelle,
          montant: vu.avantEnvoi.montant,
          tva: vu.avantEnvoi.tva,
          compte: vu.avantEnvoi.compte,
          taux: vu.avantEnvoi.taux,
        };
        const R = enregistrerEcriture(d, o, F.annee, saisie);
        expect(R.ok ? enV1(R.modifications) : [], JSON.stringify(s)).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
        if (!R.ok) refus++;
        else if (R.modifications.length > 1) soldes++;
        types.add(saisie.type);
      }
      expect(types.size).toBeGreaterThan(6);
      expect(refus).toBeGreaterThan(0);
      expect(refus + soldes).toBeGreaterThan(0);

      // suppression
      const o = d.odinv[0];
      if (o) {
        v1.fenetre.__id = o.id;
        v1.executer('odForm(__id); document.querySelector("#od_del").click()');
        await laisserFinir();
        expect(v1.ecritures()).toEqual([['delete', 'odinv/' + o.id]]);
        expect(messages()).toEqual([messagesFinAnnee.ecritureSupprimee]);
      }
    },
  );

  it('passer en perte une créance déjà dépréciée solde sa dépréciation', async () => {
    const d = dossier(2);
    const f = d.factures.find((x) => !x.payee);
    expect(f).toBeDefined();
    if (!f) return;
    d.odinv = [
      {
        id: 'd'.repeat(32),
        type: 'depclient',
        annee: 2025,
        cle: 'depclient-' + f.id,
        montant: 100,
        libelle: 'Client douteux',
        ref: f.id,
      },
    ];
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.ecritures();
    messages();
    v1.fenetre.__id = f.id;
    v1.executer(`{ const $ = (q) => document.querySelector(q); odForm();
      $('#od_t').value = 'irrecouvrable'; $('#od_t').dispatchEvent(new Event('change', { bubbles: true }));
      $('#od_f').value = __id; $('#od_f').dispatchEvent(new Event('change', { bubbles: true }));
      globalThis.__vu = JSON.stringify(__lireOd());
      $('#fOd').dispatchEvent(new Event('submit', { cancelable: true })); }`);
    await laisserFinir();
    const vu = JSON.parse(v1.lire<string>('__vu')) as FormOd;
    const R = enregistrerEcriture(d, null, 2026, {
      type: 'irrecouvrable',
      ref: f.id,
      pct: vu.pct,
      libelle: vu.libelle,
      montant: vu.montant,
      tva: vu.tva,
      compte: vu.compte,
      taux: vu.taux,
    });
    expect(R.ok && R.modifications.length).toBe(2);
    expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
    expect(
      R.ok && (R.modifications[1] as { donnees: { douteuse: boolean } }).donnees.douteuse,
    ).toBe(true);
    expect([R.message]).toEqual(messages());
  });
});
