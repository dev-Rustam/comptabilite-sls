import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  type ConfigFiscale,
  type Dossier,
  type Ouverture,
  CONSIGNE_LIASSE,
  CONSIGNE_STATUTS,
  messagesLiasse,
} from '@compta/engine';
import { jsPDF } from 'jspdf';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JETONS_DOCUMENT } from '../src/lecture/ia';
import { type LectureFiscale, LectureService } from '../src/lecture/lecture.service';
import { type Lancer, PAGES_DOCUMENT, lancer as vraisProgrammes } from '../src/lecture/ocr';
import { Appli, type Visiteur } from './appli';

// ───────────── documents d'essai (tout est inventé) ─────────────

const STATUTS = [
  'NÉGOCE DES ESSAIS',
  'Société par actions simplifiée au capital de 5 000 euros',
  'Siège social : 12 rue des Essais, 75011 Paris',
  '',
  'LE SOUSSIGNÉ : Monsieur Jean DUPONT, né le 12 mars 1985 à Lyon (69),',
  'demeurant 4 avenue des Tests, 69003 Lyon,',
  '',
  'ARTICLE 7 - CAPITAL SOCIAL',
  'Le capital social est fixé à la somme de 5 000 euros.',
  'Il est divisé en 500 actions de 10 euros chacune, attribuées à :',
  'Monsieur Jean DUPONT : 500 actions.',
  '',
  "ARTICLE 20 - L'exercice social commence le 1er janvier",
  'et se termine le 31 décembre de chaque année.',
];

/** Des lignes de texte, une page tous les `parPage`. */
function textePdf(lignes: readonly string[], parPage = 40): Buffer {
  const P = new jsPDF({ unit: 'mm', format: 'a4' });
  P.setFontSize(12);
  lignes.forEach((l, i) => {
    if (i && i % parPage === 0) P.addPage();
    if (l) P.text(l, 15, 20 + (i % parPage) * 7);
  });
  return Buffer.from(P.output('arraybuffer'));
}

/** Un bilan simplifié : le numéro de chaque case, puis son montant à droite. */
function liassePdf(cases: readonly (readonly [string, string])[]): Buffer {
  const P = new jsPDF({ unit: 'mm', format: 'a4' });
  P.setFontSize(9);
  P.text('Déclaration de résultats 2065', 15, 20);
  P.addPage();
  P.text('BILAN SIMPLIFIÉ   DGFiP N° 2033-A-SD 2026', 15, 15);
  P.text('SIRET 000 000 026 00013', 15, 22);
  P.text('Exercice N clos le 31/12/2025', 120, 22);
  cases.forEach(([n, v], i) => {
    P.text(n, 100, 30 + i * 7);
    if (v) P.text(v, 140, 30 + i * 7, { align: 'right' });
  });
  return Buffer.from(P.output('arraybuffer'));
}

function pdfSansTexte(): Buffer {
  const P = new jsPDF({ unit: 'mm', format: 'a4' });
  P.rect(20, 20, 100, 60);
  return Buffer.from(P.output('arraybuffer'));
}

interface CorpsIa {
  max_tokens: number;
  messages: { content: { type: string; text?: string }[] }[];
}

/** Un faux Anthropic qui répond toujours le même texte (ou tombe en panne). */
function fauxAnthropic(texte: string | Error): { recuperer: typeof fetch; appels: CorpsIa[] } {
  const appels: CorpsIa[] = [];
  const recuperer = async (
    adresse: string | URL | Request,
    options?: RequestInit,
  ): Promise<Response> => {
    const requete = adresse instanceof Request ? adresse : new Request(String(adresse), options);
    appels.push(JSON.parse(await requete.text()) as CorpsIa);
    if (texte instanceof Error) {
      return Response.json(
        { type: 'error', error: { type: 'authentication_error', message: 'refusée' } },
        { status: 401 },
      );
    }
    return Response.json({
      id: 'msg_essai',
      type: 'message',
      role: 'assistant',
      model: 'modele-essai',
      content: [{ type: 'text', text: texte }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    });
  };
  return { recuperer, appels };
}

/** De faux programmes d'OCR : chaque page rend son texte. */
function fauxOcr(pages: readonly string[]): { lancer: Lancer; appels: string[] } {
  const appels: string[] = [];
  const lancer: Lancer = (commande, args) => {
    appels.push(commande);
    const dernier = args[args.length - 1] as string;
    if (commande === 'pdftoppm') {
      expect(args).toContain(String(PAGES_DOCUMENT));
      pages.forEach((_, i) =>
        fs.writeFileSync(`${dernier}-${String(i + 1).padStart(2, '0')}.png`, 'image'),
      );
      return Promise.resolve('');
    }
    if (commande === 'convert') {
      fs.writeFileSync(dernier, 'image');
      return Promise.resolve('');
    }
    const m = path.basename(args[0] as string).match(/-(\d+)\.png$/);
    return Promise.resolve(pages[m ? Number(m[1]) - 1 : 0] ?? '');
  };
  return { lancer, appels };
}

const absent: Lancer = (commande) =>
  Promise.reject(Object.assign(new Error(`${commande} introuvable`), { code: 'ENOENT' }));

const programmes = ((): boolean => {
  try {
    execFileSync('tesseract', ['--version'], { stdio: 'ignore' });
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return /^fra$/m.test(execFileSync('tesseract', ['--list-langs']).toString());
  } catch {
    return false;
  }
})();

describe('dossier fiscal : lecture des statuts et de la liasse', () => {
  let appli: Appli;
  let admin: Visiteur;
  let client: Visiteur;
  let a = '';

  const lire = async (
    type: 'statuts' | 'liasse',
    contenu: Buffer,
    nom = type + '.pdf',
    mime = 'application/pdf',
  ): Promise<{ status: number; body: LectureFiscale & { message?: string } }> => {
    const depose = (await client.deposer(a, nom, contenu, mime).expect(200)).body as { id: string };
    const r = await client.post(`/societes/${a}/dossier-fiscal/lire`, { type, fileId: depose.id });
    return { status: r.status, body: r.body as LectureFiscale & { message?: string } };
  };
  const service = (): LectureService => appli.app.get(LectureService);

  beforeAll(async () => {
    appli = await Appli.demarrer({ ANTHROPIC_API_KEY: 'cle-inventee-pour-les-tests' });
    admin = await appli.admin();
    a = (
      (await admin.post('/societes', { nom: 'Négoce des Essais' }).expect(200)).body as {
        id: string;
      }
    ).id;
    client = await appli.compte({
      identifiant: 'fiscal@exemple.test',
      role: 'client',
      societes: [a],
    });
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(() => {
    service().lancer = absent;
    appli.reseau.recuperer = fauxAnthropic(new Error('panne')).recuperer;
  });

  it('des statuts en PDF sont lus sans l’IA, et rien n’est enregistré', async () => {
    const ia = fauxAnthropic('{}');
    appli.reseau.recuperer = ia.recuperer;
    const avant = (await client.get(`/societes/${a}/version`)).body as object;
    const r = await lire('statuts', textePdf(STATUTS));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      type: 'statuts',
      moyen: 'texte',
      lecture: {
        forme: 'SAS',
        capital: 5000,
        nature: 'actions',
        parts: 500,
        cloture: '12-31',
        premierExercice: '',
        associes: [
          expect.objectContaining({ prenom: 'Jean', nom: 'DUPONT', parts: 500, commune: 'Lyon' }),
        ],
      },
    });
    expect(ia.appels).toHaveLength(0);
    expect((await client.get(`/societes/${a}/version`)).body).toEqual(avant);
  });

  it('ce qui manque dans le texte est demandé à l’IA', async () => {
    const ia = fauxAnthropic(
      'Voici : {"forme":"SARL","capital":9,"parts":500,"cloture":"06-30","associes":[{"genre":"personne","nom":"DUPONT","parts":500}]}',
    );
    appli.reseau.recuperer = ia.recuperer;
    const r = await lire('statuts', textePdf(STATUTS.slice(0, 3)));
    expect(r.body).toMatchObject({
      moyen: 'ia',
      // ce que le texte dit n'est pas remplacé
      lecture: { forme: 'SAS', capital: 5000, parts: 500, cloture: '06-30' },
    });
    expect(ia.appels).toHaveLength(1);
    expect(ia.appels[0]?.max_tokens).toBe(JETONS_DOCUMENT);
    expect(ia.appels[0]?.messages[0]?.content[1]?.text).toBe(CONSIGNE_STATUTS);
  });

  it('IA en panne : on garde ce qui a été lu dans le texte', async () => {
    const r = await lire('statuts', textePdf([...STATUTS.slice(0, 11), ...STATUTS.slice(0, 3)]));
    expect(r.body).toMatchObject({
      moyen: 'texte',
      lecture: { capital: 5000, parts: 500, cloture: '' },
    });
  });

  it('des statuts scannés passent par l’OCR, qui s’arrête dès qu’il a tout', async () => {
    const ocr = fauxOcr(['page de garde', STATUTS.join('\n'), 'annexes', 'annexes']);
    service().lancer = ocr.lancer;
    const r = await lire('statuts', pdfSansTexte());
    expect(r.body).toMatchObject({ moyen: 'ocr', lecture: { parts: 500, cloture: '12-31' } });
    // une seule lecture par page, et pas les pages d'après
    expect(ocr.appels).toEqual(['pdftoppm', 'tesseract', 'tesseract']);
  });

  it('sans OCR installé, le message le dit', async () => {
    const r = await lire('statuts', pdfSansTexte());
    expect(r).toMatchObject({
      status: 501,
      body: {
        error: 'no_ocr',
        message: "La lecture des photos n'est pas installée sur le serveur",
      },
    });
  });

  it.skipIf(!programmes)(
    'des statuts vraiment scannés sont lus par le vrai OCR',
    async () => {
      // le texte est transformé en image, puis remis dans un PDF : plus aucun texte à copier
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
      try {
        fs.writeFileSync(path.join(tmp, 's.pdf'), textePdf(STATUTS));
        execFileSync('pdftoppm', [
          '-r',
          '150',
          '-png',
          path.join(tmp, 's.pdf'),
          path.join(tmp, 's'),
        ]);
        const image = fs.readdirSync(tmp).find((n) => n.endsWith('.png')) as string;
        const P = new jsPDF({ unit: 'mm', format: 'a4' });
        P.addImage(fs.readFileSync(path.join(tmp, image)), 'PNG', 0, 0, 210, 297);
        service().lancer = vraisProgrammes;
        const r = await lire('statuts', Buffer.from(P.output('arraybuffer')));
        expect(r.body).toMatchObject({
          moyen: 'ocr',
          lecture: { forme: 'SAS', capital: 5000, parts: 500, cloture: '12-31' },
        });
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it('la 2033-A d’une liasse est lue case par case', async () => {
    const r = await lire(
      'liasse',
      liassePdf([
        ['028', '12 500'],
        ['030', '4 500'],
        ['068', '1 200'],
        ['084', '9 600'],
        ['110', '23 300'],
        ['120', '5 000'],
        ['126', ''],
        ['136', '8 480'],
        ['166', '5 320'],
        ['180', '18 800'],
      ]),
    );
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      type: 'liasse',
      moyen: 'texte',
      lecture: {
        cloture: '2025-12-31',
        siren: '000000026',
        alertes: [],
        champs: {
          immoBrut: { montant: 12500, detail: 'case 028' },
          immoAmort: { montant: 4500 },
          clients: { montant: 1200 },
          banque: { montant: 9600 },
          capital: { montant: 5000 },
          ran: { montant: 8480 },
          fournisseurs: { montant: 5320 },
        },
      },
    });
  });

  it('une liasse scannée est lue par l’IA, ou refusée avec un conseil', async () => {
    const ia = fauxAnthropic('{"trouve":true,"cloture":"2025-12-31","capital":100,"banque":100}');
    appli.reseau.recuperer = ia.recuperer;
    expect((await lire('liasse', pdfSansTexte())).body).toMatchObject({
      moyen: 'ia',
      lecture: { cloture: '2025-12-31', champs: { banque: { montant: 100 } } },
    });
    expect(ia.appels[0]?.messages[0]?.content[1]?.text).toBe(CONSIGNE_LIASSE);

    for (const reponse of ['{"trouve":false}', new Error('panne')]) {
      appli.reseau.recuperer = fauxAnthropic(reponse).recuperer;
      expect(await lire('liasse', pdfSansTexte())).toMatchObject({
        status: 422,
        body: { error: 'illisible', message: messagesLiasse.illisible },
      });
    }
    appli.reseau.recuperer = fauxAnthropic(new Error('panne')).recuperer;
    expect(
      await lire('liasse', textePdf(['BILAN - ACTIF', 'DGFiP N° 2050-SD 2026'])),
    ).toMatchObject({ status: 422, body: { message: messagesLiasse.normal } });
  });

  it('une demande mal faite est refusée', async () => {
    for (const corps of [
      {},
      { type: 'autre', fileId: 'a'.repeat(32) + '.pdf' },
      { type: 'statuts', fileId: '../x' },
    ]) {
      expect((await client.post(`/societes/${a}/dossier-fiscal/lire`, corps)).status).toBe(400);
    }
  });
});

describe('dossier fiscal : enregistrement', () => {
  let appli: Appli;
  let admin: Visiteur;
  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('associés, parts, sources et comptes des tiers sont relus à l’identique', async () => {
    const fiscal: ConfigFiscale = {
      nature: 'actions',
      parts: 500,
      cloture: '12-31',
      premierExercice: '2026-12-31',
      sources: { capital: 'statuts', parts: 'saisie', ouverture: 'fec' },
      associes: [
        {
          cle: 'a1',
          genre: 'personne',
          titre: 'M',
          nom: 'DUPONT',
          prenom: 'Jean',
          naissance: '1985-03-12',
          naissanceDep: '69',
          naissanceCommune: 'Lyon',
          naissancePays: 'France',
          parts: 450,
          apportArgent: 2500.5,
          apportStock: 0,
          numero: '4 bis',
          voie: 'avenue des Tests',
          cp: '69003',
          commune: 'Lyon',
          pays: 'France',
        },
        { genre: 'societe', nom: 'HOLDING EXEMPLE', forme: 'SARL', siren: '111222333', parts: 50 },
      ],
      reponses: [
        { annee: 2026, cle: 'amendes', texte: 'oui', montant: 135.5, source: 'propose' },
        { annee: 2026, cle: 'dons', texte: 'non', source: 'saisie' },
        { annee: 2026, cle: 'case:A068', montant: -1200, source: 'saisie' },
      ],
      filiales: [
        {
          nom: 'Filiale Fictive',
          forme: 'SAS',
          siren: '444555666',
          pourcentage: 33.33,
          pays: 'France',
        },
      ],
    };
    const ouverture: Ouverture = {
      annee: 2026,
      capital: 5000,
      capitalNonVerse: 1234.56,
      nouvelle: 'oui',
      tiers: [
        { compte: '411', code: 'CDUPONT', nom: 'Dupont SARL', montant: 1200.1 },
        { compte: '401', code: '', nom: 'Outils', montant: 360 },
      ],
    };
    await admin.put('/societes/main/reglages/fiscal', fiscal).expect(200);
    await admin.put('/societes/main/reglages/ouverture', ouverture).expect(200);
    // le bien apporté en nature garde la clé de son associé
    const bien = { libelle: 'Camionnette', compte: '2182', valeur: 2000.5, apporteur: 'a1' };
    await admin.put('/societes/main/donnees/immos/apport', bien).expect(200);
    for (const vider of [false, true]) {
      if (vider) await appli.redis.client.flushdb();
      const d = (await admin.get('/societes/main/dossier').expect(200)).body as Dossier;
      expect(d.fiscal).toEqual(fiscal);
      expect(d.ouv).toEqual(ouverture);
      expect(d.immos.find((i) => i.id === 'apport')).toEqual({ id: 'apport', ...bien });
    }
    // enregistré une seconde fois avec moins d'associés : les anciens ne restent pas
    const court = { ...fiscal, associes: [{ nom: 'SEUL', parts: 500 }] };
    await admin.put('/societes/main/reglages/fiscal', court).expect(200);
    const d = (await admin.get('/societes/main/dossier').expect(200)).body as Dossier;
    expect(d.fiscal).toEqual(court);
  });
});
