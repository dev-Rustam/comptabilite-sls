import {
  type Dossier,
  DOCUMENTS_EXPORT,
  type DocumentExport,
  EXPORTS,
  type ModeZip,
  calcBulletin,
  csvOf,
  docZipArchive,
  docZipListe,
  docZipNom,
  exportFec,
  exportTableau,
  liasseComplete,
  lignesLiasse,
  messagesLiasseComplete,
} from '@compta/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CALCULS, NOMS_CALCULS, type Periode, calculer } from '../src/calculs/calculs';
import { jourEnFrance } from '../src/commun/horloge';
import { Appli, type Visiteur } from './appli';
import { ecrireDossier, enJson, jeuComplet, range, valeursPerdues } from './jeux';

/** Lit une réponse binaire (PDF, zip, CSV) en octets. */
const octets = (r: import('supertest').Test): import('supertest').Test =>
  r.buffer(true).parse((reponse, fin) => {
    const morceaux: Buffer[] = [];
    reponse.on('data', (m: Buffer) => morceaux.push(m));
    reponse.on('end', () => fin(null, Buffer.concat(morceaux)));
  });

/** Les fichiers d'une archive zip sans compression : nom → contenu. */
function contenuZip(zip: Buffer): Map<string, Buffer> {
  const fichiers = new Map<string, Buffer>();
  let i = 0;
  while (zip.readUInt32LE(i) === 0x04034b50) {
    const taille = zip.readUInt32LE(i + 18);
    const nom = zip.readUInt16LE(i + 26);
    const extra = zip.readUInt16LE(i + 28);
    const debut = i + 30 + nom + extra;
    fichiers.set(
      zip.subarray(i + 30, i + 30 + nom).toString('utf8'),
      zip.subarray(debut, debut + taille),
    );
    i = debut + taille;
  }
  return fichiers;
}

describe('calculs et téléchargements', () => {
  let appli: Appli;
  let admin: Visiteur;
  let lecteur: Visiteur;
  let etranger: Visiteur;
  /** Société → le dossier qu'on y a écrit, tel que la v1 le présente. */
  const dossiers = new Map<string, Dossier>();
  let a = '';
  const AUJOURDHUI = '2026-06-15';

  beforeAll(async () => {
    appli = await Appli.demarrer();
    appli.horloge.fixe = new Date('2026-06-15T10:00:00Z');
    admin = await appli.admin();
    for (const graine of [2, 5, 11]) {
      const id = (await admin.post('/societes', { nom: `Jeu ${graine}` })).body.id as string;
      const d = jeuComplet(graine);
      await ecrireDossier(admin, id, d);
      dossiers.set(id, range(d));
    }
    a = [...dossiers.keys()][0] as string;
    const autre = (await admin.post('/societes', { nom: 'Autre' })).body.id as string;
    const compte = async (
      login: string,
      societes: string[],
      lecture: boolean,
    ): Promise<Visiteur> => {
      await admin
        .post('/comptes', {
          login,
          nom: login,
          role: 'comptable',
          societes,
          lecture,
          password: 'un-bon-mot-de-passe-42',
        })
        .expect(200);
      return appli.visiteur().connecter(login, 'un-bon-mot-de-passe-42');
    };
    lecteur = await compte('lecteur@exemple.test', [a], true);
    etranger = await compte('etranger@exemple.test', [autre], false);
  }, 120_000);
  afterAll(async () => {
    await appli.fermer();
  });

  it('chaque calcul rend exactement ce que donne le moteur sur les mêmes données', async () => {
    expect((await admin.get(`/societes/${a}/calculs`)).body).toEqual({ calculs: NOMS_CALCULS });
    expect(NOMS_CALCULS.length).toBeGreaterThan(20);
    let compares = 0;
    for (const [id, d] of dossiers) {
      const version = (await admin.get(`/societes/${id}/version`)).body.version as number;
      for (const [annee, trimestre] of [
        [2026, 0],
        [2026, 2],
        [2025, 4],
        [2027, 1],
      ] as const) {
        const periode: Periode = { annee, trimestre, aujourdhui: AUJOURDHUI };
        for (const nom of NOMS_CALCULS) {
          const attendu = calculer(nom, d, periode);
          // rien que le JSON abîmerait en route (nombre non fini, Map, date…)
          expect(valeursPerdues(attendu), `${nom} ${annee} T${trimestre}`).toEqual([]);
          const r = await admin.get(
            `/societes/${id}/calculs/${nom}?annee=${annee}&trimestre=${trimestre}`,
          );
          expect(r.status, nom).toBe(200);
          expect(r.body, `${nom} ${annee} T${trimestre}`).toEqual({
            version,
            ...periode,
            resultat: enJson(attendu),
          });
          compares++;
        }
      }
    }
    expect(compares).toBe(3 * 4 * NOMS_CALCULS.length);
  }, 120_000);

  it('sans période, c’est l’année en cours en France, année entière', async () => {
    const r = (await admin.get(`/societes/${a}/calculs/tva`).expect(200)).body;
    expect(r).toMatchObject({ annee: 2026, trimestre: 0, aujourdhui: AUJOURDHUI });
    expect(r.resultat).toEqual(
      enJson(
        CALCULS.tva(dossiers.get(a) as Dossier, {
          annee: 2026,
          trimestre: 0,
          aujourdhui: AUJOURDHUI,
        }),
      ),
    );
    // le 31 décembre à 23 h 30 en temps universel, on est déjà le 1er janvier en France
    expect(jourEnFrance(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(jourEnFrance(new Date('2026-06-30T21:59:59Z'))).toBe('2026-06-30');
    expect(jourEnFrance(new Date('2026-06-30T22:00:00Z'))).toBe('2026-07-01');
    appli.horloge.fixe = new Date('2026-12-31T23:30:00Z');
    expect((await admin.get(`/societes/${a}/calculs/relances`)).body).toMatchObject({
      annee: 2027,
      aujourdhui: '2027-01-01',
    });
    appli.horloge.fixe = new Date('2026-06-15T10:00:00Z');
  });

  it('refuse un calcul inconnu ou une période mal écrite', async () => {
    expect((await admin.get(`/societes/${a}/calculs/inconnu`)).status).toBe(404);
    expect((await admin.get(`/societes/${a}/calculs/constructor`)).status).toBe(404);
    for (const q of [
      'annee=abc',
      'annee=2026.5',
      'annee=1',
      'trimestre=5',
      'trimestre=-1',
      'annee=2026&annee=2027',
      'annee=',
    ]) {
      const r = await admin.get(`/societes/${a}/calculs/tva?${q}`);
      expect(r.status, q).toBe(400);
      expect(r.body, q).toEqual({ error: 'invalid_argument' });
    }
  });

  it('le bulletin de référence : 24 h à 12,31 € donnent 233,03 € net', async () => {
    const salarie = {
      heures: 24,
      tauxHoraire: 12.31,
      prevSalPct: 0.248,
      prevPatPct: 0.372,
      pas: 0,
    };
    const variables = { hs25: 0, hs50: 0, prime: 0, absence: 0 };
    // sur une société aux taux par défaut
    const neuve = (await admin.post('/societes', { nom: 'Paie' })).body.id as string;
    const r = await admin
      .post(`/societes/${neuve}/calculs/bulletin`, { salarie, variables })
      .expect(200);
    expect(r.body.brut).toBe(295.44);
    expect(r.body.net).toBe(233.03);
    expect(r.body).toEqual(enJson(calcBulletin({ id: '', ...salarie }, variables)));
    // avec les taux de la société, ou des taux à l'essai
    const d = dossiers.get(a) as Dossier;
    const avecTaux = await admin
      .post(`/societes/${a}/calculs/bulletin`, { salarie, variables })
      .expect(200);
    expect(avecTaux.body).toEqual(enJson(calcBulletin({ id: '', ...salarie }, variables, d.taux)));
    const essai = await admin
      .post(`/societes/${a}/calculs/bulletin`, { salarie, variables, taux: { pmss: 4005 } })
      .expect(200);
    expect(essai.body).toEqual(
      enJson(calcBulletin({ id: '', ...salarie }, variables, { pmss: 4005 })),
    );
    // un calcul n'enregistre rien : un compte en lecture seule y a droit
    expect(
      (await lecteur.post(`/societes/${a}/calculs/bulletin`, { salarie, variables })).status,
    ).toBe(200);
    expect((await admin.post(`/societes/${a}/calculs/bulletin`, { variables })).status).toBe(400);
    expect((await admin.get(`/societes/${a}/version`)).body.version).toBe(
      (await admin.get(`/societes/${a}/dossier`)).body.version,
    );
  });

  it('la liste des documents à télécharger est celle de la v1', async () => {
    const r = (await admin.get(`/societes/${a}/exports`).expect(200)).body;
    expect(r.categories).toEqual(enJson(DOCUMENTS_EXPORT));
    expect(r.formats).toEqual([
      ['pdf', 'PDF'],
      ['csv', 'CSV (Excel)'],
    ]);
  });

  it('chaque tableau en CSV est, à l’octet près, celui du moteur', async () => {
    for (const [id, d] of dossiers) {
      for (const [annee, trimestre] of [
        [2026, 0],
        [2026, 3],
        [2025, 0],
      ] as const) {
        for (const x of EXPORTS) {
          const L = x === 'liasse' ? liasseComplete(d, annee) : null;
          const attendu =
            x !== 'liasse'
              ? exportTableau(d, x, annee, trimestre)
              : L
                ? { ok: true as const, nom: `liasse-2033-${annee}.csv`, lignes: lignesLiasse(d, L) }
                : { ok: false as const, erreur: messagesLiasseComplete.avant };
          const url = `/societes/${id}/exports/${x}?annee=${annee}&trimestre=${trimestre}`;
          const r = await octets(admin.get(`${url}&format=csv`));
          const json = await admin.get(`${url}&format=json`);
          if (!attendu.ok) {
            expect(r.status, x).toBe(400);
            expect(JSON.parse((r.body as Buffer).toString('utf8')), x).toEqual({
              error: 'export',
              message: attendu.erreur,
            });
            expect(json.status).toBe(400);
            continue;
          }
          expect(r.status, x).toBe(200);
          expect(
            (r.body as Buffer).equals(Buffer.from(csvOf(attendu.lignes), 'utf8')),
            `${x} ${annee} T${trimestre}`,
          ).toBe(true);
          expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
          expect(r.headers['content-disposition']).toBe(
            `attachment; filename="${attendu.nom}"; filename*=UTF-8''${encodeURIComponent(attendu.nom)}`,
          );
          expect(r.headers['cache-control']).toBe('no-store');
          expect(json.body, x).toEqual({ nom: attendu.nom, lignes: enJson(attendu.lignes) });
          expect(valeursPerdues(attendu.lignes), x).toEqual([]);
        }
      }
    }
    // le CSV s'ouvre dans Excel : marque d'encodage en tête
    const tva = await octets(admin.get(`/societes/${a}/exports/tva?annee=2026`));
    expect((tva.body as Buffer).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  }, 120_000);

  it('le FEC est le fichier texte du moteur, quel que soit le format demandé', async () => {
    for (const [id, d] of dossiers) {
      const attendu = exportFec(d, 2026);
      for (const format of ['', '&format=pdf', '&format=csv']) {
        const r = await octets(admin.get(`/societes/${id}/exports/fec?annee=2026${format}`));
        expect(r.status).toBe(200);
        expect((r.body as Buffer).toString('utf8')).toBe(attendu.contenu);
        expect(r.headers['content-type']).toBe('text/plain; charset=utf-8');
        expect(r.headers['content-disposition']).toContain(`filename="${attendu.nom}"`);
      }
      expect(attendu.nom).toMatch(/^\d{9}FEC20261231\.txt$/);
      expect(attendu.contenu.split('\n')[0]?.split('\t')).toHaveLength(18);
    }
  });

  it('tous les documents sortent en PDF', async () => {
    const d = dossiers.get(a) as Dossier;
    const tous = DOCUMENTS_EXPORT.flatMap(([, docs]) => docs.map(([cle]) => cle)).filter(
      (x) => x !== 'fec',
    );
    expect(tous.sort()).toEqual([...EXPORTS, 'comptes', 'plaquette'].sort());
    let pdf = 0;
    for (const annee of [2026, 2025]) {
      for (const x of tous as DocumentExport[]) {
        const r = await octets(admin.get(`/societes/${a}/exports/${x}?annee=${annee}&format=pdf`));
        const corps = r.body as Buffer;
        if (r.status === 400) {
          // pas de chiffres cette année-là : le refus du moteur, en clair
          const refus = JSON.parse(corps.toString('utf8')) as { error: string; message: string };
          expect(refus.error).toBe('export');
          expect(refus.message).toMatch(/^Pas de /);
          const tableau =
            x !== 'liasse' && (EXPORTS as readonly string[]).includes(x)
              ? exportTableau(d, x as (typeof EXPORTS)[number], annee, 0)
              : null;
          if (tableau && !tableau.ok) expect(refus.message).toBe(tableau.erreur);
          continue;
        }
        expect(r.status, x).toBe(200);
        expect(corps.subarray(0, 5).toString('latin1'), x).toBe('%PDF-');
        expect(corps.subarray(-6).toString('latin1'), x).toContain('%%EOF');
        expect(corps.length, x).toBeGreaterThan(1500);
        expect(r.headers['content-type']).toBe('application/pdf');
        expect(r.headers['content-disposition'], x).toMatch(/^attachment; filename="[^"]+\.pdf"/);
        pdf++;
      }
    }
    expect(pdf).toBeGreaterThanOrEqual(tous.length);
    // comptes annuels et plaquette n'existent qu'en PDF
    const comptes = await octets(admin.get(`/societes/${a}/exports/comptes?annee=2026&format=csv`));
    if (comptes.status === 200)
      expect((comptes.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect((await admin.get(`/societes/${a}/exports/comptes?format=json`)).status).toBe(404);
    expect((await admin.get(`/societes/${a}/exports/inconnu`)).status).toBe(404);
    expect((await admin.get(`/societes/${a}/exports/tva?format=xls`)).status).toBe(400);
  }, 120_000);

  it('la plaquette prend la présentation tapée, sans rien enregistrer', async () => {
    const version = async (): Promise<number> =>
      ((await admin.get(`/societes/${a}/version`)).body as { version: number }).version;
    const avant = await version();
    const marque = 'PRESENTATIONTAPEE';
    const adresse = `/societes/${a}/exports/plaquette?annee=2026&format=pdf`;
    // un compte en lecture seule fait sa plaquette avec ce qu'il vient de taper
    const tapee = await octets(
      lecteur.get(`${adresse}&presentation=${marque}&dirigeant=Camille%20Exemple`),
    );
    expect(tapee.status).toBe(200);
    expect((tapee.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect((tapee.body as Buffer).toString('latin1')).toContain(marque);
    // rien n'est gardé : la plaquette suivante ne porte plus ce texte
    const simple = await octets(lecteur.get(adresse));
    expect(simple.status).toBe(200);
    expect((simple.body as Buffer).toString('latin1')).not.toContain(marque);
    expect(await version()).toBe(avant);
    // un texte démesuré est refusé
    expect((await lecteur.get(`${adresse}&presentation=${'x'.repeat(4001)}`)).status).toBe(400);
  });

  it('factures, devis et bulletins en PDF', async () => {
    const d = dossiers.get(a) as Dossier;
    const f = d.factures[0];
    const dv = d.devis[0];
    expect(f && dv).toBeTruthy();
    const facture = await octets(
      admin.get(`/societes/${a}/factures/${encodeURIComponent(f?.id ?? '')}/pdf`),
    );
    expect(facture.status).toBe(200);
    expect((facture.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(facture.headers['content-disposition']).toMatch(/\.pdf"/);
    const devis = await octets(
      admin.get(`/societes/${a}/devis/${encodeURIComponent(dv?.id ?? '')}/pdf`),
    );
    expect(devis.status).toBe(200);
    expect((devis.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(facture.headers['content-disposition']).not.toBe(devis.headers['content-disposition']);
    const absente = await admin.get(`/societes/${a}/factures/absente/pdf`);
    expect(absente.status).toBe(404);
    expect(absente.body).toEqual({ error: 'not_found', message: 'Facture introuvable' });
    expect((await admin.get(`/societes/${a}/devis/absent/pdf`)).body.message).toBe(
      'Devis introuvable',
    );

    // un bulletin calculé se réimprime ; un bulletin recopié à la main n'a pas de PDF
    const salarie = { nom: 'Salarié Exemple', heures: 24, tauxHoraire: 12.31, pas: 0 };
    const variables = {
      mois: '2026-05',
      datePaie: '2026-05-31',
      hs25: 0,
      hs50: 0,
      prime: 0,
      absence: 0,
    };
    const detail = calcBulletin({ id: 's-pdf', ...salarie }, variables);
    await admin.put(`/societes/${a}/donnees/salaries/s-pdf`, salarie).expect(200);
    await admin
      .put(`/societes/${a}/donnees/paie/b-pdf`, {
        salId: 's-pdf',
        salarie: salarie.nom,
        mois: '2026-05',
        variables,
        detail,
        net: detail.net,
      })
      .expect(200);
    await admin
      .put(`/societes/${a}/donnees/paie/b-main`, {
        salarie: 'Autre',
        mois: '2026-05',
        brut: 100,
        net: 80,
      })
      .expect(200);
    const bulletin = await octets(admin.get(`/societes/${a}/bulletins/b-pdf/pdf`));
    expect(bulletin.status).toBe(200);
    expect((bulletin.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    // la fiche de paie de la v2 : numéro, matricule, congés et cumuls y sont écrits
    const texte = (bulletin.body as Buffer).toString('latin1');
    for (const mention of ['Bulletin n\xb0 1', 'Cumuls 2026', 'Restants']) {
      expect(texte, mention).toContain(mention);
    }
    const main = await admin.get(`/societes/${a}/bulletins/b-main/pdf`);
    expect(main.status).toBe(400);
    expect(main.body).toEqual({
      error: 'export',
      message: "Ce bulletin a été recopié à la main : il n'a pas de PDF.",
    });
    expect((await admin.get(`/societes/${a}/bulletins/absent/pdf`)).status).toBe(404);
    await admin.delete(`/societes/${a}/donnees/paie/b-pdf`);
    await admin.delete(`/societes/${a}/donnees/paie/b-main`);
    await admin.delete(`/societes/${a}/donnees/salaries/s-pdf`);
  });

  it('l’archive du dossier permanent contient les fichiers de la société, et seulement eux', async () => {
    const id = (await admin.post('/societes', { nom: 'Société Éléphant & Fils' })).body
      .id as string;
    const voisine = (await admin.post('/societes', { nom: 'Voisine' })).body.id as string;
    await admin
      .put(`/societes/${id}/reglages/societe`, { nom: 'Société Éléphant & Fils' })
      .expect(200);
    const vide = await admin.get(`/societes/${id}/documents/archive?mode=att`);
    expect(vide.status).toBe(400);
    expect(vide.body).toEqual({
      error: 'export',
      message: 'Aucune attestation à jour à télécharger',
    });
    expect((await admin.get(`/societes/${id}/documents/archive`)).body.message).toBe(
      'Aucun document',
    );

    const pdf = (texte: string): Buffer => Buffer.from(`%PDF-1.4\n% ${texte}\n%%EOF\n`, 'latin1');
    const depot = async (societe: string, nom: string, contenu: Buffer): Promise<string> =>
      (await admin.deposer(societe, nom, contenu, 'application/pdf').expect(200)).body.id as string;
    const contenus = {
      urssaf: pdf('urssaf'),
      kbis: pdf('kbis'),
      ancien: pdf('ancien kbis'),
      perime: pdf('périmée'),
    };
    const ids = {
      urssaf: await depot(id, 'attestation.pdf', contenus.urssaf),
      kbis: await depot(id, 'kbis.pdf', contenus.kbis),
      ancien: await depot(id, 'kbis-2025.pdf', contenus.ancien),
      perime: await depot(id, 'rc.pdf', contenus.perime),
      voisin: await depot(voisine, 'secret.pdf', pdf('fichier de la société voisine')),
    };
    const fiches: Record<string, object> = {
      d1: {
        type: 'urssaf',
        nom: 'Attestation URSSAF',
        dateDoc: '2026-05-02',
        expire: '2026-11-02',
        fichier: { id: ids.urssaf, name: 'attestation.pdf' },
      },
      d2: {
        type: 'kbis',
        nom: 'Extrait Kbis été',
        dateDoc: '2026-04-01',
        fichier: { id: ids.kbis, name: 'kbis.PDF' },
      },
      d3: {
        type: 'kbis',
        nom: 'Extrait Kbis été',
        dateDoc: '2026-04-01',
        archive: true,
        fichier: { id: ids.ancien, name: 'kbis-2025.pdf' },
      },
      d4: {
        type: 'rcpro',
        nom: 'RC Pro',
        dateDoc: '2025-01-01',
        expire: '2026-01-01',
        fichier: { id: ids.perime, name: 'rc.pdf' },
      },
      // fiche qui désigne le fichier d'une autre société, et fiche dont le fichier n'existe pas
      d5: { type: 'statuts', nom: 'Statuts', fichier: { id: ids.voisin, name: 'secret.pdf' } },
      d6: {
        type: 'statuts',
        nom: 'Perdu',
        fichier: { id: '0123456789abcdef0123456789abcdef.pdf', name: 'perdu.pdf' },
      },
    };
    for (const [k, f] of Object.entries(fiches))
      await admin.put(`/societes/${id}/donnees/documents/${k}`, f).expect(200);
    const d = (await admin.get(`/societes/${id}/dossier`)).body as Dossier;

    for (const mode of ['att', 'cur', 'tout'] as ModeZip[]) {
      const r = await octets(admin.get(`/societes/${id}/documents/archive?mode=${mode}`));
      expect(r.status, mode).toBe(200);
      expect(r.headers['content-type']).toBe('application/zip');
      const nom = docZipArchive(d, mode, AUJOURDHUI);
      expect(r.headers['content-disposition']).toBe(
        `attachment; filename="${nom}"; filename*=UTF-8''${encodeURIComponent(nom)}`,
      );
      const zip = contenuZip(r.body as Buffer);
      // les noms que donne le moteur, pour les documents dont le fichier est bien à cette société
      const pris = new Set<string>();
      const attendus = new Map<string, Buffer>();
      for (const doc of docZipListe(d, mode, AUJOURDHUI)) {
        const cle = Object.entries(ids).find(([, v]) => v === doc.fichier?.id)?.[0] as
          keyof typeof contenus | 'voisin' | undefined;
        if (!cle || cle === 'voisin') continue;
        attendus.set(docZipNom(doc, mode, pris), contenus[cle]);
      }
      expect([...zip.keys()], mode).toEqual([...attendus.keys()]);
      for (const [n, c] of attendus) expect(zip.get(n)?.equals(c), `${mode} ${n}`).toBe(true);
      expect([...zip.values()].some((c) => c.toString('latin1').includes('voisine'))).toBe(false);
    }
    const tout = contenuZip(
      (await octets(admin.get(`/societes/${id}/documents/archive?mode=tout`))).body as Buffer,
    );
    expect([...tout.keys()].sort()).toEqual(
      [
        'Attestations/Attestation URSSAF 2026-05-02.pdf',
        'Attestations/RC Pro 2025-01-01.pdf',
        'Juridique et dossier permanent/Anciennes versions/Extrait Kbis ete 2026-04-01.pdf',
        'Juridique et dossier permanent/Extrait Kbis ete 2026-04-01.PDF',
      ].sort(),
    );
    const att = await octets(admin.get(`/societes/${id}/documents/archive?mode=att`));
    expect([...contenuZip(att.body as Buffer).keys()]).toEqual([
      'Attestation URSSAF 2026-05-02.pdf',
    ]);
    expect(att.headers['content-disposition']).toContain(
      'filename="Attestations a jour Societe Elephant Fils 2026-06-15.zip"',
    );
    expect((await admin.get(`/societes/${id}/documents/archive?mode=zip`)).status).toBe(400);

    // aucun fichier lisible : le message de la v1
    const seule = (await admin.post('/societes', { nom: 'Seule' })).body.id as string;
    await admin.put(`/societes/${seule}/donnees/documents/d1`, fiches.d5 as object).expect(200);
    const rien = await admin.get(`/societes/${seule}/documents/archive`);
    expect(rien.status).toBe(400);
    expect(rien.body).toEqual({ error: 'export', message: "Les fichiers n'ont pas pu être lus" });
  });

  it('un compte sans accès à la société n’obtient ni calcul ni document', async () => {
    const f = (dossiers.get(a) as Dossier).factures[0]?.id ?? 'x';
    const chemins = [
      'calculs',
      'calculs/tva',
      'calculs/accueil',
      'exports',
      'exports/fec',
      'exports/tva?format=pdf',
      'exports/journal?format=json',
      `factures/${encodeURIComponent(f)}/pdf`,
      'devis/x/pdf',
      'bulletins/x/pdf',
      'documents/archive',
    ];
    for (const chemin of chemins) {
      const r = await etranger.get(`/societes/${a}/${chemin}`);
      expect(r.status, chemin).toBe(403);
      expect(r.body, chemin).toEqual({
        error: 'forbidden',
        message: "Tu n'as pas accès à cette société",
      });
      expect((await appli.visiteur().get(`/societes/${a}/${chemin}`)).status, chemin).toBe(401);
      // le compte en lecture seule, lui, lit tout
      expect([200, 400, 404], chemin).toContain(
        (await lecteur.get(`/societes/${a}/${chemin}`)).status,
      );
    }
    expect((await etranger.post(`/societes/${a}/calculs/bulletin`, { salarie: {} })).status).toBe(
      403,
    );
    expect((await lecteur.get(`/societes/${a}/calculs/tva`)).status).toBe(200);
    expect((await lecteur.get(`/societes/${a}/exports/fec`)).status).toBe(200);
  });
});
