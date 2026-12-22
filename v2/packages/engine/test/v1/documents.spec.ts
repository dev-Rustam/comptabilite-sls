import { afterAll, describe, expect, it } from 'vitest';
import {
  CCN,
  DOC_CAT,
  DOC_ESS,
  DOC_T,
  ccnAppliquer,
  ccnFor,
  ccnInfos,
  crc32,
  docAlerts,
  docCompteur,
  docParCategorie,
  docState,
  docZipArchive,
  docZipListe,
  docZipNom,
  finProposee,
  makeZip,
  type Dossier,
  type ModeZip,
} from '../../src';
import { AUJOURDHUI, chargerV1, type Ecriture, type V1 } from './charger';
import { copieJson, jeuComplet } from './jeux';

const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8];
const JOURS = ['2026-06-15', '2026-07-20', '2025-01-10'];
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('documents : types, durées de validité et alertes', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('catégories, types et documents essentiels de la v1', () => {
    v1 = chargerV1();
    expect(DOC_CAT).toEqual(v1.lire('DOC_CAT'));
    expect(DOC_T).toEqual(v1.lire('DOC_T'));
    expect(DOC_ESS).toEqual(v1.lire('DOC_ESS'));
    for (const date of ['2026-01-31', '2024-02-29', '2026-11-30', '']) {
      expect(Object.keys(DOC_T).map((k) => finProposee(k, date))).toEqual(
        v1.lire(
          `Object.keys(DOC_T).map(k=>DOC_T[k].m&&${JSON.stringify(date)}?addM(${JSON.stringify(date)},DOC_T[k].m):'')`,
        ),
      );
    }
  });

  it.each(JOURS)('validité, alertes et liste par catégorie au %s', (jour) => {
    const page = chargerV1(jour);
    try {
      for (const graine of GRAINES) {
        const d: Dossier = copieJson(jeuComplet(graine));
        page.definir(d);
        expect(d.documents.map((doc) => docState(doc, jour))).toEqual(
          page.lire('S.docs.map(docState)'),
        );
        expect(docAlerts(d, jour)).toEqual(page.appeler('docAlerts'));
        page.executer('renderDocs()');
        expect(docCompteur(d)).toBe(page.lire(`document.querySelector('#docCount').textContent`));
        const groupes = docParCategorie(d, jour);
        expect(groupes.map((g) => g.libelle)).toEqual(
          page.lire(`[...document.querySelectorAll('#docList h3')].map(h=>h.textContent)`),
        );
        expect(
          groupes.flatMap((g) =>
            g.documents.map((x) => [
              x.d.nom,
              x.s.t,
              x.anciennes.map((o) => '/_blob/' + encodeURIComponent(o.fichier?.id ?? '')),
            ]),
          ),
        ).toEqual(
          page.lire(
            `[...document.querySelectorAll('#docList tbody tr')].map(tr=>[tr.querySelector('td b').textContent,tr.querySelector('td[data-l="Validité"]').textContent,[...tr.querySelectorAll('details a')].map(a=>a.getAttribute('href'))])`,
          ),
        );
      }
    } finally {
      page.fermer();
    }
  });

  it('un dossier sans document : les essentiels manquent', () => {
    v1 = v1 ?? chargerV1();
    const d = copieJson(jeuComplet(1));
    d.documents = [];
    v1.definir(d);
    expect(docAlerts(d, AUJOURDHUI)).toEqual(v1.appeler('docAlerts'));
    expect(docAlerts(d, AUJOURDHUI).miss).toEqual(['kbis', 'urssaf', 'rcpro', 'statuts']);
  });
});

describe('documents : téléchargement en une archive', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());
  const contenu = (adresse: string): Uint8Array =>
    new TextEncoder().encode('contenu de ' + adresse);

  it('somme de contrôle et archive identiques à la v1', () => {
    v1 = chargerV1();
    const fichiers = [
      { name: 'Juridique/Extrait Kbis 2026-01-05.pdf', data: contenu('a') },
      { name: 'Été à Noël.txt', data: new Uint8Array(0) },
      { name: 'b.bin', data: Uint8Array.from({ length: 700 }, (_, i) => (i * 37) % 256) },
    ];
    expect(fichiers.map((f) => crc32(f.data))).toEqual(
      fichiers.map((f) => v1.appelerBrut('crc32', f.data)),
    );
    const attendu = v1.appelerBrut<Uint8Array>('makeZip', fichiers);
    const obtenu = makeZip(fichiers, new Date(2026, 5, 15, 12, 0, 0));
    expect(Buffer.from(obtenu).equals(Buffer.from(attendu))).toBe(true);
    expect(Buffer.from(obtenu).subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
  });

  it.each(['att', 'cur', 'tout'] as ModeZip[])(
    'archive « %s » : mêmes fichiers, mêmes noms',
    async (mode) => {
      v1 = v1 ?? chargerV1();
      v1.fenetre.fetch = (adresse: string) =>
        Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(contenu(adresse).buffer) });
      for (const graine of GRAINES) {
        const d: Dossier = copieJson(jeuComplet(graine));
        // deux documents du même nom et de la même date : la v1 ajoute « (2) »
        const premier = d.documents.find((x) => !x.archive);
        if (premier) d.documents.push({ ...premier, id: 'double' + graine });
        v1.definir(d);
        v1.telechargements();
        await v1.executer(`docZip(${JSON.stringify(mode)})`);
        const [archive] = v1.telechargements();
        const liste = docZipListe(d, mode, AUJOURDHUI);
        if (!liste.length) {
          expect(archive).toBeUndefined();
          continue;
        }
        const pris = new Set<string>();
        const fichiers = liste.map((doc) => ({
          name: docZipNom(doc, mode, pris),
          data: contenu('/_blob/' + encodeURIComponent(doc.fichier?.id ?? '')),
        }));
        expect(archive?.filename).toBe(docZipArchive(d, mode, AUJOURDHUI));
        const obtenu = makeZip(fichiers, new Date(2026, 5, 15, 12, 0, 0));
        expect(Buffer.from(obtenu).equals(Buffer.from(archive?.data as ArrayBuffer))).toBe(true);
      }
    },
  );
});

describe('convention collective déduite du code APE', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());
  const CODES = ['46.69B', '4669b', '43.22B', '41.20A', '42.11Z', '62.01Z', '', '  47.11F '];
  const IDCC: (string[] | undefined)[] = [
    undefined,
    [],
    ['0573'],
    ['1596', '2609'],
    ['2420'],
    ['9999'],
  ];

  it('taux de prévoyance et organismes de la v1 (IDCC 573, 1596, 1597, 2609, 2420)', () => {
    v1 = chargerV1();
    expect(CCN).toEqual(v1.lire('CCN'));
    expect(Object.keys(CCN)).toEqual(v1.lire('Object.keys(CCN)'));
    expect(Object.keys(CCN).sort()).toEqual(['1596', '1597', '2420', '2609', '573']);
  });

  it('conventions proposées selon le code APE, le registre et l’effectif', () => {
    v1 = v1 ?? chargerV1();
    for (const graine of [1, 2]) {
      const d: Dossier = copieJson(jeuComplet(graine));
      // un effectif de plus de 10 salariés change la convention du bâtiment
      if (graine === 2) {
        while (d.salaries.length <= 10)
          d.salaries.push({ ...d.salaries[0], id: 's' + d.salaries.length });
      }
      v1.definir(d);
      for (const naf of CODES) {
        for (const idcc of IDCC) {
          expect(ccnFor(naf, idcc, d.salaries.length), `${naf} ${String(idcc)}`).toEqual(
            v1.appelerBrut('ccnFor', naf, idcc),
          );
        }
      }
    }
  });

  it('texte affiché et application des taux en un clic', async () => {
    v1 = v1 ?? chargerV1();
    for (const graine of GRAINES) {
      for (const naf of CODES) {
        const d: Dossier = copieJson(jeuComplet(graine));
        v1.definir(d);
        v1.executer(`document.querySelector('#c_naf').value=${JSON.stringify(naf)};renderCcn()`);
        const infos = ccnInfos(d, naf.trim());
        const boite = v1.lire<{ html: string; titre: string; lignes: string[]; aide: string }>(
          `(()=>{const b=document.querySelector('#ccnBox');return{html:b.innerHTML,titre:(b.querySelector('b')||{}).textContent||'',lignes:[...b.querySelectorAll('li')].map(l=>l.textContent),aide:(b.querySelector('p.hint')||{}).textContent||''}})()`,
        );
        if (!infos) {
          expect(boite.html).toBe('');
          continue;
        }
        expect(infos.titre).toBe(boite.titre);
        if (infos.inconnue) {
          expect(infos.lignes).toEqual([boite.aide]);
          expect(ccnAppliquer(d, naf.trim())).toBeNull();
          continue;
        }
        expect(infos.lignes).toEqual(boite.lignes);
        expect(infos.avertissement).toBe(boite.aide);

        v1.ecritures();
        v1.message();
        await v1.executer(`document.querySelector('#ccnApply').onclick()`);
        const r = ccnAppliquer(d, naf.trim());
        if (!r) throw new Error('la convention est connue : elle doit pouvoir s’appliquer');
        const attendu: Ecriture[] = [
          ...r.salaries.map(({ id, ...fiche }): Ecriture => ['set', 'salaries/' + id, fiche]),
          ['set', 'config/social', r.soc],
          ['set', 'config/societe', r.cfg],
        ];
        expect(json(attendu)).toEqual(v1.ecritures());
        expect(r.message).toBe(v1.message());
        expect(r.cfg.convention).toBe(v1.lire(`document.querySelector('#c_conv').value`));
      }
    }
  });
});
