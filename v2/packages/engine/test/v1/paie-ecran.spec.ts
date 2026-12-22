import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AIDE_BULLETIN_SIMPLE,
  AIDE_TAUX,
  AUCUNE_ECRITURE,
  AUCUN_SALARIE,
  CHAMPS_SALARIE,
  COLONNES_APERCU,
  TAUX_DEF,
  apercuBulletin,
  aucunBulletin,
  bulletinExiste,
  calcBulletin,
  coutEmployeur,
  ecranBalance,
  ecranPaie,
  ecranResultat,
  endOfMonth,
  enregistrerBulletin,
  enregistrerBulletinSimple,
  enregistrerSalarie,
  enregistrerTaux,
  eur,
  ficheSalarie,
  ficheTaux,
  listeSalaries,
  messagesPaie,
  nomsSalaries,
  nouveauBulletinSimple,
  nouvellesVariables,
  remettreTauxParDefaut,
  tauxInfo,
  variablesSaisies,
  type Dossier,
  type Salarie,
  type SaisieBulletinSimple,
  type SaisieVariables,
} from '../../src';
import { chargerV1, type V1 } from './charger';
import { copieJson, hasard, jeuComplet } from './jeux';
import { casesV1, enV1, laisserFinir, suivreMessages } from './modifs';

const AUJOURDHUI = '2026-06-15';
const ANNEES = [2025, 2026, 2027, 2031];

describe('paie : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1(AUJOURDHUI);
    messages = suivreMessages(v1);
    // ce que montre un formulaire de la v1 : titre, champs (libellé, type, choix, valeur), boutons
    v1.executer(`globalThis.__formulaire = (prefixe) => JSON.stringify({
      titre: document.querySelector('#modal h2, #panel h2, h2') && [...document.querySelectorAll('h2')].pop().textContent,
      champs: [...document.querySelectorAll('[id^="' + prefixe + '"]')].map((el) => ({
        cle: el.id.slice(prefixe.length),
        libelle: el.closest('label') ? el.closest('label').firstChild.textContent : '',
        type: el.tagName === 'SELECT' ? 'choix' : el.type === 'date' ? 'date' : el.getAttribute('inputmode') === 'decimal' ? 'nombre' : 'texte',
        options: el.tagName === 'SELECT' ? [...el.options].map((o) => [o.value, o.textContent]) : null,
        valeur: el.value,
        requis: el.required,
      })),
    })`);
  });
  afterAll(() => v1?.fermer());

  it.each([1, 2, 3, 4])('bulletins de l’année, jeu n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    let lignesVues = 0;
    let virements = 0;
    let ecarts = 0;
    for (const Y of ANNEES) {
      v1.definir({ ...d, Y, Q: 0 });
      v1.executer('renderPaie()');
      const E = ecranPaie(d, Y);
      if (!E.lignes.length) {
        const vide = aucunBulletin(Y);
        expect(v1.lire('document.querySelector("#payList .empty").textContent')).toBe(
          vide.titre + vide.texte,
        );
        continue;
      }
      const attendu = E.lignes.map((l) => [
        l.mois,
        String(l.x.salarie ?? ''),
        eur(l.t.brut),
        eur(l.t.net),
        eur(l.t.pas),
        eur(l.t.cotSal),
        eur(l.t.cotPat),
        eur(l.t.cout),
        l.etat.texte + (l.ecart ? ' ' + l.ecart.texte : ''),
        (l.x.genere ? 'PDF' : '') + 'Modifier',
      ]);
      attendu.push([
        'Total ' + Y,
        '',
        eur(E.total.brut),
        eur(E.total.net),
        eur(E.total.pas),
        eur(E.total.cotSal),
        eur(E.total.cotPat),
        eur(E.total.cout),
        '',
        '',
      ]);
      expect(casesV1(v1, '#payList')).toEqual(attendu);
      // couleur des étiquettes et bulletin désigné par chaque bouton
      const vu = JSON.parse(
        v1.executer(`JSON.stringify([...document.querySelectorAll('#payList tbody tr')].slice(0, -1).map((tr) => ({
          tags: [...tr.querySelectorAll('span.tag')].map((e) => e.className),
          id: tr.querySelector('[data-epay]').dataset.epay,
        })))`) as string,
      ) as { tags: string[]; id: string }[];
      expect(vu).toEqual(
        E.lignes.map((l) => ({
          tags: [l.etat.niveau === 'ok' ? 'tag ok' : 'tag', ...(l.ecart ? ['tag no'] : [])],
          id: l.x.id,
        })),
      );
      lignesVues += E.lignes.length;
      virements += E.lignes.filter((l) => l.virement).length;
      ecarts += E.lignes.filter((l) => l.ecart).length;
    }
    expect(lignesVues).toBeGreaterThan(10);
    expect(ecarts).toBeGreaterThan(0);
    expect(virements).toBeGreaterThanOrEqual(0);
  });

  it('un virement de salaire est retrouvé dans les 20 jours après la fin du mois', () => {
    const d = copieJson(jeuComplet(2));
    d.paie = [
      {
        id: 'a'.repeat(32),
        mois: '2026-03',
        salarie: 'Alex Essai',
        brut: 2000,
        net: 1560.12,
        pas: 0,
        cotSal: '',
        cotPat: 800,
      },
      {
        id: 'b'.repeat(32),
        mois: '2026-04',
        salarie: 'Alex Essai',
        brut: 2000,
        net: 1560.12,
        pas: 0,
        cotSal: 439.88,
        cotPat: 800,
      },
      {
        id: 'c'.repeat(32),
        mois: '2026-01',
        salarie: 'Lou Factice',
        brut: 1800,
        net: 1400,
        pas: 10,
        cotSal: 380,
        cotPat: 700,
      },
    ];
    d.banque = [
      { id: 'b1', date: '2026-02-27', libelle: 'VIR SALAIRE', montant: -1560.12, lien: null },
      { id: 'b2', date: '2026-04-20', libelle: 'VIR SALAIRE', montant: -1560.13, lien: null },
      { id: 'b3', date: '2026-05-21', libelle: 'VIR SALAIRE', montant: -1560.12, lien: null },
      { id: 'b4', date: '2026-02-21', libelle: 'VIR SALAIRE', montant: -1400, lien: null },
    ];
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('renderPaie()');
    const E = ecranPaie(d, 2026);
    expect(E.lignes.map((l) => [l.x.mois, l.virement?.id, l.etat.texte, l.ecart?.texte])).toEqual([
      ['2026-04', 'b2', 'Trouvé le 20/04/2026', undefined],
      ['2026-03', 'b2', 'Trouvé le 20/04/2026', undefined],
      ['2026-01', undefined, 'Pas trouvé', 'écart ' + eur(10)],
    ]);
    expect(casesV1(v1, '#payList').map((r) => r[8])).toEqual([
      'Trouvé le 20/04/2026',
      'Trouvé le 20/04/2026',
      'Pas trouvé écart ' + eur(10),
      '',
    ]);
  });

  it.each([1, 2, 3])('bulletin recopié à la main, jeu n° %i', async (graine) => {
    const d = copieJson(jeuComplet(graine));
    const h = hasard(graine + 500);
    v1.definir({ ...d, Y: 2026, Q: 0 });
    // ouverture : mois en cours, dernier salarié payé, noms proposés
    v1.executer('payForm()');
    const ouvert = JSON.parse(
      v1.executer(`JSON.stringify({ mois: document.querySelector('#y_m').value, salarie: document.querySelector('#y_s').value,
        noms: [...document.querySelectorAll('#dlSal option')].map((o) => o.value),
        aide: document.querySelector('#fPay').previousElementSibling.textContent })`) as string,
    ) as { mois: string; salarie: string; noms: string[]; aide: string };
    expect(nouveauBulletinSimple(d, AUJOURDHUI)).toEqual({
      mois: ouvert.mois,
      salarie: ouvert.salarie,
    });
    expect(nomsSalaries(d)).toEqual(ouvert.noms);
    expect(AIDE_BULLETIN_SIMPLE).toBe(ouvert.aide);
    v1.executer('close()');

    for (let i = 0; i < 30; i++) {
      const x = h.chance(0.5) ? h.choix(d.paie) : null;
      const s: SaisieBulletinSimple = {
        mois: h.date(2025, 2027).slice(0, 7),
        salarie: h.choix([' Alex Essai ', 'Lou Factice', 'Personne Inventée']),
        brut: h.choix(['2 000', '1 867,065', '', '3500.5']),
        net: h.choix(['1 560,12', '', '2700']),
        pas: h.choix(['', '0', '35,5']),
        cotSal: h.choix(['', ' ', '439,88', '0']),
        cotPat: h.choix(['', '800', '812,345']),
      };
      v1.ecritures();
      messages();
      v1.fenetre.__s = JSON.stringify({ id: x?.id ?? null, s });
      const cout =
        v1.executer(`{ const { id, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
        const taper = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
        payForm(id ? S.pay.find((p) => p.id === id) : undefined);
        $('#y_m').value = s.mois; $('#y_s').value = s.salarie; taper($('#y_b'), s.brut); $('#y_n').value = s.net;
        $('#y_p').value = s.pas; $('#y_cs').value = s.cotSal; taper($('#y_cp'), s.cotPat);
        const cout = $('#y_ct').value;
        $('#fPay').dispatchEvent(new Event('submit', { cancelable: true })); cout; }`);
      await laisserFinir();
      expect(coutEmployeur(s.brut, s.cotPat)).toBe(cout);
      const R = enregistrerBulletinSimple(x, s);
      expect(R.ok && enV1(R.modifications), JSON.stringify(s)).toEqual(v1.ecritures());
      expect([R.message]).toEqual(messages());
    }
  });

  it.each([1, 2, 3, 4])('liste des salariés et rappel des taux, jeu n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('renderSalaries()');
    expect(casesV1(v1, '#salList')).toEqual(
      listeSalaries(d).map((l) => [
        String(l.s.nom ?? ''),
        l.s.emploi || '',
        eur(l.salaireBase),
        l.heures,
        l.impot,
        'Faire le bulletinModifier',
      ]),
    );
    expect(v1.lire('document.querySelector("#tauxInfo").textContent')).toBe(tauxInfo(d.taux));
  });

  it('aucun salarié', () => {
    const d = copieJson(jeuComplet(1));
    v1.definir({ ...d, salaries: [], Y: 2026, Q: 0 });
    v1.executer('renderSalaries()');
    expect(v1.lire('document.querySelector("#salList .empty").textContent')).toBe(
      AUCUN_SALARIE.titre + AUCUN_SALARIE.texte,
    );
    expect(listeSalaries({ ...d, salaries: [] })).toEqual([]);
  });

  type ChampVu = {
    cle: string;
    libelle: string;
    type: string;
    options: [string, string][] | null;
    valeur: string;
    requis: boolean;
  };

  it.each([1, 2, 3])('fiche d’un salarié telle que le formulaire l’ouvre, jeu n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    v1.definir({ ...d, Y: 2026, Q: 0 });
    let ecarts = 0;
    for (const x of [null, ...d.salaries]) {
      v1.fenetre.__id = x?.id ?? '';
      v1.executer('salForm(__id ? S.sal.find((s) => s.id === __id) : undefined)');
      const vu = JSON.parse(v1.executer('__formulaire("s_")') as string) as {
        titre: string;
        champs: ChampVu[];
      };
      const bouton = v1.lire<string>(
        'document.querySelector("#fSal button[type=submit]").textContent',
      );
      v1.executer('close()');
      const F = ficheSalarie(x, d.taux);
      expect(F.titre).toBe(vu.titre);
      expect(F.bouton).toBe(bouton);
      expect(F.champs.map((c) => [c.cle, c.libelle, c.type, !!c.requis])).toEqual(
        vu.champs.map((c) => [c.cle, c.libelle, c.type, c.requis]),
      );
      F.champs.forEach((c, i) => {
        const v = vu.champs[i] as ChampVu;
        // eslint-disable-next-line @typescript-eslint/no-base-to-string -- valeur simple
        const origine = String(x?.[c.cle] ?? '');
        if (c.options && origine !== '' && !(v.options || []).some(([o]) => o === origine)) {
          // écart voulu : la v1 affiche (et enregistrerait) le premier choix, la v2 garde la valeur
          expect(v.valeur).toBe((v.options as [string, string][])[0]?.[0]);
          expect(c.valeur).toBe(origine);
          expect(c.options).toEqual([[origine, origine], ...(v.options as [string, string][])]);
          ecarts++;
        } else {
          expect(c.valeur, c.cle).toBe(v.valeur);
          expect(c.options ?? null).toEqual(v.options);
        }
      });
    }
    expect(ecarts).toBeGreaterThanOrEqual(0);
  });

  it('un choix absent de la liste est gardé (écart voulu avec la v1)', () => {
    const d = copieJson(jeuComplet(1));
    const x = {
      ...(d.salaries[0] as Salarie),
      contrat: 'Mandataire social',
      suivi: 'vipa',
      sexe: '',
    };
    v1.definir({ ...d, salaries: [x], Y: 2026, Q: 0 });
    v1.fenetre.__id = x.id;
    v1.executer('salForm(S.sal.find((s) => s.id === __id))');
    const vu = JSON.parse(v1.executer('__formulaire("s_")') as string) as { champs: ChampVu[] };
    v1.executer('close()');
    const champ = (cle: string): ChampVu => vu.champs.find((c) => c.cle === cle) as ChampVu;
    // la v1 affiche « CDI » à la place du contrat venu de la DSN, et l'enregistrerait
    expect(champ('contrat').valeur).toBe('CDI');
    const F = ficheSalarie(x, d.taux);
    const mien = (cle: string) => F.champs.find((c) => c.cle === cle);
    expect(mien('contrat')?.valeur).toBe('Mandataire social');
    expect(mien('contrat')?.options?.[0]).toEqual(['Mandataire social', 'Mandataire social']);
    expect(mien('contrat')?.options?.slice(1)).toEqual(champ('contrat').options);
    // un choix connu ou vide s'ouvre comme en v1
    expect(mien('suivi')?.valeur).toBe(champ('suivi').valeur);
    expect(mien('sexe')?.valeur).toBe(champ('sexe').valeur);
    expect(mien('statut')?.options).toEqual(champ('statut').options);
  });

  it('les champs de la fiche d’un salarié sont ceux de la v1', () => {
    v1.definir({ ...copieJson(jeuComplet(1)), Y: 2026, Q: 0 });
    v1.executer('salForm()');
    const vu = JSON.parse(v1.executer('__formulaire("s_")') as string) as { champs: ChampVu[] };
    v1.executer('close()');
    expect(
      CHAMPS_SALARIE.map((c) => ({
        cle: c.cle,
        libelle: c.libelle,
        type: c.type,
        options: c.options ?? null,
        requis: !!c.requis,
      })),
    ).toEqual(
      vu.champs.map((c) => ({
        cle: c.cle,
        libelle: c.libelle,
        type: c.type,
        options: c.options,
        requis: c.requis,
      })),
    );
  });

  it.each([1, 2, 3, 4])('enregistrement de la fiche d’un salarié, jeu n° %i', async (graine) => {
    const d = copieJson(jeuComplet(graine));
    const h = hasard(graine + 900);
    if (graine % 2) {
      d.cfg.prevNc = [0.45, 0.9];
      d.cfg.prevCa = [0.75, 1.5];
    } else if (graine === 2) {
      d.cfg.prevNc = [0.3, 0.6];
      d.cfg.prevCa = null;
    }
    v1.definir({ ...d, Y: 2026, Q: 0 });
    let alertes = 0;
    let prevoyances = 0;
    for (let i = 0; i < 40; i++) {
      const x = h.chance(0.5) ? h.choix(d.salaries) : null;
      const tape: Record<string, string> = {
        nom: h.choix([' Sam Fictif ', 'Dominique Essai']),
        emploi: h.choix(['', ' Magasinier ']),
        entree: h.choix(['', '2024-03-01']),
        contrat: h.choix(['CDI', 'CDD', 'Stage']),
        statut: h.choix(['noncadre', 'cadre']),
        sexe: h.choix(['', 'Femme', 'Homme']),
        suivi: h.choix(['vip', 'vipa', 'sir']),
        salaireBase: h.choix(['1 867,06', '1000', '', '4 200', '1823,03', '1820']),
        heures: h.choix(['', '151,67', '104', '0']),
        pas: h.choix(['', '3,5', '0']),
        prevSalPct: h.choix(['', '0', '0,5']),
        prevPatPct: h.choix(['', '0', '1,2']),
        mutuelleSal: h.choix(['', '22,50']),
      };
      v1.ecritures();
      messages();
      v1.fenetre.__s = JSON.stringify({ id: x?.id ?? null, tape });
      const saisie = JSON.parse(
        v1.executer(`{ const { id, tape } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          salForm(id ? S.sal.find((s) => s.id === id) : undefined);
          for (const k in tape) $('#s_' + k).value = tape[k];
          const saisie = {}; document.querySelectorAll('[id^="s_"]').forEach((el) => { saisie[el.id.slice(2)] = el.value; });
          $('#fSal').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify(saisie); }`) as string,
      ) as Record<string, string>;
      await laisserFinir();
      const R = enregistrerSalarie(d, x, saisie);
      expect(R.ok && enV1(R.modifications), JSON.stringify(tape)).toEqual(v1.ecritures());
      expect(R.ok && [...(R.alerte ? [R.alerte] : []), R.message]).toEqual(messages());
      if (R.ok && R.alerte) alertes++;
      const cree =
        R.ok && R.modifications[0]?.op === 'ajouter'
          ? (R.modifications[0].donnees as { prevSalPct: number })
          : null;
      if (cree && cree.prevSalPct && !Number(tape.prevSalPct?.replace(',', '.'))) prevoyances++;
    }
    expect(alertes).toBeGreaterThan(0);
    if (graine % 2) expect(prevoyances).toBeGreaterThan(0);
  });

  it.each([1, 2, 3])(
    'bulletin calculé : aperçu, remplacement et enregistrement, jeu n° %i',
    async (graine) => {
      const d = copieJson(jeuComplet(graine));
      const h = hasard(graine + 1300);
      v1.definir({ ...d, Y: 2026, Q: 0 });
      let remplaces = 0;
      for (let i = 0; i < 12; i++) {
        const sal = h.choix(d.salaries);
        const dejaPaye = d.paie.filter((p) => p.salId === sal.id && p.mois);
        const s: SaisieVariables = {
          mois:
            h.chance(0.4) && dejaPaye.length
              ? (h.choix(dejaPaye).mois as string)
              : h.date(2025, 2027).slice(0, 7),
          hs25: h.choix(['0', '4', '2,5']),
          hs50: h.choix(['0', '', '3']),
          prime: h.choix(['0', '150', '1 234,56']),
          absence: h.choix(['0', '', '85,40']),
          datePaie: h.choix(['', '2026-07-03']),
        };
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify({ id: sal.id, s });
        const vu = JSON.parse(
          v1.executer(`{ const { id, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          const taper = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
          bulForm(S.sal.find((x) => x.id === id));
          const depart = { mois: $('#b2_m').value, hs25: +$('#b2_h25').value, hs50: +$('#b2_h50').value, prime: +$('#b2_pr').value, absence: +$('#b2_ab').value, datePaie: $('#b2_dp').value };
          const colonnes = [...document.querySelectorAll('#b2_prev thead th')].map((e) => e.textContent);
          $('#b2_m').value = s.mois; $('#b2_m').dispatchEvent(new Event('change', { bubbles: true }));
          const finDeMois = $('#b2_dp').value;
          taper($('#b2_h25'), s.hs25); taper($('#b2_h50'), s.hs50); taper($('#b2_pr'), s.prime); taper($('#b2_ab'), s.absence);
          if (s.datePaie) taper($('#b2_dp'), s.datePaie);
          const apercu = [...document.querySelectorAll('#b2_prev tbody tr')].map((tr) => ({ cases: [...tr.cells].map((td) => td.textContent), total: tr.className === 'q' }));
          $('#b2_ok').click();
          const bouton = $('#b2_ok') ? $('#b2_ok').textContent : '';
          if ($('#b2_ok') && $('#b2_ok').dataset.c) $('#b2_ok').click();
          JSON.stringify({ depart, colonnes, finDeMois, apercu, bouton }); }`) as string,
        ) as {
          depart: unknown;
          colonnes: string[];
          finDeMois: string;
          apercu: { cases: string[]; total: boolean }[];
          bouton: string;
        };
        await laisserFinir();
        expect(nouvellesVariables(AUJOURDHUI)).toEqual(vu.depart);
        expect([...COLONNES_APERCU]).toEqual(vu.colonnes);
        expect(endOfMonth(s.mois)).toBe(vu.finDeMois);
        const v = variablesSaisies({ ...s, datePaie: s.datePaie || vu.finDeMois });
        const B = calcBulletin(sal, v, d.taux);
        expect(apercuBulletin(B).map((l) => ({ cases: l.cases, total: !!l.total }))).toEqual(
          vu.apercu,
        );
        const existe = bulletinExiste(d, sal, v.mois);
        if (existe) {
          expect(vu.bouton).toBe(messagesPaie.remplacer);
          remplaces++;
        }
        const R = enregistrerBulletin(d, sal, v);
        expect(R.ok && enV1(R.modifications), JSON.stringify(s)).toEqual(v1.ecritures());
        expect(R.modifications[0]?.op).toBe(existe ? 'remplacer' : 'ajouter');
        // sans générateur de PDF, la v1 le dit avant son message final
        expect(messages().pop()).toBe(R.message);
        expect(R.detail).toEqual(B);
      }
      expect(remplaces).toBeGreaterThan(0);
    },
  );

  it.each([1, 2])('paramètres de paie, jeu n° %i', async (graine) => {
    const d = copieJson(jeuComplet(graine));
    if (graine === 2) d.taux = { ...d.taux, smicH: 12.31, maj: '2026-11-01', pmss: 4005 };
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('tauxForm()');
    const vu = JSON.parse(v1.executer('__formulaire("tx_")') as string) as {
      titre: string;
      champs: ChampVu[];
    };
    const F = ficheTaux(d.taux);
    expect(
      F.map((c) => [c.cle, c.libelle, c.type === 'date' ? 'date' : 'nombre', c.valeur]),
    ).toEqual(vu.champs.map((c) => [c.cle, c.libelle, c.type, c.valeur]));
    expect(v1.lire('document.querySelector("#fTx").previousElementSibling.textContent')).toBe(
      AIDE_TAUX,
    );
    const saisie: Record<string, string> = {};
    F.forEach((c, i) => {
      saisie[c.cle] =
        c.cle === 'maj' ? '2027-01-01' : i % 3 === 0 ? ' 12,5 ' : i % 3 === 1 ? '' : c.valeur;
    });
    v1.ecritures();
    messages();
    v1.fenetre.__s = JSON.stringify(saisie);
    v1.executer(`{ const s = JSON.parse(__s); for (const k in s) document.querySelector('#tx_' + k).value = s[k];
      document.querySelector('#fTx').dispatchEvent(new Event('submit', { cancelable: true })); }`);
    await laisserFinir();
    const R = enregistrerTaux(saisie);
    expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
    expect([R.message]).toEqual(messages());

    v1.executer('tauxForm(); document.querySelector("#txReset").click()');
    await laisserFinir();
    const R2 = remettreTauxParDefaut();
    expect(R2.ok && enV1(R2.modifications)).toEqual(v1.ecritures());
    expect([R2.message]).toEqual(messages());
    expect(R2.ok && R2.modifications[0]).toEqual({
      op: 'regler',
      reglage: 'taux',
      donnees: { ...TAUX_DEF },
    });
  });
});

describe('résultat, trésorerie et balance : v2 identique à la v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1(AUJOURDHUI);
  });
  afterAll(() => v1?.fermer());

  const texte = (q: string): string =>
    v1.lire<string>(`document.querySelector(${JSON.stringify(q)}).textContent`);

  const comparer = (d: Dossier, Y: number): ReturnType<typeof ecranResultat> => {
    v1.definir({ ...d, Y, Q: 0 });
    v1.executer('renderResultat()');
    const E = ecranResultat(d, Y, AUJOURDHUI);
    expect(E.titre).toBe(texte('#rLab'));
    expect(eur(E.R.res)).toBe(texte('#rNum'));
    expect(E.phrase).toBe(texte('#rSub'));
    expect(E.impot).toBe(texte('#rIs'));
    expect(E.cles.map((c) => [c.libelle + (c.note ? ' · ' + c.note : ''), eur(c.valeur)])).toEqual(
      JSON.parse(
        v1.executer(
          `JSON.stringify([...document.querySelectorAll('#rKey > div')].map((e) => [e.children[0].textContent, e.children[1].textContent]))`,
        ) as string,
      ),
    );
    expect(
      E.mois.map((m) => [
        m.nom,
        'width:' + m.largeurCa + '%',
        eur(m.ca),
        'width:' + m.largeurCh + '%',
        eur(m.ch),
      ]),
    ).toEqual(
      JSON.parse(
        v1.executer(`JSON.stringify([...document.querySelectorAll('#rBars .mrow')].map((r) => {
          const b = r.querySelectorAll('.bar');
          return [r.children[0].textContent, b[0].querySelector('i').getAttribute('style'), b[0].querySelector('span').textContent, b[1].querySelector('i').getAttribute('style'), b[1].querySelector('span').textContent];
        }))`) as string,
      ),
    );
    expect(E.lignes.map((l) => [l.libelle, eur(l.valeur), !!l.gras, !!l.total])).toEqual(
      JSON.parse(
        v1.executer(
          `JSON.stringify([...document.querySelectorAll('#rTable tr')].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent, !!tr.cells[0].querySelector('b'), tr.className === 'q']))`,
        ) as string,
      ),
    );
    // trésorerie
    const tuile = JSON.parse(
      v1.executer(
        `JSON.stringify([...document.querySelector('#tTres .tile').children].map((e) => e.textContent))`,
      ) as string,
    ) as string[];
    expect(["Argent sur le compte aujourd'hui", E.tresorerie.solde, E.tresorerie.base]).toEqual(
      tuile,
    );
    expect(E.tresorerie.mois.map((m) => [m.nom, m.enc, m.out, m.tva, m.fin])).toEqual(
      casesV1(v1, '#tTres'),
    );
    expect(E.tresorerie.mois.map((m) => m.alerte)).toEqual(
      JSON.parse(
        v1.executer(
          `JSON.stringify([...document.querySelectorAll('#tTres tbody tr')].map((tr) => tr.cells[4].querySelector('b').className === 'bad'))`,
        ) as string,
      ),
    );
    expect(E.tresorerie.note).toBe(texte('#tTres p.note'));
    // note de bas de page et mouvements non classés
    expect((E.attente ? E.attente.alerte + E.attente.suite : '') + E.note).toBe(texte('#rNote'));
    expect(E.attente ? E.attente.alerte : null).toBe(
      v1.lire(
        'document.querySelector("#rNote span.bad") ? document.querySelector("#rNote span.bad").textContent : null',
      ),
    );
    return E;
  };

  it.each([1, 2, 3, 4, 5, 6])('écran Résultat, jeu complet n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    let pertes = 0;
    let benefices = 0;
    let attentes = 0;
    let soldes = 0;
    for (const Y of ANNEES) {
      const E = comparer(d, Y);
      if (E.R.res < 0) pertes++;
      if (E.R.res > 0) benefices++;
      if (E.attente) attentes++;
      if (E.tresorerie.T.solde != null) soldes++;
    }
    expect(pertes + benefices).toBeGreaterThan(0);
    expect(attentes + soldes).toBeGreaterThanOrEqual(0);
  });

  it('bénéfice, perte, taux réduit ou non, solde renseigné ou non', () => {
    const base = copieJson(jeuComplet(3));
    const vide: Dossier = {
      ...base,
      factures: [],
      achats: [],
      banque: [],
      paie: [],
      pieces: [],
      immos: [],
      odinv: [],
      produits: [],
      devis: [],
    };
    const vente = {
      id: 'f'.repeat(32),
      numero: 'F-1',
      client: 'Client Inventé',
      date: '2026-02-10',
      taux: 20,
      lignes: [{ desc: 'Vente', qte: 1, pu: 100000 }],
      payee: false,
    };
    const cas: Dossier[] = [
      { ...vide, cfg: { ...vide.cfg, soldeBanque: '', soldeDate: '' } },
      {
        ...vide,
        factures: [vente],
        cfg: {
          ...vide.cfg,
          isReduit: 'oui',
          isPlafond: 42500,
          soldeBanque: 1000,
          soldeDate: '2026-06-01',
        },
      },
      { ...vide, factures: [vente], cfg: { ...vide.cfg, isReduit: 'non', isPlafond: '' } },
      { ...vide, factures: [vente], cfg: { ...vide.cfg, isReduit: undefined, isPlafond: '' } },
      {
        ...vide,
        achats: [
          {
            id: 'a'.repeat(32),
            type: 'france',
            date: '2026-03-01',
            fournisseur: 'Fournisseur Inventé',
            ht: 500,
            tva: 100,
          },
        ],
        cfg: { ...vide.cfg, soldeBanque: -50, soldeDate: '2026-06-01' },
      },
    ];
    const vus = cas.map((d) => comparer(d, 2026));
    expect(vus[0]?.impot).toBe("Pas d'impôt sur les sociétés sur une perte.");
    expect(vus[0]?.titre).toBe('Bénéfice estimé 2026 avant impôt');
    expect(vus[0]?.tresorerie.solde).toBe('—');
    // 15 % jusqu'à 42 500 €, puis 25 % : 6 375 + 14 375 = 20 750 €
    expect(vus[1]?.R.is).toBe(20750);
    expect(vus[1]?.impot).toContain("(15 % jusqu'à " + eur(42500) + ', puis 25 %)');
    expect(vus[2]?.R.is).toBe(25000);
    expect(vus[2]?.impot).toContain(' (25 %)');
    expect(vus[3]?.R.is).toBe(20750);
    expect(vus[4]?.titre).toBe('Perte estimée 2026 avant impôt');
    expect(vus[4]?.tresorerie.mois.some((m) => m.alerte)).toBe(true);
  });

  const comparerBalance = (d: Dossier, Y: number): ReturnType<typeof ecranBalance> => {
    v1.definir({ ...d, Y, Q: 0 });
    v1.executer('renderCompta()');
    const E = ecranBalance(d, Y);
    const attendu = E.lignes.length
      ? [
          ...E.lignes.map((b) => [b.c, b.intitule, eur(b.de), eur(b.cr), eur(b.solde)]),
          ['Total', E.etat, eur(E.debit), eur(E.credit), ''],
        ]
      : [[AUCUNE_ECRITURE]];
    expect(casesV1(v1, '#balTable')).toEqual(attendu);
    return E;
  };

  it.each([1, 2, 3, 4])('balance de l’année, jeu complet n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    let comptes = 0;
    for (const Y of ANNEES) comptes += comparerBalance(d, Y).lignes.length;
    expect(comptes).toBeGreaterThan(20);
  });

  it('balance vide, équilibrée, ou en écart quand une facture importée ne tombe pas juste', () => {
    const base = copieJson(jeuComplet(2));
    const vide: Dossier = {
      ...base,
      factures: [],
      achats: [],
      banque: [],
      paie: [],
      pieces: [],
      immos: [],
      odinv: [],
      produits: [],
      devis: [],
      ouv: {},
    };
    const vente = {
      id: 'f'.repeat(32),
      numero: 'F-1',
      client: 'Client Inventé',
      date: '2026-02-10',
      taux: 20,
      lignes: [{ desc: 'Vente', qte: 1, pu: 100 }],
      payee: false,
    };
    expect(comparerBalance(vide, 2026).lignes).toEqual([]);
    const juste = comparerBalance({ ...vide, factures: [vente] }, 2026);
    expect(juste.etat).toBe('Équilibrée');
    expect([juste.debit, juste.credit]).toEqual([120, 120]);
    const faux = comparerBalance(
      { ...vide, factures: [{ ...vente, importee: true, totaux: { ht: 100, tva: 20, ttc: 121 } }] },
      2026,
    );
    expect(faux.etat).toBe('Écart ' + eur(1));
  });
});
