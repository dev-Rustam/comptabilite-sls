import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CHAMPS_SOCIETE,
  QONTO_INJOIGNABLE,
  ago,
  aucuneLigneBancaire,
  avantEnvoi,
  ecranBanque,
  ecranTva,
  enregistrerSociete,
  etatQonto,
  fichePlaquette,
  eur,
  ficheSociete,
  frDate,
  linkBank,
  messageSynchro,
  messagesBanque,
  preparerPlaquette,
  societeDepuisAnnuaire,
  textesPlaquette,
  validerPropositions,
  type Dossier,
  type Entreprise,
  type EtatQonto,
  type SaisieSociete,
} from '../../src';
import { chargerV1, type Ecriture, type V1 } from './charger';
import { copieJson, hasard, jeu, jeuComplet } from './jeux';
import { casesV1, enV1, laisserFinir, suivreMessages } from './modifs';

const PERIODES: [number, number][] = [
  [2026, 0],
  [2026, 2],
  [2025, 4],
  [2027, 1],
  [2031, 3],
];

describe('écran Banque et classement : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1();
    messages = suivreMessages(v1);
  });
  afterAll(() => v1?.fermer());

  interface LigneClassement {
    sel: [string, string, boolean][] | null;
    input: string | null;
    ok: boolean;
    tags: string[];
    voir: string | null;
    changer: boolean;
  }
  const lignesClassement = (): LigneClassement[] =>
    JSON.parse(
      v1.executer(`JSON.stringify([...document.querySelectorAll('#bankClass tbody tr')].map((tr) => {
        const s = tr.querySelector('select'), i = tr.querySelector('input'), v = tr.querySelector('a.tag.ok');
        return {
          sel: s ? [...s.options].map((o) => [o.value, o.textContent, o.selected]) : null,
          input: i ? i.value : null,
          ok: !!tr.querySelector('[data-okl]'),
          tags: [...tr.querySelectorAll('td:last-child span.tag')].map((e) => e.textContent),
          voir: v ? v.getAttribute('href') + ' ' + v.title : null,
          changer: !!tr.querySelector('[data-unl]'),
        };
      }))`) as string,
    ) as LigneClassement[];

  it.each([1, 2, 3, 4, 5])('lignes, propositions et phrases, jeu n° %i', (graine) => {
    const d = copieJson(jeu(graine));
    for (const [Y, Q] of PERIODES) {
      v1.definir({ ...d, Y, Q });
      v1.executer('renderBank()');
      const E = ecranBanque(d, Y, Q);
      if (!E.lignes.length) {
        expect(v1.lire(`document.querySelector('#bankList .empty strong').textContent`)).toBe(
          aucuneLigneBancaire(Q).titre,
        );
        expect(v1.lire(`document.querySelector('#bankClass .empty').textContent`)).toBe(
          aucuneLigneBancaire(Q).titre + aucuneLigneBancaire(Q).texte,
        );
        continue;
      }
      // onglet Banque
      expect(
        E.lignes.map((l) => [
          frDate(l.b.date),
          (l.b.libelle ?? '') + (l.voir ? ' Voir la facture' : ''),
          eur(l.m),
          l.classement ?? messagesBanque.aClasser,
        ]),
      ).toEqual(casesV1(v1, '#bankList'));
      expect(E.phraseBanque).toBe(v1.lire(`document.querySelector('#bankList .hint').textContent`));
      expect(E.aClasser > 0).toBe(
        v1.lire(`!!document.querySelector('#bankList [data-go="pieces"]')`),
      );
      // classement, dans Justificatifs
      expect(
        E.lignes.map((l) => ({
          sel: l.candidats.length
            ? [
                ['', messagesBanque.choisir, !l.propositionListe],
                ...l.candidats.map((c) => [
                  c.type + '|' + c.id,
                  c.lab,
                  l.propositionListe && l.suggestion?.v === c.type + '|' + c.id,
                ]),
              ]
            : null,
          input: l.classement == null ? l.propose : null,
          ok: !!l.suggestion,
          tags: l.classement != null ? [l.classement] : l.suggestion ? [l.suggestion.why] : [],
          voir: l.voir
            ? '/_blob/' + encodeURIComponent(l.voir.id) + ' ' + (l.voir.name || '')
            : null,
          changer: l.classement != null,
        })),
      ).toEqual(lignesClassement());
      expect(E.phraseClassement).toBe(
        v1.lire(`document.querySelector('#bankClass .hint').textContent`),
      );
      expect(E.boutonValider).toBe(
        v1.lire(`(document.querySelector('#okAll') || {}).textContent ?? ''`),
      );
      expect(E.sug).toEqual(v1.lire('renderBank.sug'));
      expect(Object.keys(E.sug)).toEqual(v1.lire('Object.keys(renderBank.sug)'));
      expect(messagesBanque.aide).toBe(
        v1.lire(`document.querySelector('#bankClass .note').textContent`),
      );
    }
  });

  it.each([1, 2, 3])('classer une ligne, jeu n° %i', async (graine) => {
    const d = copieJson(jeu(graine));
    v1.definir(d);
    const h = hasard(graine + 20);
    const facture = d.factures[0]?.id ?? '';
    const achat = d.achats[0]?.id ?? '';
    const valeurs = [
      '',
      '6226',
      'Carburant (6061)',
      '6061 · Carburants',
      'honoraires',
      'inconnu',
      'inv|' + facture,
      'buy|' + achat,
      'other|ventes',
      '99999',
      ' 606 ',
    ];
    let refus = 0;
    for (let i = 0; i < 40; i++) {
      const id = h.chance(0.9) ? h.choix(d.banque).id : 'ligne-absente';
      const val = h.choix(valeurs);
      v1.ecritures();
      messages();
      v1.fenetre.__a = JSON.stringify([id, val]);
      const fait = await (v1.executer('linkBank(...JSON.parse(__a))') as Promise<boolean>);
      const R = linkBank(d, id, val);
      expect(R.ok).toBe(fait);
      expect(R.ok ? enV1(R.modifications) : []).toEqual(v1.ecritures());
      expect(R.message ? [R.message] : []).toEqual(messages());
      if (!R.ok) refus++;
    }
    expect(refus).toBeGreaterThan(3);
  });

  it.each([1, 2, 3, 4])('valider toutes les propositions, jeu n° %i', async (graine) => {
    const d = copieJson(jeu(graine));
    const h = hasard(graine + 90);
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('renderBank()');
    const E = ecranBanque(d, 2026, 0);
    expect(E.propositions).toBeGreaterThan(5);
    // l'utilisateur retouche quelques lignes avant de tout valider
    const retouches: Record<string, { sel?: string; input?: string }> = {};
    for (const l of E.lignes.filter((x) => x.suggestion)) {
      if (h.chance(0.25)) {
        retouches[l.b.id] = h.choix<{ sel?: string; input?: string }>([
          { input: '' },
          { input: '6226' },
          { input: 'pas un compte' },
          ...(l.candidats.length
            ? [{ sel: '' }, { sel: l.candidats[0]?.type + '|' + l.candidats[0]?.id }]
            : []),
        ]);
      }
    }
    v1.ecritures();
    messages();
    v1.fenetre.__r = JSON.stringify(retouches);
    v1.executer(`for (const [id, r] of Object.entries(JSON.parse(__r))) {
      if (r.sel !== undefined) document.querySelector('[data-pickc="' + CSS.escape(id) + '"]').value = r.sel;
      if (r.input !== undefined) document.querySelector('input[data-pick="' + CSS.escape(id) + '"]').value = r.input;
    }
    document.querySelector('#okAll').click();`);
    for (let i = 0; i < 40; i++) await laisserFinir();
    const affiche = (id: string): string => {
      const l = E.lignes.find((x) => x.b.id === id);
      if (!l) return '';
      const r = retouches[id] ?? {};
      const sel = l.candidats.length
        ? (r.sel ?? (l.propositionListe ? (l.suggestion?.v ?? '') : ''))
        : '';
      return sel || (r.input ?? l.propose) || '';
    };
    const R = validerPropositions(d, E.sug, affiche);
    // la v1 envoie les lignes par paquets de dix : les enregistrements sont comparés liste par liste
    const ecrit = v1.ecritures();
    const de = (liste: Ecriture[], debut: string): Ecriture[] =>
      liste.filter((e) => e[1].startsWith(debut));
    // la v2 garde la catégorie choisie ; la v1 prenait la première du même compte (voir `pickVal`)
    const commeV1 = enV1(R.modifications).map(
      (e) =>
        JSON.parse(
          JSON.stringify(e)
            .replace(/"deplac"/g, '"peage"')
            .replace(/"energie"/g, '"carbu"'),
        ) as Ecriture,
    );
    expect(de(commeV1, 'banque/')).toEqual(de(ecrit, 'banque/'));
    expect(de(enV1(R.modifications), 'factures/')).toEqual(de(ecrit, 'factures/'));
    expect(R.modifications.length).toBe(ecrit.length);
    expect([R.message]).toEqual(messages().filter((m) => !m.startsWith('Choisis')));
    expect(R.n).toBeLessThan(E.propositions + 1);
    expect(R.n).toBeGreaterThan(3);
  });
});

describe('TVA, export et fiche Société : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1();
    messages = suivreMessages(v1);
  });
  afterAll(() => v1?.fermer());

  it.each([1, 2, 3, 4])('écran TVA et contrôles avant export, jeu n° %i', (graine) => {
    const d = jeuComplet(graine);
    for (const [Y, Q] of [...PERIODES, [2026, 1], [2026, 3]] as [number, number][]) {
      v1.definir({ ...d, Y, Q });
      v1.executer('renderTva(); renderExport()');
      const T = ecranTva(d, Y, Q);
      expect(
        T.lignes.map(({ libelle, t }) => [
          libelle,
          ...[t.ventesHT, t.coll, t.base, t.auto, t.ded, t.auto, t.net].map(eur),
        ]),
      ).toEqual(casesV1(v1, '#tvaTable'));
      expect(T.lignes.map((l) => (l.trimestre ? 'q' : ''))).toEqual(
        v1.lire(`[...document.querySelectorAll('#tvaTable tbody tr')].map((tr) => tr.className)`),
      );
      expect(T.attente).toBe(v1.lire(`document.querySelector('#tvaWait').textContent`));
      expect(T.titreCa3).toBe(v1.lire(`document.querySelector('#ca3T').textContent`));
      expect(T.ca3.map(([c, l, v]) => [c, l, eur(v)])).toEqual(casesV1(v1, '#ca3'));
      expect(String(Y)).toBe(v1.lire(`document.querySelector('#tvaY').textContent`));

      const A = avantEnvoi(d, Y, Q);
      expect(A.periode).toBe(v1.lire(`document.querySelector('#expPer').textContent`));
      expect(A.points.map((p) => p.texte + (p.alerte ?? '') + (p.suite ?? ''))).toEqual(
        v1.lire(`[...document.querySelectorAll('#expCheck li')].map((li) => li.textContent)`),
      );
      expect(A.points.map((p) => p.alerte ?? null)).toEqual(
        v1.lire(
          `[...document.querySelectorAll('#expCheck li')].map((li) => (li.querySelector('.bad') || {}).textContent ?? null)`,
        ),
      );
    }
  });

  const lireFiche = (): SaisieSociete =>
    JSON.parse(
      v1.executer(
        `JSON.stringify(Object.fromEntries(Object.entries(fields).map(([k, id]) => [k, document.querySelector('#' + id).value])))`,
      ) as string,
    ) as SaisieSociete;

  it('fiche Société : valeurs affichées et enregistrement', async () => {
    expect([...CHAMPS_SOCIETE]).toEqual(v1.lire('Object.keys(fields)'));
    const fiches: Dossier['cfg'][] = [
      {},
      jeuComplet(1).cfg,
      jeuComplet(2).cfg,
      jeu(3).cfg,
      {
        nom: 'Société Fictive',
        next: 12,
        delai: 0,
        isReduit: 'non',
        isPlafond: 38120,
        soldeBanque: 1234.5,
        idcc: ['1596'],
        creation: '2019-04-01',
      },
    ];
    for (const cfg of fiches) {
      v1.definir({ cfg });
      v1.executer('fillCo()');
      const fiche = ficheSociete(cfg);
      expect(fiche).toEqual(lireFiche());
      const saisies: SaisieSociete[] = [
        fiche,
        {
          ...fiche,
          nom: '  Nouvelle Raison Sociale ',
          next: '0',
          nextDevis: '',
          delai: '',
          isPlafond: '',
          pref: ' FA ',
          soldeBanque: ' 8 412,37 ',
        },
        {
          ...fiche,
          next: '41',
          nextDevis: '7',
          delai: '45',
          isPlafond: '50 000',
          isReduit: 'non',
          convention: ' Bâtiment ',
        },
      ];
      for (const saisie of saisies) {
        v1.ecritures();
        messages();
        v1.fenetre.__f = JSON.stringify(saisie);
        v1.executer(`for (const [k, v] of Object.entries(JSON.parse(__f))) document.querySelector('#' + fields[k]).value = v;
          document.querySelector('#coForm').dispatchEvent(new Event('submit', { cancelable: true }));`);
        await laisserFinir();
        const R = enregistrerSociete(cfg, saisie);
        expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
      }
    }
  });

  it('fiche Société remplie d’après l’annuaire', async () => {
    const entreprises: Entreprise[] = [
      {
        nom: 'SOCIETE FICTIVE',
        siren: '000000026',
        siret: '00000002600013',
        adresse: '12 RUE INVENTEE',
        ville: '59000 LILLE',
        tva: 'FR00000000026',
        forme: 'SAS',
        rcs: 'LILLE',
        naf: '43.22B',
        idcc: ['1596', '1597'],
        creation: '2019-04-01',
        ferme: false,
        dirigeant: 'Camille Fictif',
      },
      {
        nom: 'NEGOCE INVENTE',
        siren: '000000034',
        siret: '',
        adresse: '',
        ville: '',
        tva: 'FR00000000034',
        forme: '',
        rcs: '',
        naf: '46.69B',
        idcc: [],
        creation: '',
        ferme: true,
      },
      {
        nom: 'SANS CONVENTION',
        siren: '000000042',
        siret: '00000004200011',
        adresse: '1 PLACE',
        ville: '75001 PARIS',
        tva: 'FR00000000042',
        forme: 'SARL',
        rcs: 'PARIS',
        naf: '62.01Z',
        idcc: ['9999'],
        creation: '2020-01-01',
        ferme: false,
      },
      {
        nom: 'GROS BATIMENT',
        siren: '000000059',
        siret: '00000005900010',
        adresse: '2 RUE',
        ville: '69001 LYON',
        tva: 'FR00000000059',
        forme: 'SAS',
        rcs: 'LYON',
        naf: '41.20A',
        idcc: [],
        creation: '2010-01-01',
        ferme: false,
      },
    ];
    const dossiers: Dossier[] = [
      { ...copieJson(jeu(1)), cfg: {} },
      { ...copieJson(jeuComplet(2)) },
      {
        ...copieJson(jeu(3)),
        cfg: {
          nom: 'Déjà remplie',
          forme: 'EURL',
          rcs: 'ARRAS',
          convention: 'Ma convention',
          creation: '2001-01-01',
          dirigeant: 'Sacha Inventé',
          naf: '00.00Z',
        },
      },
    ];
    // une société de plus de dix salariés : le bâtiment change de convention
    const grande = copieJson(jeu(4));
    grande.salaries = Array.from({ length: 12 }, (_, i) => ({ id: 's' + i, nom: 'Salarié ' + i }));
    grande.cfg = { nom: 'Grande' };
    dossiers.push(grande);
    for (const d of dossiers) {
      for (const e of entreprises) {
        v1.definir(d);
        v1.fenetre.__e = JSON.stringify(e);
        v1.executer(`fillCo(); fetch = async () => ({ ok: true, status: 200, json: async () => JSON.parse(__e) });
          document.querySelector('#c_find').value = '${e.siret || e.siren}';`);
        const avant = lireFiche();
        await (v1.executer(`document.querySelector('#c_fill').onclick()`) as Promise<void>);
        const R = societeDepuisAnnuaire(d.cfg, avant, e, d.salaries.length);
        expect(R.saisie).toEqual(lireFiche());
        expect(copieJson(R.cfg)).toEqual(v1.lire('S.cfg'));
      }
    }
    expect(
      societeDepuisAnnuaire({}, ficheSociete({}), entreprises[0] as Entreprise, 0).saisie
        .convention,
    ).toBe(
      "Bâtiment, ouvriers (entreprises jusqu'à 10 salariés) / Bâtiment, ouvriers (entreprises de plus de 10 salariés) (IDCC 1596, 1597)",
    );
  });
});

describe('connexion Qonto : phrases identiques à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1();
    messages = suivreMessages(v1);
    v1.executer('window.__VPS = true');
  });
  afterAll(() => v1?.fermer());

  it('« il y a… » selon l’ancienneté', () => {
    const maintenant = v1.lire<number>('Date.now()');
    for (const minutes of [0, 0.4, 0.6, 1, 59, 59.6, 60, 89, 91, 600, 1439, 1440, 3000, 50000]) {
      const iso = new Date(maintenant - minutes * 60000).toISOString();
      expect(ago(iso, maintenant), String(minutes)).toBe(v1.appeler('ago', iso));
    }
  });

  it('état de la connexion et message après une synchronisation', async () => {
    const maintenant = v1.lire<number>('Date.now()');
    const il_y_a = (minutes: number): string =>
      new Date(maintenant - minutes * 60000).toISOString();
    const etats: EtatQonto[] = [
      { configure: false },
      { configure: true },
      { configure: true, enCours: true },
      { configure: true, error: 'Clé API refusée' },
      { configure: true, lastSync: il_y_a(12) },
      {
        configure: true,
        lastSync: il_y_a(200),
        comptes: [
          { nom: 'Compte principal', solde: 12345.67 },
          { nom: 'Compte épargne', solde: null },
        ],
      },
      {
        configure: true,
        lastSync: il_y_a(4000),
        comptes: [],
        dernier: { nouvelles: 3, justificatifs: 2, factures: 1 },
        enCours: true,
      },
    ];
    for (const j of etats) {
      v1.fenetre.__j = JSON.stringify(j);
      v1.executer(
        `{ const j = JSON.parse(__j); fetch = async () => ({ ok: true, json: async () => j }); document.querySelector('#qSync').hidden = false; qontoStatus(); }`,
      );
      await laisserFinir();
      await laisserFinir();
      const vu = JSON.parse(
        v1.executer(
          `JSON.stringify({ texte: document.querySelector('#qStatus').textContent, cache: document.querySelector('#qSync').hidden, occupe: document.querySelector('#qSync').disabled, bouton: document.querySelector('#qSync').textContent })`,
        ) as string,
      ) as { texte: string; cache: boolean; occupe: boolean; bouton: string };
      const E = etatQonto(j, maintenant);
      expect(E.texte, JSON.stringify(j)).toBe(vu.texte);
      expect(E.bouton === null).toBe(vu.cache);
      if (E.bouton !== null) expect([E.bouton, E.occupe]).toEqual([vu.bouton, vu.occupe]);
    }
    const reponses = [
      { ok: true, nouvelles: 4, justificatifs: 1, factures: 0 },
      { ok: true, nouvelles: 0, justificatifs: 0, factures: 2, erreurs: ['a', 'b'] },
      { ok: true, nouvelles: 1, justificatifs: 1, factures: 1, erreurs: [] },
      { ok: false, error: 'Qonto ne répond pas' },
    ];
    for (const j of reponses) {
      messages();
      v1.fenetre.__j = JSON.stringify(j);
      v1.executer(
        `{ const j = JSON.parse(__j); fetch = async () => ({ ok: true, json: async () => j }); document.querySelector('#qSync').onclick(); }`,
      );
      await laisserFinir();
      await laisserFinir();
      expect([messageSynchro(j)]).toEqual(messages());
    }
    messages();
    v1.executer(
      `fetch = async () => { throw new Error('réseau'); }; document.querySelector('#qSync').onclick();`,
    );
    await laisserFinir();
    await laisserFinir();
    expect([QONTO_INJOIGNABLE]).toEqual(messages());
    v1.executer('fetch = () => new Promise(() => {})');
  });
});

describe('plaquette pour la banque : la petite fiche de présentation, comme en v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
    v1.executer('plaquettePdf = () => { globalThis.__plq = JSON.stringify(S.cfg); };');
  });
  afterAll(() => v1?.fermer());

  it.each([1, 2, 3])('valeurs proposées et enregistrement, jeu n° %i', async (graine) => {
    const d = copieJson(jeu(graine));
    const cas: [Partial<Dossier['cfg']>, Record<string, string>, boolean][] = [
      [
        {},
        {
          presentation: ' Négoce de matériel inventé ',
          dirigeant: ' Camille Exemple, Présidente ',
          creation: '2019-04-01',
          demande: '',
        },
        false,
      ],
      [
        {
          presentation: 'Déjà là',
          dirigeant: 'A. Exemple',
          creation: '2020-01-15',
          demande: 'Prêt de 20 000 €',
        },
        { presentation: '', dirigeant: 'A. Exemple', creation: '', demande: ' Ligne de crédit ' },
        false,
      ],
      [
        { presentation: 'Déjà là' },
        { presentation: 'Autre texte', dirigeant: '', creation: '', demande: '' },
        true,
      ],
    ];
    for (const [deja, saisie, lectureSeule] of cas) {
      const dd: Dossier = { ...d, cfg: { ...d.cfg, ...deja } };
      v1.definir({ ...dd, Y: 2026, Q: 0 });
      v1.ecritures();
      v1.fenetre.__s = JSON.stringify({ saisie, lectureSeule });
      const vu = JSON.parse(
        v1.executer(`{ const { saisie, lectureSeule } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          ME = { role: 'client', lecture: lectureSeule };
          plaquetteForm();
          const depart = { presentation: $('#q_pres').value, dirigeant: $('#q_dir').value, creation: $('#q_crea').value, demande: $('#q_obj').value };
          const textes = { titre: $('#fPlq').parentElement.querySelector('h2').textContent, aide: $('#fPlq').parentElement.querySelector('p.hint').textContent,
            libelles: ['#q_pres', '#q_dir', '#q_crea', '#q_obj'].map((q) => [$(q).closest('label').firstChild.textContent, $(q).getAttribute('placeholder') || '']),
            bouton: $('#fPlq button[type=submit]').textContent };
          $('#q_pres').value = saisie.presentation; $('#q_dir').value = saisie.dirigeant; $('#q_crea').value = saisie.creation; $('#q_obj').value = saisie.demande;
          globalThis.__plq = null;
          $('#fPlq').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify({ depart, textes }); }`) as string,
      ) as {
        depart: Record<string, string>;
        textes: { titre: string; aide: string; libelles: [string, string][]; bouton: string };
      };
      await laisserFinir();
      await laisserFinir();
      expect(fichePlaquette(dd.cfg)).toEqual(vu.depart);
      expect({
        titre: textesPlaquette.titre,
        aide: textesPlaquette.aide(2026),
        libelles: Object.values(textesPlaquette.champs).map((c) => [c.libelle, c.exemple]),
        bouton: textesPlaquette.bouton,
      }).toEqual(vu.textes);
      const R = preparerPlaquette(
        dd.cfg,
        saisie as unknown as Parameters<typeof preparerPlaquette>[1],
        lectureSeule,
      );
      expect(enV1(R.modifications)).toEqual(v1.ecritures());
      expect(R.modifications.length).toBe(lectureSeule ? 0 : 1);
      // la plaquette est dessinée avec la fiche complétée
      expect(JSON.parse(JSON.stringify(R.cfg))).toEqual(JSON.parse(v1.lire<string>('__plq')));
    }
    v1.executer("ME = { role: 'admin', lecture: false };");
  });
});
