import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUCUNE_VISITE,
  A_COMPLETER,
  A_RENSEIGNER,
  OUV_F,
  REG_H,
  SOC_F,
  VIS_T,
  controleOuverture,
  ecranBilan,
  ecranSocial,
  enregistrerCarte,
  enregistrerOrganismes,
  enregistrerOuverture,
  enregistrerVisite,
  eur,
  ficheOuverture,
  frDate,
  historiqueVisites,
  ouvYear,
  pasDeBilan,
  prochaineVisite,
  r2,
  retirerVisite,
  salariePourVisite,
  textesSocial,
  type Dossier,
  type Salarie,
} from '../../src';
import { chargerV1, type V1 } from './charger';
import { copieJson, hasard, jeuComplet } from './jeux';
import { casesV1, enV1, laisserFinir, suivreMessages } from './modifs';

const AUJOURDHUI = '2026-06-15';

/** Lignes d'un tableau de la v1 : texte des cases et ligne de total. */
const lignes = (v1: V1, selecteur: string): { cases: string[]; total: boolean }[] =>
  JSON.parse(
    v1.executer(
      `JSON.stringify([...document.querySelectorAll(${JSON.stringify(selecteur)})].map((tr) => ({ cases: [...tr.cells].map((td) => td.textContent), total: tr.className === 'q' })))`,
    ) as string,
  ) as { cases: string[]; total: boolean }[];

describe('bilan, liasse et bilan d’ouverture : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1(AUJOURDHUI);
    messages = suivreMessages(v1);
  });
  afterAll(() => v1?.fermer());

  const comparer = (d: Dossier, Y: number): ReturnType<typeof ecranBilan> => {
    v1.definir({ ...d, Y, Q: 0 });
    v1.executer('renderBilan()');
    const E = ecranBilan(d, Y);
    if (!E) {
      expect(v1.lire('document.querySelector("#bilanBox").textContent')).toBe(
        pasDeBilan(ouvYear(d, Y)),
      );
      expect(v1.lire('document.querySelector("#liasseBox").innerHTML')).toBe('');
      return E;
    }
    expect(
      E.actif.map((l) => ({
        cases: [l.libelle, eur(l.brut), l.amort ? eur(l.amort) : '', eur(l.net)],
        total: l.total,
      })),
    ).toEqual(lignes(v1, '#bilanBox .g2 > div:nth-child(1) tbody tr'));
    expect(E.passif.map((l) => ({ cases: [l.libelle, eur(l.montant)], total: l.total }))).toEqual(
      lignes(v1, '#bilanBox .g2 > div:nth-child(2) tbody tr'),
    );
    expect(E.passif.map((l) => l.retrait)).toEqual(
      JSON.parse(
        v1.executer(
          `JSON.stringify([...document.querySelectorAll('#bilanBox .g2 > div:nth-child(2) tbody tr')].map((tr) => !!tr.cells[0].querySelector('span')))`,
        ) as string,
      ),
    );
    const phrases = JSON.parse(
      v1.executer(
        `JSON.stringify([...document.querySelectorAll('#bilanBox > p')].map((p) => [p.className, p.textContent]))`,
      ) as string,
    ) as [string, string][];
    expect(phrases).toEqual([
      [E.equilibre ? 'hint' : 'hint bad', E.etat],
      ...(E.attente ? [['hint bad', E.attente]] : []),
      ['note', E.note],
    ]);
    // liasse 2033-A (actif puis passif) et 2033-B
    const a = lignes(v1, '#liasseBox .g2 > div:nth-child(1) tbody tr');
    expect(a).toEqual([
      { cases: ['Actif (brut / amortissements)'], total: false },
      ...E.liasse.actif.map((l) => ({ cases: [l.ligne, l.libelle, l.montant], total: l.total })),
      { cases: ['Passif'], total: false },
      ...E.liasse.passif.map((l) => ({ cases: [l.ligne, l.libelle, l.montant], total: l.total })),
    ]);
    expect(
      E.liasse.resultat.map((l) => ({ cases: [l.ligne, l.libelle, l.montant], total: l.total })),
    ).toEqual(lignes(v1, '#liasseBox .g2 > div:nth-child(2) tbody tr'));
    expect(v1.lire('document.querySelector("#liasseBox p.note").textContent')).toBe(E.liasse.note);
    return E;
  };

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('bilan et liasse, jeu complet n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    const vus = [2023, 2025, 2026, 2027, 2031].map((Y) => comparer(d, Y));
    expect(vus.some((E) => E)).toBe(true);
  });

  it('bilan équilibré, écart dû au bilan d’ouverture, compte d’attente', () => {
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
    const juste = comparer(
      {
        ...vide,
        ouv: { annee: 2026, capital: 1000, banque: 1000 },
        cfg: { ...vide.cfg, soldeBanque: 1000, soldeDate: '2026-01-01' },
      },
      2026,
    );
    expect(juste?.equilibre).toBe(true);
    expect(juste?.etat).toBe('Le bilan est équilibré : actif = passif = ' + eur(1000) + '.');
    expect(juste?.note).toContain(' · compare avec ton relevé Qonto du 31/12');
    const ouvertureFausse = comparer(
      { ...vide, ouv: { annee: 2026, capital: 1000, banque: 400 } },
      2026,
    );
    expect(ouvertureFausse?.equilibre).toBe(false);
    expect(ouvertureFausse?.etat).toContain(
      "Le bilan d'ouverture n'est pas équilibré (écart " + eur(-600) + ')',
    );
    const attente = comparer(
      {
        ...vide,
        ouv: { annee: 2026, capital: 1000, banque: 1000 },
        banque: [
          { id: 'b1', date: '2026-03-02', libelle: 'PAIEMENT INCONNU', montant: -120, lien: null },
        ],
      },
      2026,
    );
    expect(attente?.attente).toContain(eur(120) + " sont encore en compte d'attente (471)");
    expect(comparer({ ...vide, ouv: { annee: 2026 } }, 2025)).toBeNull();
  });

  it.each([1, 2, 3, 4])('formulaire du bilan d’ouverture, jeu complet n° %i', async (graine) => {
    const d = copieJson(jeuComplet(graine));
    const h = hasard(graine + 77);
    for (const Y of [2026, 2024]) {
      v1.definir({ ...d, Y, Q: 0 });
      v1.executer('ouvForm()');
      const vu = JSON.parse(
        v1.executer(`JSON.stringify({ aide: document.querySelector('#fOuv').previousElementSibling.textContent,
          champs: [...document.querySelectorAll('[id^="o_"]')].filter((e) => e.tagName === 'INPUT').map((e) => ({ cle: e.id.slice(2), libelle: e.closest('label').firstChild.textContent, type: e.getAttribute('inputmode') === 'numeric' ? 'int' : 'dec', valeur: e.value })),
          controle: [document.querySelector('#o_chk').className, document.querySelector('#o_chk').textContent] })`) as string,
      ) as {
        aide: string;
        champs: { cle: string; libelle: string; type: string; valeur: string }[];
        controle: [string, string];
      };
      const F = ficheOuverture(d, Y);
      expect(F.aide).toBe(vu.aide);
      expect(F.champs).toEqual(vu.champs);
      expect(F.champs.map((c) => [c.cle, c.libelle, c.type])).toEqual(OUV_F.map((c) => [...c]));
      const depart = Object.fromEntries(F.champs.map((c) => [c.cle, c.valeur]));
      const C0 = controleOuverture(d, Y, depart);
      expect([C0.equilibre ? 'hint' : 'hint bad', C0.texte]).toEqual(vu.controle);

      for (let i = 0; i < 6; i++) {
        const saisie: Record<string, string> = {};
        OUV_F.forEach(([k, , t]) => {
          saisie[k] =
            t === 'int'
              ? h.choix(['2025', '', ' 2026 ', 'abc', '2024,5'])
              : h.choix(['', '0', '1 000', '12 345,675', '-3 500,25', ' 400 ']);
        });
        if (i === 0)
          OUV_F.forEach(([k, , t]) => {
            if (t === 'dec') saisie[k] = '';
          });
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify(saisie);
        const controle = JSON.parse(
          v1.executer(`{ const s = JSON.parse(__s); ouvForm();
            for (const k in s) { const el = document.querySelector('#o_' + k); el.value = s[k]; el.dispatchEvent(new Event('input', { bubbles: true })); }
            const c = [document.querySelector('#o_chk').className, document.querySelector('#o_chk').textContent];
            document.querySelector('#fOuv').dispatchEvent(new Event('submit', { cancelable: true }));
            JSON.stringify(c); }`) as string,
        ) as [string, string];
        await laisserFinir();
        const C = controleOuverture(d, Y, saisie);
        expect([C.equilibre ? 'hint' : 'hint bad', C.texte], JSON.stringify(saisie)).toEqual(
          controle,
        );
        const R = enregistrerOuverture(saisie);
        expect(R.ok && enV1(R.modifications), JSON.stringify(saisie)).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
      }
    }
  });
});

describe('onglet Social : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1(AUJOURDHUI);
    messages = suivreMessages(v1);
  });
  afterAll(() => v1?.fermer());

  const texte = (q: string): string =>
    v1.lire<string>(`document.querySelector(${JSON.stringify(q)}).textContent`);
  const paire = (a: [number, number]): string[] => [eur(r2(a[0])), eur(r2(a[1]))];

  const comparer = (d: Dossier, Y: number): ReturnType<typeof ecranSocial> => {
    v1.definir({ ...d, Y, Q: 0 });
    v1.executer('renderSocial()');
    const E = ecranSocial(d, Y, AUJOURDHUI);
    // organismes
    expect(E.organismes.map((o) => [o.libelle, o.nom || A_RENSEIGNER, o.detail])).toEqual(
      JSON.parse(
        v1.executer(
          `JSON.stringify([...document.querySelectorAll('#sv_retraite .tile')].map((t) => [...t.children].map((e) => e.textContent)))`,
        ) as string,
      ),
    );
    expect(E.organismes.map((o) => !o.nom)).toEqual(
      JSON.parse(
        v1.executer(
          `JSON.stringify([...document.querySelectorAll('#sv_retraite .tile')].map((t) => !!t.querySelector('span.bad')))`,
        ) as string,
      ),
    );
    // retraite et prévoyance
    if (E.mois.length) {
      expect(casesV1(v1, '#sv_retraite')).toEqual([
        ...E.mois.map((m) => [
          m.nom + (m.rappel ? ' ' + m.rappel : ''),
          ...paire(m.ret),
          ...paire(m.comp),
          ...paire(m.prev),
          ...paire(m.mut),
        ]),
        [
          'Total ' + Y,
          ...paire(E.total.ret),
          ...paire(E.total.comp),
          ...paire(E.total.prev),
          ...paire(E.total.mut),
        ],
      ]);
    } else {
      const vide = textesSocial.aucunBulletin(Y);
      expect(texte('#sv_retraite .empty')).toBe(vide.titre + vide.texte);
    }
    expect(texte('#sv_retraite p.note')).toBe(textesSocial.noteCotisations);
    // visites médicales
    if (d.salaries.length) {
      expect(casesV1(v1, '#sv_visites')).toEqual(
        E.visites.map(({ s, v }) => [
          String(s.nom ?? ''),
          v.su[0],
          v.last
            ? frDate(v.last.date) + String(v.last.type) + (v.last.avis ? ' · ' + v.last.avis : '')
            : 'Aucune',
          v.why + v.mc,
          v.due ? frDate(v.due) : '—',
          v.etat.texte,
          'Historique',
        ]),
      );
      expect(casesV1(v1, '#sv_btp')).toEqual(
        E.cartes.map(({ s, carte, etat }) => [
          String(s.nom ?? ''),
          carte.numero || '—',
          frDate(carte.demande) || '—',
          frDate(carte.recue) || '—',
          frDate(carte.expiration) || '—',
          etat.texte,
          'Modifier',
        ]),
      );
      expect(casesV1(v1, '#sv_registre')).toEqual(
        E.registre.map((r) => r.map((c) => c || A_COMPLETER)),
      );
      expect(v1.lire('document.querySelector("#visNew").disabled')).toBe(false);
    } else {
      const vide = textesSocial.aucunSalarie;
      expect(texte('#sv_visites .empty')).toBe(vide.titre + vide.texte);
      expect(texte('#sv_btp .empty')).toBe(vide.titre + vide.texte);
      expect(texte('#sv_registre .empty')).toBe(
        textesSocial.registreVide.titre + textesSocial.registreVide.texte,
      );
      expect(v1.lire('document.querySelector("#visNew").disabled')).toBe(true);
    }
    expect(texte('#sv_visites p.note')).toBe(textesSocial.noteVisites);
    expect(texte('#sv_btp p.note')).toBe(textesSocial.noteBtp);
    expect(texte('#sv_registre p.note')).toBe(textesSocial.noteRegistre);
    expect(
      JSON.parse(
        v1.executer(
          `JSON.stringify([...document.querySelectorAll('#sv_registre thead th')].map((e) => e.textContent))`,
        ) as string,
      ),
    ).toEqual(d.salaries.length ? [...REG_H] : []);
    return E;
  };

  it.each([1, 2, 3, 4, 5, 6])('les quatre volets, jeu complet n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    let mois = 0;
    for (const Y of [2025, 2026, 2027, 2031]) mois += comparer(d, Y).mois.length;
    expect(mois).toBeGreaterThan(0);
  });

  it('société sans salarié ni organisme', () => {
    const d = copieJson(jeuComplet(1));
    const E = comparer({ ...d, salaries: [], paie: [], soc: {} }, 2026);
    expect(E.organismes.every((o) => !o.nom)).toBe(true);
    expect(E.registre).toEqual([]);
  });

  it.each([1, 2])('organismes sociaux, jeu complet n° %i', async (graine) => {
    const d = copieJson(jeuComplet(graine));
    if (graine === 2)
      d.soc = {
        retraite: 'Caisse Inventée',
        retraiteNum: 'R-000',
        sante: 'Service Fictif',
        btp: 'oui',
      };
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('socForm()');
    const vu = JSON.parse(
      v1.executer(
        `JSON.stringify([...document.querySelectorAll('[id^="c_"]')].filter((e) => e.closest('#fSoc')).map((e) => [e.id.slice(2), e.closest('label').firstChild.textContent, e.value]))`,
      ) as string,
    ) as [string, string, string][];
    expect(
      SOC_F.map(([k, l]) => [k, l, (d.soc as Record<string, string | undefined>)[k] ?? '']),
    ).toEqual(vu);
    const saisie: Record<string, string> = {};
    SOC_F.forEach(([k], i) => {
      saisie[k] = i % 2 ? ' Organisme Inventé ' + i + ' ' : '';
    });
    v1.ecritures();
    messages();
    v1.fenetre.__s = JSON.stringify(saisie);
    v1.executer(`{ const s = JSON.parse(__s); for (const k in s) document.querySelector('#fSoc #c_' + k).value = s[k];
      document.querySelector('#fSoc').dispatchEvent(new Event('submit', { cancelable: true })); }`);
    await laisserFinir();
    const R = enregistrerOrganismes(saisie);
    expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
    expect([R.message]).toEqual(messages());
  });

  it.each([1, 2, 3])(
    'visites médicales : proposition, historique, ajout et retrait, jeu complet n° %i',
    async (graine) => {
      const d = copieJson(jeuComplet(graine));
      const h = hasard(graine + 300);
      v1.definir({ ...d, Y: 2026, Q: 0 });
      let retraits = 0;
      for (let i = 0; i < 14; i++) {
        const demande = h.choix([null, 'inconnu', ...d.salaries.map((s) => s.id)]);
        const choisi = h.chance(0.5) ? h.choix(d.salaries).id : null;
        const s = {
          date: h.choix(['2026-06-15', '2026-02-28', '2025-11-30', '']),
          type: h.choix(VIS_T),
          avis: h.choix(['', ' Apte ', 'Apte avec aménagement']),
          prochaine: h.choix([null, '', '2030-01-01']),
          retirer: h.chance(0.35),
          alea: h.n(),
        };
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify({ demande, choisi, s });
        const vu = JSON.parse(
          v1.executer(`{ const { demande, choisi, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          const changer = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
          Math.random = () => s.alea;
          visForm(demande || undefined);
          const depart = { salarie: $('#v_s').value, salaries: [...$('#v_s').options].map((o) => [o.value, o.textContent]), date: $('#v_d').value, types: [...$('#v_t').options].map((o) => o.textContent), type: $('#v_t').value };
          if (choisi) changer($('#v_s'), choisi);
          changer($('#v_d'), s.date); changer($('#v_t'), s.type);
          const propose = { prochaine: $('#v_p').value, aide: $('#v_h').textContent };
          const histo = [...document.querySelectorAll('#v_hist tbody tr')].map((tr) => [...tr.cells].slice(0, 4).map((td) => td.textContent));
          const vide = $('#v_hist p') ? $('#v_hist p').textContent : null;
          const cles = [...document.querySelectorAll('#v_hist [data-vdel]')].map((b) => b.dataset.vdel);
          const salarie = $('#v_s').value;
          $('#v_a').value = s.avis; if (s.prochaine !== null) $('#v_p').value = s.prochaine;
          const prochaine = $('#v_p').value;
          let retire = null;
          if (s.retirer && cles.some(Boolean)) { retire = cles.find(Boolean); document.querySelector('#v_hist [data-vdel="' + retire + '"]').click(); }
          else $('#fVis').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify({ depart, propose, histo, vide, cles, salarie, prochaine, retire }); }`) as string,
        ) as {
          depart: {
            salarie: string;
            salaries: [string, string][];
            date: string;
            types: string[];
            type: string;
          };
          propose: { prochaine: string; aide: string };
          histo: string[][];
          vide: string | null;
          cles: string[];
          salarie: string;
          prochaine: string;
          retire: string | null;
        };
        await laisserFinir();
        expect(salariePourVisite(d, demande, AUJOURDHUI)?.id).toBe(vu.depart.salarie);
        expect(d.salaries.map((x) => [x.id, String(x.nom ?? '')])).toEqual(vu.depart.salaries);
        expect([AUJOURDHUI, [...VIS_T], VIS_T[0]]).toEqual([
          vu.depart.date,
          vu.depart.types,
          vu.depart.type,
        ]);
        const sal = d.salaries.find((x) => x.id === vu.salarie) as Salarie;
        expect(prochaineVisite(sal, s.date, s.type)).toEqual(vu.propose);
        const H = historiqueVisites(sal);
        expect(
          H.map((v) => [frDate(v.date), String(v.type), v.avis || '', frDate(v.prochaine) || '']),
        ).toEqual(vu.histo);
        expect(H.length ? null : AUCUNE_VISITE).toBe(vu.vide);
        const R = vu.retire
          ? retirerVisite(sal, vu.retire)
          : enregistrerVisite(
              sal,
              { date: s.date, type: s.type, avis: s.avis, prochaine: vu.prochaine },
              () => s.alea,
            );
        expect(R.ok && enV1(R.modifications), JSON.stringify(s)).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
        if (vu.retire) retraits++;
      }
      expect(retraits).toBeGreaterThan(0);
    },
  );

  it.each([1, 2, 3])('carte BTP, jeu complet n° %i', async (graine) => {
    const d = copieJson(jeuComplet(graine));
    const h = hasard(graine + 400);
    v1.definir({ ...d, Y: 2026, Q: 0 });
    for (const sal of d.salaries) {
      const s = {
        numero: h.choix(['', ' BTP1234 ']),
        demande: h.choix(['', '2026-01-10']),
        recue: h.choix(['', '2026-02-01']),
        expiration: h.choix(['', '2031-02-01']),
        desactivee: h.chance(0.5),
      };
      v1.ecritures();
      messages();
      v1.fenetre.__s = JSON.stringify({ id: sal.id, s });
      const depart = JSON.parse(
        v1.executer(`{ const { id, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          btpForm(id);
          const depart = { numero: $('#k_n').value, demande: $('#k_d').value, recue: $('#k_r').value, expiration: $('#k_e').value, desactivee: $('#k_x').checked };
          $('#k_n').value = s.numero; $('#k_d').value = s.demande; $('#k_r').value = s.recue; $('#k_e').value = s.expiration; $('#k_x').checked = s.desactivee;
          $('#fBtp').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify(depart); }`) as string,
      ) as Record<string, unknown>;
      await laisserFinir();
      const c = sal.carte || {};
      expect({
        numero: c.numero || '',
        demande: c.demande || '',
        recue: c.recue || '',
        expiration: c.expiration || '',
        desactivee: !!c.desactivee,
      }).toEqual(depart);
      const R = enregistrerCarte(sal, s);
      expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
      expect([R.message]).toEqual(messages());
    }
  });
});
