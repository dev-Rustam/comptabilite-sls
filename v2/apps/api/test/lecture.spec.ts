import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  type Dossier,
  type LectureArticles,
  type Piece,
  messagesImport,
  parsePdf,
} from '@compta/engine';
import { jsPDF } from 'jspdf';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cii, ubl } from '../../../packages/engine/test/v1/factures-xml';
import {
  ACTIVITE_PRINCIPALE,
  CAT_KEYS,
  JETONS_MAX,
  consigneIa,
  paiementsIa,
} from '../src/lecture/ia';
import { LectureService } from '../src/lecture/lecture.service';
import {
  type Lancer,
  amountsIn,
  kwIn,
  lancer as vraisProgrammes,
  ocrFile,
} from '../src/lecture/ocr';
import { analyserPdf, pagesPdf } from '../src/lecture/pdf';
import { Appli, type Visiteur } from './appli';
import { enJson, envoyer, hasard } from './jeux';
import { chargerV1 } from './v1-serveur';

// ───────────── documents d'essai (tout est inventé) ─────────────

/** Une facture en PDF, avec du vrai texte. */
function facturePdf(o: {
  fournisseur: string;
  numero: string;
  date: string;
  ht: string;
  tva: string;
  ttc: string;
}): Buffer {
  const P = new jsPDF({ unit: 'mm', format: 'a4' });
  P.setFontSize(12);
  P.text(o.fournisseur, 15, 20);
  P.text(`Facture n° ${o.numero} du ${o.date}`, 15, 30);
  P.text('Total HT', 15, 50);
  P.text(o.ht, 150, 50, { align: 'right' });
  P.text('TVA 20 %', 15, 58);
  P.text(o.tva, 150, 58, { align: 'right' });
  P.text('Total TTC', 15, 66);
  P.text(`${o.ttc} €`, 150, 66, { align: 'right' });
  return Buffer.from(P.output('arraybuffer'));
}

/** Une facture en PDF avec son tableau d'articles : référence, désignation, quantité, prix, montant. */
function articlesPdf(lignes: [string, string, string, string, string][]): Buffer {
  const P = new jsPDF({ unit: 'mm', format: 'a4' });
  P.setFontSize(10);
  const ligne = (y: number, c: readonly string[]): void => {
    P.text(c[0] ?? '', 15, y);
    P.text(c[1] ?? '', 45, y);
    P.text(c[2] ?? '', 130, y, { align: 'right' });
    P.text(c[3] ?? '', 160, y, { align: 'right' });
    P.text(c[4] ?? '', 195, y, { align: 'right' });
  };
  P.text('Atelier Exemple - Facture FV-1 du 01/06/2026', 15, 20);
  ligne(40, ['Référence', 'Désignation', 'Quantité', 'Prix unitaire', 'Montant HT']);
  lignes.forEach((l, i) => ligne(50 + i * 8, l));
  return Buffer.from(P.output('arraybuffer'));
}

/** Un PDF d'une page vide, sans aucun texte : comme un scan. */
function pdfSansTexte(): Buffer {
  const P = new jsPDF({ unit: 'mm', format: 'a4' });
  P.rect(20, 20, 100, 60);
  return Buffer.from(P.output('arraybuffer'));
}

/** Un relevé de banque en PDF : date, libellé, colonnes débit et crédit. */
function relevePdf(lignes: [string, string, string, string][]): Buffer {
  const R = new jsPDF({ unit: 'mm', format: 'a4' });
  R.setFontSize(10);
  R.text('BANQUE EXEMPLE - Relevé de compte du 01/03/2026 au 31/03/2026', 15, 15);
  R.text('Date', 15, 30);
  R.text('Libellé', 40, 30);
  R.text('Débit', 150, 30, { align: 'right' });
  R.text('Crédit', 190, 30, { align: 'right' });
  lignes.forEach(([d, l, debit, credit], i) => {
    const y = 40 + i * 8;
    R.text(d, 15, y);
    R.text(l, 40, y);
    if (debit) R.text(debit, 150, y, { align: 'right' });
    if (credit) R.text(credit, 190, y, { align: 'right' });
  });
  return Buffer.from(R.output('arraybuffer'));
}

/**
 * Un PDF Factur-X fait à la main : une page vide et la facture XML en pièce
 * jointe, compressée. Le bloc compressé est suivi d'un saut de ligne, comme
 * dans la plupart des PDF : seule la liste des pièces jointes permet alors de
 * retrouver la facture.
 */
function pdfFacturX(xml: string, nom = 'factur-x.xml'): Buffer {
  const compresse = deflateSync(Buffer.from(xml, 'utf8'));
  const objets: Buffer[] = [
    Buffer.from(
      `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(${nom}) 4 0 R] >> >> >>`,
    ),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>'),
    Buffer.from(`<< /Type /Filespec /F (${nom}) /UF (${nom}) /EF << /F 5 0 R >> >>`),
    Buffer.concat([
      Buffer.from(
        `<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length ${compresse.length} >>\nstream\n`,
      ),
      compresse,
      Buffer.from('\nendstream'),
    ]),
  ];
  const morceaux: Buffer[] = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const places: number[] = [];
  let taille = (morceaux[0] as Buffer).length;
  objets.forEach((o, i) => {
    places.push(taille);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]);
    morceaux.push(b);
    taille += b.length;
  });
  const table =
    `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n` +
    places.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${taille}\n%%EOF\n`;
  return Buffer.concat([...morceaux, Buffer.from(table)]);
}

const FACTURE = {
  fournisseur: 'BRICOMAT BEAUVAIS',
  numero: 'FA-2026-0412',
  date: '02/03/2026',
  ht: '299,90',
  tva: '59,98',
  ttc: '359,88',
};
const TICKET = fs.readFileSync(path.join(__dirname, 'donnees', 'ticket.png'));
/** Ce que l'OCR lit sur le ticket d'essai. */
const TEXTE_TICKET =
  'BRICOMAT BEAUVAIS\n\nTicket 004512 du 02/03/2026\nTVA 20 pc 59,98\n\nTOTAL TTC 359,88 EUR\nCARTE BANCAIRE\n';

const SIRET = '000 000 026 00013';
const XML_UBL = ubl({
  numero: 'FE-77',
  type: '380',
  date: '2026-03-12',
  echeance: '2026-04-11',
  vendeur: 'Quincaillerie Exemple',
  vendeurId: '000000018',
  acheteur: 'Atelier Exemple',
  acheteurId: '000000026',
  ht: '100.00',
  tva: '20.00',
  ttc: '120.00',
  devise: 'EUR',
});
const XML_CII = cii({
  numero: 'FX-2026-9',
  type: '380',
  date: '20260318',
  vendeur: 'Quincaillerie Exemple',
  vendeurId: '000000018',
  acheteur: 'Atelier Exemple',
  acheteurId: '000000026',
  ht: '200.00',
  tva: '40.00',
  ttc: '240.00',
});

const tesseract = ((): boolean => {
  try {
    execFileSync('tesseract', ['--version'], { stdio: 'ignore' });
    execFileSync('convert', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

// ───────────── faux programmes de lecture ─────────────

interface Scenario {
  /** Ce que « lit » tesseract dans une image, selon son nom et le mode demandé. */
  texte?: (image: string, psm: string) => string | Error;
  /** Vrai pour faire échouer cette commande `convert`. */
  convertEchoue?: (args: string[]) => boolean;
  /** Erreur de `pdftoppm` (programme absent, PDF illisible). */
  pdftoppm?: Error;
  /** Nombre de pages que `pdftoppm` sort. */
  pages?: number;
}

/** De faux `tesseract`, `convert` et `pdftoppm`, qui notent comment ils sont appelés. */
function fauxProgrammes(s: Scenario = {}): { lancer: Lancer; appels: string[] } {
  const appels: string[] = [];
  const propre = (a: string): string => a.replace(/(ocr|ia)-[A-Za-z0-9_-]{6}/g, '$1-X');
  const lancer: Lancer = (commande, args, delai) => {
    appels.push([commande, ...args.map(propre), delai].join(' '));
    const dernier = args[args.length - 1] as string;
    if (commande === 'pdftoppm') {
      if (s.pdftoppm) return Promise.reject(s.pdftoppm);
      for (let i = 1; i <= (s.pages ?? 2); i++) fs.writeFileSync(`${dernier}-${i}.png`, 'image');
      return Promise.resolve('');
    }
    if (commande === 'convert') {
      if (s.convertEchoue?.(args)) return Promise.reject(new Error('convert: échec'));
      // un JPEG pour l'IA, autre chose sinon
      fs.writeFileSync(
        dernier,
        dernier.endsWith('.jpg') ? Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) : 'image',
      );
      return Promise.resolve('');
    }
    if (commande === 'tesseract') {
      const t = s.texte?.(path.basename(args[0] as string), args[5] as string) ?? '';
      return t instanceof Error ? Promise.reject(t) : Promise.resolve(t);
    }
    return Promise.reject(Object.assign(new Error(`${commande} introuvable`), { code: 'ENOENT' }));
  };
  return { lancer, appels };
}

const absent = (): Error => Object.assign(new Error('spawn pdftoppm ENOENT'), { code: 'ENOENT' });

// ───────────── OCR : comme la v1 ─────────────

describe('OCR : mêmes commandes et même choix que la v1', () => {
  const v1 = (lancer: Lancer) =>
    chargerV1<{
      amountsIn: (t: string) => number;
      kwIn: (t: string) => number;
      ocrFile: (f: string) => Promise<string>;
    }>(['amountsIn', 'kwIn', 'ocrImage', 'ocrPhoto', 'ocrFile'], { run: lancer, fs, os, path });

  it('compte les montants et les mots de facture comme la v1', () => {
    const h = hasard(11);
    const mots = [
      'total',
      'TTC',
      'Tva',
      'montant',
      'payer',
      'FACTURE',
      'ticket',
      'carte',
      '12,50',
      '1 234,56',
      '1.234,56',
      '99.00',
      '7,5',
      'abc',
      '2026',
      '0,00€',
      '12,345',
      '\n',
      ' ',
    ];
    const ancien = v1(fauxProgrammes().lancer);
    for (let i = 0; i < 400; i++) {
      const t = Array.from({ length: h.entier(0, 30) }, () => h.choix(mots)).join(
        h.choix([' ', '', '\n']),
      );
      expect(amountsIn(t), t).toBe(ancien.amountsIn(t));
      expect(kwIn(t), t).toBe(ancien.kwIn(t));
    }
  });

  const riche = 'TOTAL TTC 359,88\nTVA 59,98\nMontant à payer 359,88\nfacture ticket carte';
  const pauvre = 'bla 12,00';
  const cas: [string, string, Scenario][] = [
    ['photo nette : une seule lecture', 'photo.jpg', { texte: () => riche }],
    ['photo pauvre : toutes les retouches sont essayées', 'photo.jpg', { texte: () => pauvre }],
    [
      'photo à l’envers : la rotation de 180° donne le bon texte',
      'photo.png',
      { texte: (im) => (im === 'r180.png' ? riche : pauvre) },
    ],
    [
      'meilleure lecture gardée, arrêt dès qu’elle suffit',
      'photo.webp',
      {
        texte: (im, psm) =>
          im === 'lvl.png' && psm === '6' ? riche : im === 'up.png' ? pauvre + ' total' : '',
      },
    ],
    [
      'une retouche échoue : on passe à la suivante',
      'photo.jpg',
      { texte: (im) => (im === 'r90.png' ? riche : ''), convertEchoue: (a) => a.includes('160%') },
    ],
    [
      'préparation impossible : lecture du fichier tel quel, sans retouche',
      'photo.heic',
      { texte: () => pauvre, convertEchoue: () => true },
    ],
    [
      'tesseract absent : texte vide',
      'photo.jpg',
      { texte: () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) },
    ],
    [
      'PDF scanné de deux pages',
      'scan.pdf',
      { texte: (im) => (im === 'base.png' ? riche : pauvre), pages: 2 },
    ],
    ['PDF scanné de trois pages pauvres', 'scan.PDF', { texte: () => pauvre, pages: 3 }],
    ['PDF sans page', 'vide.pdf', { pages: 0 }],
  ];

  it.each(cas)('%s', async (_, nom, scenario) => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'compta-ocr-'));
    try {
      const f = path.join(dossier, nom);
      fs.writeFileSync(f, 'contenu');
      const nouveau = fauxProgrammes(scenario);
      const ancien = fauxProgrammes(scenario);
      const texte = await ocrFile(nouveau.lancer, f);
      expect(texte).toBe(await v1(ancien.lancer).ocrFile(f));
      expect(nouveau.appels).toEqual(ancien.appels);
      expect(nouveau.appels.length).toBeGreaterThan(0);
      // aucun fichier de travail ne reste
      expect(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ocr-'))).toEqual([]);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('programme absent ou PDF illisible : la même erreur remonte', async () => {
    for (const erreur of [absent(), new Error('Syntax Error: PDF abîmé')]) {
      const scenario = { pdftoppm: erreur };
      await expect(ocrFile(fauxProgrammes(scenario).lancer, '/tmp/x.pdf')).rejects.toBe(erreur);
      await expect(v1(fauxProgrammes(scenario).lancer).ocrFile('/tmp/x.pdf')).rejects.toBe(erreur);
    }
  });

  it.runIf(tesseract)(
    'lit pour de vrai le ticket d’essai (tesseract et ImageMagick installés)',
    async () => {
      const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'compta-ocr-'));
      try {
        const f = path.join(dossier, 'ticket.png');
        fs.writeFileSync(f, TICKET);
        const texte = await ocrFile(vraisProgrammes, f);
        expect(texte).toContain('359,88');
        expect(texte).toContain('59,98');
        expect(texte.toUpperCase()).toContain('TOTAL TTC');
      } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
      }
    },
  );

  it('dans GitHub Actions, la vraie lecture doit tourner', () => {
    // sinon le test ci-dessus serait sauté sans que personne le voie
    if (process.env.CI)
      expect(tesseract, 'tesseract et ImageMagick doivent être installés par le workflow').toBe(
        true,
      );
  });
});

// ───────────── PDF ─────────────

describe('lecture des PDF dans un fil à part', () => {
  it('rend le texte des pages, placé comme dans le PDF', async () => {
    const pages = await pagesPdf(facturePdf(FACTURE), 6);
    expect(pages).toHaveLength(1);
    expect((pages[0] ?? []).map((m) => m.str).filter((x) => x.trim())).toEqual([
      'BRICOMAT BEAUVAIS',
      'Facture n° FA-2026-0412 du 02/03/2026',
      'Total HT',
      '299,90',
      'TVA 20 %',
      '59,98',
      'Total TTC',
      '359,88 €',
    ]);
    const ttc = (pages[0] ?? []).find((m) => m.str === '359,88 €');
    expect(ttc?.transform).toHaveLength(6);
    expect(ttc?.width).toBeGreaterThan(10);
  });

  it('ne lit que le nombre de pages demandé', async () => {
    const P = new jsPDF();
    for (let i = 1; i <= 9; i++) {
      if (i > 1) P.addPage();
      P.text(`page ${i}`, 20, 20);
    }
    const octets = Buffer.from(P.output('arraybuffer'));
    expect(await pagesPdf(octets, 6)).toHaveLength(6);
    expect(await pagesPdf(octets)).toHaveLength(9);
  });

  it('retrouve la facture électronique jointe (Factur-X), même compressée', async () => {
    const a = await analyserPdf(pdfFacturX(XML_CII), 6, true);
    expect(a.xml).toBe(XML_CII);
    expect(a.pages).toEqual([[]]);
    // en clair dans le fichier, sans liste de pièces jointes
    const clair = Buffer.concat([
      Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nstream\n'),
      Buffer.from(XML_UBL),
      Buffer.from('\nendstream\n%%EOF'),
    ]);
    expect((await analyserPdf(clair, 6, true)).xml).toBe(XML_UBL);
    expect((await analyserPdf(facturePdf(FACTURE), 6, true)).xml).toBeNull();
    // pas cherchée si on ne la demande pas
    expect((await analyserPdf(pdfFacturX(XML_CII), 6, false)).xml).toBeNull();
  });

  it('un fichier qui n’est pas un PDF : une erreur, pas un plantage', async () => {
    const a = await analyserPdf(Buffer.from('%PDF-1.4 pas vraiment'), 6, true);
    expect(a.pages).toBeNull();
    expect(a.erreur).not.toBe('');
    expect(a.xml).toBeNull();
    await expect(pagesPdf(Buffer.from('rien'))).rejects.toThrow();
  });

  it('un PDF piégé est abandonné au bout du délai, sans bloquer le serveur', async () => {
    // des milliers de débuts de XML sans fin : la recherche de la facture jointe n'en finirait pas
    const piege = Buffer.from('%PDF-1.7 CrossIndustryInvoice ' + '<?xml'.repeat(400_000));
    const debut = Date.now();
    let battements = 0;
    const horloge = setInterval(() => battements++, 20);
    await expect(analyserPdf(piege, 1, true, 1200)).rejects.toThrow('lecture du PDF trop longue');
    clearInterval(horloge);
    expect(Date.now() - debut).toBeLessThan(5000);
    // pendant ce temps, le programme principal est resté libre
    expect(battements).toBeGreaterThan(20);
  });

  it('un bloc compressé piégé (énorme une fois ouvert) est ignoré', async () => {
    const bombe = deflateSync(Buffer.alloc(64 * 1024 * 1024, 0x20));
    const octets = Buffer.concat([
      Buffer.from('%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n'),
      bombe,
      Buffer.from('endstream\nendobj\n2 0 obj\n<< /Filter /FlateDecode >>\nstream\n'),
      deflateSync(Buffer.from(XML_CII)),
      Buffer.from('endstream\nendobj\n%%EOF'),
    ]);
    // la bombe est passée, la facture rangée derrière est trouvée
    expect((await analyserPdf(octets, 1, true)).xml).toBe(XML_CII);
  });
});

// ───────────── par l'API ─────────────

interface ReponseIaFausse {
  status?: number;
  corps?: unknown;
  texte?: string;
  arret?: string;
}

/** Une réponse de l'API d'Anthropic, comme le SDK l'attend. */
const reponseAnthropic = (r: ReponseIaFausse): Response =>
  new Response(
    JSON.stringify(
      r.corps ?? {
        id: 'msg_essai',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-5-5',
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          { type: 'text', text: r.texte ?? '' },
        ],
        stop_reason: r.arret ?? 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1500, output_tokens: 90 },
      },
    ),
    {
      status: r.status ?? 200,
      headers: { 'content-type': 'application/json', 'request-id': 'req_essai' },
    },
  );

interface AppelIa {
  url: string;
  entetes: Record<string, string>;
  corps: {
    model: string;
    max_tokens: number;
    messages: {
      role: string;
      content: { type: string; text?: string; source?: { media_type: string; data: string } }[];
    }[];
  } & Record<string, unknown>;
}

/** Un faux Anthropic : note chaque appel et répond ce qu'on lui dit. */
function fauxAnthropic(repondre: (appel: AppelIa) => ReponseIaFausse | Error): {
  recuperer: typeof fetch;
  appels: AppelIa[];
} {
  const appels: AppelIa[] = [];
  const recuperer = async (
    adresse: string | URL | Request,
    options?: RequestInit,
  ): Promise<Response> => {
    const requete = adresse instanceof Request ? adresse : new Request(String(adresse), options);
    const appel: AppelIa = {
      url: requete.url,
      entetes: Object.fromEntries(requete.headers.entries()),
      corps: JSON.parse(await requete.text()) as AppelIa['corps'],
    };
    appels.push(appel);
    const r = repondre(appel);
    if (r instanceof Error) throw r;
    return reponseAnthropic(r);
  };
  return { recuperer: recuperer, appels };
}

const BONNE_REPONSE = (paiement: string | null): string =>
  'Voici le résultat :\n' +
  JSON.stringify({
    fournisseur: 'Bricomat',
    numero: 'T-004512',
    date: '2026-03-02',
    ht: 299.9,
    tva: 59.98,
    ttc: 359.88,
    sens: 'achat',
    categorie: 'fourn',
    paiement_id: paiement,
    confiance: 'haute',
  }) +
  '\nFin.';

describe('lecture des justificatifs par l’API', () => {
  let appli: Appli;
  let admin: Visiteur;
  let lecture: LectureService;
  let a = '';
  let b = '';
  let clientA: Visiteur;
  let clientB: Visiteur;
  let lecteurA: Visiteur;

  const dossier = async (v: Visiteur, id: string): Promise<Dossier> =>
    (await v.get(`/societes/${id}/dossier`).expect(200)).body as Dossier;
  const piece = async (id: string, pieceId: string): Promise<Piece> => {
    const p = (await dossier(admin, id)).pieces.find((x) => x.id === pieceId);
    if (!p) throw new Error(`justificatif ${pieceId} absent`);
    return p;
  };
  const deposer = async (
    v: Visiteur,
    societeId: string,
    nom: string,
    contenu: Buffer | string,
    type: string,
  ): Promise<{ id: string; nom: string; type: string }> => {
    const r = await v.deposer(societeId, nom, contenu, type).expect(200);
    return { id: (r.body as { id: string }).id, nom, type };
  };
  const paiement = (montant: number, libelle: string, date: string): object => ({
    date,
    libelle,
    montant,
  });

  beforeAll(async () => {
    appli = await Appli.demarrer({
      ANTHROPIC_API_KEY: 'cle-inventee-pour-les-tests',
      ANTHROPIC_MODEL: 'claude-haiku-5-5',
    });
    admin = await appli.admin();
    lecture = appli.app.get(LectureService);
    a = (
      (await admin.post('/societes', { nom: 'Atelier Exemple' }).expect(200)).body as { id: string }
    ).id;
    b = (
      (await admin.post('/societes', { nom: 'Autre Exemple' }).expect(200)).body as { id: string }
    ).id;
    await admin
      .put(`/societes/${a}/reglages/societe`, { nom: 'Atelier Exemple', siret: SIRET })
      .expect(200);
    clientA = await appli.compte({
      identifiant: 'client-a@exemple.test',
      role: 'client',
      societes: [a],
    });
    clientB = await appli.compte({
      identifiant: 'client-b@exemple.test',
      role: 'client',
      societes: [b],
    });
    lecteurA = await appli.compte({
      identifiant: 'lecteur-a@exemple.test',
      role: 'comptable',
      societes: [a],
      lecture: true,
    });
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(() => {
    // par défaut : pas d'outil d'OCR, et une IA qui ne trouve rien
    lecture.lancer = fauxProgrammes({ pdftoppm: absent(), convertEchoue: () => true }).lancer;
    appli.reseau.recuperer = fauxAnthropic(() => ({ texte: '{"ttc":null}' })).recuperer;
  });

  it('un PDF avec du texte est lu tout de suite et rattaché à son paiement', async () => {
    await envoyer(admin, a, [
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-brico',
        donnees: paiement(-359.88, 'ADEO*BRICOMAT BEAUVAIS', '2026-03-04'),
      },
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-autre',
        donnees: paiement(-12.5, 'FRAIS BANCAIRES', '2026-03-28'),
      },
    ]);
    const ia = fauxAnthropic(() => ({ texte: BONNE_REPONSE(null) }));
    appli.reseau.recuperer = ia.recuperer;
    const fichier = await deposer(
      clientA,
      a,
      'Facture Bricomat.pdf',
      facturePdf(FACTURE),
      'application/pdf',
    );
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string };
    expect(r).toEqual({
      id: expect.stringMatching(/^p[0-9a-z]{14,15}$/),
      lue: true,
      rattachee: true,
      message: '',
    });
    expect(await piece(a, r.id)).toEqual({
      id: r.id,
      fileId: fichier.id,
      name: 'Facture Bricomat.pdf',
      mime: 'application/pdf',
      ajoute: appli.horloge.aujourdhui(),
      status: 'lue',
      err: '',
      sens: 'achat',
      fournisseur: 'BRICOMAT BEAUVAIS',
      numero: 'FA-2026-0412',
      date: '2026-03-02',
      ht: 299.9,
      tva: 59.98,
      ttc: 359.88,
      description: '',
      categorie: '',
      fiable: false,
      par: 'lecture du PDF',
      texte:
        'bricomat beauvais facture n° fa-2026-0412 du 02/03/2026 total ht 299,90 tva 20 % 59,98 total ttc 359,88 € ',
      montants: [299.9, 59.98, 359.88],
      bankId: 'b-brico',
    });
    const banque = (await dossier(admin, a)).banque;
    expect(banque.find((x) => x.id === 'b-brico')?.justif).toEqual({
      id: fichier.id,
      name: 'Facture Bricomat.pdf',
      pieceId: r.id,
    });
    expect(banque.find((x) => x.id === 'b-autre')?.justif).toBeUndefined();
    // la lecture classique a suffi : l'IA (payante) n'a pas été appelée
    expect(ia.appels).toHaveLength(0);
  });

  it('lit un fichier sans rien enregistrer (import des factures de vente)', async () => {
    const fichier = await deposer(
      clientA,
      a,
      'Vente à importer.pdf',
      facturePdf(FACTURE),
      'application/pdf',
    );
    const avant = await dossier(admin, a);
    const r = await clientA.post(`/societes/${a}/lecture`, { fichier }).expect(200);
    expect(r.body).toMatchObject({
      status: 'lue',
      numero: 'FA-2026-0412',
      date: '2026-03-02',
      ht: 299.9,
      tva: 59.98,
      ttc: 359.88,
      par: 'lecture du PDF',
    });
    // rien n'a été créé ni modifié : ni justificatif, ni rattachement
    expect(await dossier(admin, a)).toEqual(avant);

    for (const corps of [
      {},
      { fichier: { id: '../../etc/passwd', nom: 'x.pdf' } },
      { fichier }.fichier,
    ]) {
      const refus = await clientA.post(`/societes/${a}/lecture`, corps);
      expect({ statut: refus.status, code: (refus.body as { error: string }).error }).toEqual({
        statut: 400,
        code: 'invalid_argument',
      });
    }
  });

  it('une facture électronique XML donne ses montants exacts', async () => {
    const fichier = await deposer(clientA, a, 'facture.xml', XML_UBL, 'text/xml');
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string; lue: boolean };
    expect(r.lue).toBe(true);
    expect(await piece(a, r.id)).toMatchObject({
      status: 'lue',
      sens: 'achat',
      fournisseur: 'Quincaillerie Exemple',
      numero: 'FE-77',
      date: '2026-03-12',
      echeance: '2026-04-11',
      ht: 100,
      tva: 20,
      ttc: 120,
      fiable: true,
      par: 'facture électronique (XML UBL)',
      mime: 'text/xml',
    });
    // un XML qui n'est pas une facture
    const autre = await deposer(
      clientA,
      a,
      'autre.xml',
      '<?xml version="1.0"?><note>bonjour</note>',
      'application/xml',
    );
    const r2 = (await clientA.post(`/societes/${a}/justificatifs`, { fichier: autre }).expect(200))
      .body as { id: string; lue: boolean };
    expect(r2.lue).toBe(false);
    expect(await piece(a, r2.id)).toMatchObject({
      status: 'a_saisir',
      err: 'XML non reconnu (ni UBL, ni CII)',
    });
  });

  it('une facture en dollars n’est pas enregistrée en euros : ses montants sont à taper', async () => {
    const xml = ubl({
      numero: 'USD-7',
      type: '380',
      date: '2026-05-12',
      vendeur: 'Outillage Inventé Inc.',
      acheteur: 'Atelier Exemple',
      acheteurId: '000000026',
      ht: '1000.00',
      tva: '200.00',
      ttc: '1200.00',
      devise: 'USD',
    });
    // un paiement de 1 200 € au même nom, et le vrai, de 1 104 €
    await envoyer(
      admin,
      a,
      [
        { id: 'b-usd-faux', donnees: paiement(-1200, 'OUTILLAGE INVENTE', '2026-05-13') },
        { id: 'b-usd', donnees: paiement(-1104, 'OUTILLAGE INVENTE', '2026-05-14') },
      ].map((x) => ({ op: 'remplacer', collection: 'banque', ...x })),
    );
    const fichier = await deposer(clientA, a, 'dollars.xml', xml, 'text/xml');
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string; lue: boolean; rattachee: boolean };
    expect(r).toMatchObject({ lue: false, rattachee: false });
    const p = await piece(a, r.id);
    expect(p).toMatchObject({
      status: 'a_saisir',
      fournisseur: 'Outillage Inventé Inc.',
      numero: 'USD-7',
      ht: null,
      tva: null,
      ttc: null,
      devise: 'USD',
      fiable: false,
    });
    expect(p.err).toMatch(/^Facture en USD \(1.200,00.USD TTC\) : tape HT, TVA et TTC en euros$/);
    // le rapprochement automatique ne la relie pas non plus au paiement de 1 200 €
    await admin.post(`/societes/${a}/rapprocher`).expect(200);
    expect((await piece(a, r.id)).bankId).toBeNull();

    // déposée depuis son paiement : le montant payé fait foi, et elle reste à vérifier
    const r2 = (
      await clientA.post(`/societes/${a}/justificatifs`, { fichier, bankId: 'b-usd' }).expect(200)
    ).body as { id: string; rattachee: boolean };
    expect(r2.rattachee).toBe(true);
    expect(await piece(a, r2.id)).toMatchObject({
      status: 'lue',
      ttc: 1104,
      devise: 'USD',
      fiable: false,
      bankId: 'b-usd',
    });

    // lue pour l'import des ventes : la monnaie est dite, sans montant
    expect(
      (await clientA.post(`/societes/${a}/lecture`, { fichier }).expect(200)).body,
    ).toMatchObject({ status: 'a_saisir', devise: 'USD', ttc: null });
  });

  it('un PDF Factur-X est lu par sa facture électronique jointe', async () => {
    const fichier = await deposer(
      clientA,
      a,
      'factur-x.pdf',
      pdfFacturX(XML_CII),
      'application/pdf',
    );
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string };
    expect(await piece(a, r.id)).toMatchObject({
      status: 'lue',
      fournisseur: 'Quincaillerie Exemple',
      numero: 'FX-2026-9',
      date: '2026-03-18',
      ht: 200,
      tva: 40,
      ttc: 240,
      fiable: true,
      par: 'Factur-X (XML dans le PDF)',
    });
  });

  describe('articles d’une facture, à ranger dans le stock', () => {
    const lire = async (fileId: string, repere: object): Promise<LectureArticles> =>
      (await clientA.post(`/societes/${a}/articles/lire`, { fileId, ...repere }).expect(200))
        .body as LectureArticles;

    it('lit les articles d’un PDF, sans rien enregistrer ni appeler l’IA', async () => {
      const ia = fauxAnthropic(() => ({ texte: '{}' }));
      appli.reseau.recuperer = ia.recuperer;
      const pdf = articlesPdf([
        ['SPK-80', 'Sprinkler K80 pendant', '20', '12,00', '240,00'],
        ['VAN-50', 'Vanne DN 50', '2', '100,00', '200,00'],
      ]);
      const f = await deposer(clientA, a, 'facture.pdf', pdf, 'application/pdf');
      const avant = await dossier(admin, a);
      expect(await lire(f.id, { ht: 440, ttc: 528 })).toEqual({
        lignes: [
          { designation: 'Sprinkler K80 pendant', reference: 'SPK-80', qte: 20, montant: 240 },
          { designation: 'Vanne DN 50', reference: 'VAN-50', qte: 2, montant: 200 },
        ],
        moyen: 'texte',
        devise: '',
        juste: true,
      });
      expect(ia.appels).toEqual([]);
      expect(await dossier(admin, a)).toEqual(avant);
    });

    it('lit une facture électronique, seule ou jointe à un PDF', async () => {
      const xml = await deposer(clientA, a, 'facture.xml', XML_UBL, 'text/xml');
      const cii = await deposer(
        clientA,
        a,
        'factur-x.pdf',
        pdfFacturX(
          XML_CII.replace(
            '<ram:ApplicableHeaderTradeAgreement>',
            `<ram:IncludedSupplyChainTradeLineItem>
              <ram:SpecifiedTradeProduct><ram:Name>Joint plat</ram:Name></ram:SpecifiedTradeProduct>
              <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">8</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
              <ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>200.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
            </ram:IncludedSupplyChainTradeLineItem>$&`,
          ),
        ),
        'application/pdf',
      );
      expect((await lire(xml.id, {})).moyen).toBe('xml');
      expect(await lire(cii.id, { ht: 200, ttc: 240 })).toEqual({
        lignes: [{ designation: 'Joint plat', reference: '', qte: 8, montant: 200 }],
        moyen: 'xml',
        devise: '',
        juste: true,
      });
    });

    it('le total ne tombe pas juste : l’IA relit ; en panne, on garde ce qui a été lu', async () => {
      const pdf = articlesPdf([['A-1', 'Vanne DN 50', '2', '100,00', '200,00']]);
      const f = await deposer(clientA, a, 'incomplete.pdf', pdf, 'application/pdf');
      const ia = fauxAnthropic(() => ({
        texte: JSON.stringify({
          devise: 'EUR',
          lignes: [
            { designation: 'Vanne DN 50', reference: 'A-1', quantite: 2, montant_ht: 200 },
            { designation: 'Joint plat', reference: '', quantite: 10, montant_ht: 50 },
          ],
        }),
      }));
      appli.reseau.recuperer = ia.recuperer;
      expect(await lire(f.id, { ht: 250 })).toMatchObject({
        moyen: 'ia',
        juste: true,
        lignes: [{ designation: 'Vanne DN 50' }, { designation: 'Joint plat', qte: 10 }],
      });
      expect(ia.appels).toHaveLength(1);
      appli.reseau.recuperer = fauxAnthropic(() => ({ status: 401, corps: {} })).recuperer;
      expect(await lire(f.id, { ht: 250 })).toMatchObject({
        moyen: 'texte',
        juste: false,
        lignes: [{ designation: 'Vanne DN 50', qte: 2, montant: 200 }],
      });
    });

    it('réservé à qui peut écrire dans la société du fichier', async () => {
      const pdf = articlesPdf([['A-1', 'Vanne DN 50', '2', '100,00', '200,00']]);
      const f = await deposer(clientA, a, 'facture.pdf', pdf, 'application/pdf');
      await clientB.post(`/societes/${a}/articles/lire`, { fileId: f.id }).expect(403);
      await clientB.post(`/societes/${b}/articles/lire`, { fileId: f.id }).expect(404);
      await lecteurA.post(`/societes/${a}/articles/lire`, { fileId: f.id }).expect(403);
      await clientA.post(`/societes/${a}/articles/lire`, { fileId: '../secret' }).expect(400);
      await clientA.post(`/societes/${a}/articles/lire`, { fileId: f.id, ht: '240' }).expect(400);
    });

    it('le rangement des articles est gardé tel quel', async () => {
      const lignes = [
        { desc: 'Vanne DN 50', qte: 2, pu: 100, pid: 'p1', dejaVendu: true },
        { desc: 'Pose', qte: 1, pu: 50, pid: null },
      ];
      const produits = [
        { pid: 'p1', desc: 'Vanne DN 50', qte: 5, montant: 300 },
        { pid: null, desc: 'Perceuse', qte: 1, montant: 80, horsStock: true },
      ];
      await envoyer(admin, a, [
        { op: 'remplacer', collection: 'produits', id: 'p1', donnees: { nom: 'Vanne DN 50' } },
        {
          op: 'remplacer',
          collection: 'factures',
          id: 'fa',
          donnees: { numero: 'FA-1', date: '2026-05-01', taux: 20, lignes, articles: 'ranges' },
        },
        {
          op: 'remplacer',
          collection: 'achats',
          id: 'aa',
          donnees: { type: 'france', date: '2026-04-01', ht: 380, produits, articles: 'ranges' },
        },
      ]);
      const d = await dossier(admin, a);
      expect(d.factures.find((x) => x.id === 'fa')).toMatchObject({ lignes, articles: 'ranges' });
      expect(d.achats.find((x) => x.id === 'aa')).toMatchObject({ produits, articles: 'ranges' });
    });
  });

  it('une photo est lue par OCR ; déposée depuis un paiement, elle lui est rattachée', async () => {
    await envoyer(admin, a, [
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-ticket',
        donnees: paiement(-360, 'CARTE 4444 MAGASIN', '2026-03-03'),
      },
    ]);
    const outils = fauxProgrammes({ texte: () => TEXTE_TICKET });
    lecture.lancer = outils.lancer;
    const ia = fauxAnthropic(() => ({ texte: '{"ttc":null}' }));
    appli.reseau.recuperer = ia.recuperer;
    const fichier = await deposer(clientA, a, 'ticket.png', TICKET, 'image/png');
    const r = (
      await clientA
        .post(`/societes/${a}/justificatifs`, { fichier, bankId: 'b-ticket' })
        .expect(200)
    ).body as { id: string };
    expect(r).toMatchObject({ lue: true, rattachee: true });
    // le montant payé fait foi : 360 au lieu des 359,88 lus
    expect(await piece(a, r.id)).toMatchObject({
      status: 'lue',
      par: 'lecture de la photo',
      bankId: 'b-ticket',
      ttc: 360,
      tva: 59.98,
      ht: 300.02,
      date: '2026-03-02',
    });
    expect(outils.appels[0]).toMatch(
      /^convert .*ticket\.png|^convert .*\.png\[0\] -auto-orient -colorspace Gray/,
    );
    expect(outils.appels.filter((x) => x.startsWith('tesseract'))).toHaveLength(2);
  });

  it.runIf(tesseract)('une vraie photo, avec le vrai OCR', async () => {
    lecture.lancer = vraisProgrammes;
    const fichier = await deposer(clientA, a, 'vrai ticket.png', TICKET, 'image/png');
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string; lue: boolean };
    expect(r.lue).toBe(true);
    expect(await piece(a, r.id)).toMatchObject({
      status: 'lue',
      par: 'lecture de la photo',
      ttc: 359.88,
      tva: 59.98,
      date: '2026-03-02',
    });
  });

  it('l’OCR ne trouve rien : l’IA prend le relais et reconnaît le paiement', async () => {
    await envoyer(admin, a, [
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-ia',
        donnees: paiement(-359.88, 'CB MAGASIN 0412', '2026-03-02'),
      },
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-ia2',
        donnees: paiement(-359.88, 'CB MAGASIN 0413', '2026-03-02'),
      },
    ]);
    lecture.lancer = fauxProgrammes({ texte: () => 'illisible' }).lancer;
    const ia = fauxAnthropic(() => ({ texte: BONNE_REPONSE('b-ia2') }));
    appli.reseau.recuperer = ia.recuperer;
    const fichier = await deposer(
      clientA,
      a,
      'photo floue.jpg',
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]),
      'image/jpeg',
    );
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string };
    expect(r).toMatchObject({ lue: true, rattachee: true });
    expect(await piece(a, r.id)).toMatchObject({
      status: 'lue',
      par: 'IA (Claude)',
      fournisseur: 'Bricomat',
      numero: 'T-004512',
      date: '2026-03-02',
      ht: 299.9,
      tva: 59.98,
      ttc: 359.88,
      categorie: 'fourn',
      fiable: true,
      iaPaiement: 'b-ia2',
      bankId: 'b-ia2',
      texte: 'bricomat t-004512',
      montants: [359.88],
    });
    expect(ia.appels).toHaveLength(1);
  });

  it('l’OCR échoue et l’IA aussi : les deux raisons sont dites', async () => {
    lecture.lancer = fauxProgrammes({ pdftoppm: absent() }).lancer;
    appli.reseau.recuperer = fauxAnthropic(() => ({
      status: 401,
      corps: {
        type: 'error',
        error: { type: 'authentication_error', message: 'invalid x-api-key' },
      },
    })).recuperer;
    const fichier = await deposer(clientA, a, 'scan.pdf', pdfSansTexte(), 'application/pdf');
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string; lue: boolean };
    expect(r.lue).toBe(false);
    expect(await piece(a, r.id)).toMatchObject({
      status: 'a_saisir',
      err: "La lecture des photos n'est pas installée sur le serveur : tape le montant · IA : Clé ANTHROPIC_API_KEY refusée",
    });
  });

  it('« Relire » relit le document et dit ce qu’il en est', async () => {
    const fichier = await deposer(
      clientA,
      a,
      'Facture relue.pdf',
      facturePdf({ ...FACTURE, numero: 'FA-2026-0999', ttc: '77,00', ht: '64,17', tva: '12,83' }),
      'application/pdf',
    );
    lecture.lancer = fauxProgrammes({ pdftoppm: absent() }).lancer;
    const r = (await clientA.post(`/societes/${a}/justificatifs`, { fichier }).expect(200))
      .body as { id: string };
    await envoyer(admin, a, [
      {
        op: 'modifier',
        collection: 'pieces',
        id: r.id,
        donnees: { ttc: 1, fournisseur: 'changé à la main' },
      },
    ]);
    const relu = (await clientA.post(`/societes/${a}/justificatifs/${r.id}/relire`).expect(200))
      .body as object;
    expect(relu).toEqual({
      lue: true,
      rattachee: false,
      message: 'Document relu · aucun paiement correspondant trouvé',
    });
    expect(await piece(a, r.id)).toMatchObject({
      ttc: 77,
      fournisseur: 'BRICOMAT BEAUVAIS',
      numero: 'FA-2026-0999',
    });
    // un paiement arrive : la relecture rattache
    await envoyer(admin, a, [
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-relu',
        donnees: paiement(-77, 'ADEO*BRICOMAT', '2026-03-05'),
      },
    ]);
    expect(
      (await clientA.post(`/societes/${a}/justificatifs/${r.id}/relire`).expect(200)).body,
    ).toEqual({
      lue: true,
      rattachee: true,
      message: 'Document relu et rattaché au paiement du 05/03/2026',
    });
    expect((await clientA.post(`/societes/${a}/justificatifs/pas-la/relire`)).status).toBe(404);
  });

  it('les anciens justificatifs sont relus une fois, en tâche de fond', async () => {
    const f1 = await deposer(
      clientB,
      b,
      'ancienne 1.pdf',
      facturePdf({ ...FACTURE, numero: 'FA-1', ttc: '50,00', ht: '41,67', tva: '8,33' }),
      'application/pdf',
    );
    const f2 = await deposer(
      clientB,
      b,
      'ancienne 2.pdf',
      facturePdf({ ...FACTURE, numero: 'FA-2', ttc: '60,00', ht: '50,00', tva: '10,00' }),
      'application/pdf',
    );
    await envoyer(admin, b, [
      {
        op: 'remplacer',
        collection: 'pieces',
        id: 'p-vieux1',
        donnees: {
          fileId: f1.id,
          name: f1.nom,
          mime: f1.type,
          status: 'a_saisir',
          err: 'PDF scanné : tape le montant',
        },
      },
      {
        op: 'remplacer',
        collection: 'pieces',
        id: 'p-vieux2',
        donnees: {
          fileId: f2.id,
          name: f2.nom,
          mime: f2.type,
          status: 'lue',
          ttc: 60,
          sens: 'achat',
        },
      },
      {
        op: 'remplacer',
        collection: 'pieces',
        id: 'p-recent',
        donnees: {
          fileId: f2.id,
          name: f2.nom,
          mime: f2.type,
          status: 'lue',
          ttc: 60,
          texte: 'déjà lu',
        },
      },
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-vieux',
        donnees: paiement(-50, 'ADEO*BRICOMAT', '2026-03-03'),
      },
    ]);
    expect(
      (await clientB.post(`/societes/${b}/justificatifs/relire-anciens`).expect(200)).body,
    ).toEqual({
      nombre: 2,
      message: '2 anciennes factures relues avec la nouvelle lecture',
    });
    for (let i = 0; i < 200; i++) {
      const d = await dossier(admin, b);
      if (d.pieces.filter((p) => p.texte != null).length === 3) break;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    expect(await piece(b, 'p-vieux1')).toMatchObject({
      status: 'lue',
      numero: 'FA-1',
      ttc: 50,
      bankId: 'b-vieux',
      par: 'lecture du PDF',
    });
    expect(await piece(b, 'p-vieux2')).toMatchObject({ status: 'lue', numero: 'FA-2', ttc: 60 });
    expect((await piece(b, 'p-recent')).texte).toBe('déjà lu');
    // plus rien à relire
    expect(
      (await clientB.post(`/societes/${b}/justificatifs/relire-anciens`).expect(200)).body,
    ).toEqual({ nombre: 0, message: '' });
  });

  it('OCR à la demande : le texte lu, ou la raison de l’échec (comme `/api/ocr`)', async () => {
    const fichier = await deposer(clientA, a, 'ticket ocr.png', TICKET, 'image/png');
    lecture.lancer = fauxProgrammes({ texte: (_, psm) => `lecture ${psm}` }).lancer;
    expect((await clientA.get(`/societes/${a}/ocr/${fichier.id}`).expect(200)).body).toEqual({
      text: 'lecture 4\nlecture 6',
    });
    // lecture seule : permis, comme en v1 (la demande ne change rien)
    expect((await lecteurA.get(`/societes/${a}/ocr/${fichier.id}`)).status).toBe(200);
    const scan = await deposer(clientA, a, 'scan ocr.pdf', pdfSansTexte(), 'application/pdf');
    lecture.lancer = fauxProgrammes({ pdftoppm: absent() }).lancer;
    const r = await clientA.get(`/societes/${a}/ocr/${scan.id}`);
    expect({ statut: r.status, corps: r.body }).toEqual({
      statut: 501,
      corps: {
        error: 'no_ocr',
        message: "La lecture des photos n'est pas installée sur le serveur",
      },
    });
    lecture.lancer = fauxProgrammes({ pdftoppm: new Error('PDF abîmé') }).lancer;
    const r2 = await clientA.get(`/societes/${a}/ocr/${scan.id}`);
    expect({ statut: r2.status, corps: r2.body }).toEqual({
      statut: 500,
      corps: { error: 'ocr', message: 'Lecture impossible' },
    });
    for (const id of ['0'.repeat(32) + '.png', 'pas-un-fichier', '..%2F..%2Fetc%2Fpasswd']) {
      const r3 = await clientA.get(`/societes/${a}/ocr/${id}`);
      expect({ statut: r3.status, corps: r3.body }, id).toEqual({
        statut: 404,
        corps: { error: 'not_found', message: 'Fichier introuvable' },
      });
    }
  });

  it('un relevé de banque en PDF rend ses opérations, sans rien enregistrer', async () => {
    const lignes: [string, string, string, string][] = [
      ['02/03/2026', 'CB BRICOMAT BEAUVAIS', '359,88', ''],
      ['05/03/2026', 'VIR SEPA CLIENT EXEMPLE', '', '1 200,00'],
      ['11/03/2026', 'PRLV SEPA TELECOM AZUR', '48,00', ''],
    ];
    const pdf = relevePdf(lignes);
    const version = (await admin.get(`/societes/${a}/version`)).body as { version: number };
    const r = await clientA
      .requete('post', `/societes/${a}/banque/releve?annee=2026`)
      .set('Content-Type', 'application/pdf')
      .send(pdf);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      operations: [
        {
          d: '02',
          m: '03',
          y: '2026',
          libelle: 'CB BRICOMAT BEAUVAIS',
          montant: 359.88,
          sens: 'D',
          ok: true,
          date: '2026-03-02',
        },
        {
          d: '05',
          m: '03',
          y: '2026',
          libelle: 'VIR SEPA CLIENT EXEMPLE',
          montant: 1200,
          sens: 'C',
          ok: true,
          date: '2026-03-05',
        },
        {
          d: '11',
          m: '03',
          y: '2026',
          libelle: 'PRLV SEPA TELECOM AZUR',
          montant: 48,
          sens: 'D',
          ok: true,
          date: '2026-03-11',
        },
      ],
    });
    // exactement ce que le moteur lit dans les mêmes pages
    expect((r.body as { operations: unknown }).operations).toEqual(
      enJson(parsePdf(await pagesPdf(pdf), 2026)),
    );
    expect((await admin.get(`/societes/${a}/version`)).body).toEqual(version);
    expect(fs.readdirSync(path.join(appli.dossier, 'justificatifs')).length).toBe(
      await appli.prisma.fichier.count(),
    );

    const vide = await clientA
      .requete('post', `/societes/${a}/banque/releve`)
      .set('Content-Type', 'application/pdf')
      .send(pdfSansTexte());
    expect({ statut: vide.status, corps: vide.body }).toEqual({
      statut: 400,
      corps: { error: 'pdf', message: messagesImport.pdfVide },
    });
    const faux = await clientA
      .requete('post', `/societes/${a}/banque/releve`)
      .set('Content-Type', 'application/pdf')
      .send(Buffer.from('date;libelle;montant'));
    expect({ statut: faux.status, corps: faux.body }).toEqual({
      statut: 400,
      corps: {
        error: 'unsupported_type',
        message: 'Le contenu du fichier ne correspond pas à son extension.',
      },
    });
    const abime = await clientA
      .requete('post', `/societes/${a}/banque/releve`)
      .set('Content-Type', 'application/pdf')
      .send(Buffer.from('%PDF-1.4 abîmé'));
    expect(abime.status).toBe(400);
    expect((abime.body as { message: string }).message).toMatch(
      /^Impossible de lire ce PDF \(.+\)\. Essaie le CSV de ta banque\.$/,
    );
  });

  describe('lecture par l’IA', () => {
    it('dit si l’IA est réglée, et avec quel modèle', async () => {
      expect((await clientA.get(`/societes/${a}/ia`).expect(200)).body).toEqual({
        configure: true,
        modele: 'claude-haiku-5-5',
      });
    });

    it('envoie à l’IA le même document et la même consigne que la v1, avoirs en plus', async () => {
      // seule différence voulue dans la consigne : la v2 sait reconnaître un avoir
      const AVOIRS = `, "avoir" si c'est un avoir (note de crédit) reçu d'un fournisseur`;
      const sansAvoirs = (messages: unknown): unknown => {
        const morceaux = JSON.stringify(messages).split(JSON.stringify(AVOIRS).slice(1, -1));
        expect(morceaux).toHaveLength(2);
        return JSON.parse(morceaux.join(''));
      };
      await envoyer(admin, 'main', [
        {
          op: 'regler',
          reglage: 'societe',
          donnees: { nom: 'Société Principale Exemple', siret: SIRET },
        },
        ...Array.from(
          { length: 200 },
          (_, i): { op: 'remplacer'; collection: 'banque'; id: string; donnees: object } => ({
            op: 'remplacer',
            collection: 'banque',
            id: `b${String(i).padStart(3, '0')}`,
            donnees: {
              date: `2026-${String(1 + (i % 9)).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`,
              libelle:
                i % 7 === 0
                  ? 'UN LIBELLE DE BANQUE TRES LONG QUI DEPASSE LARGEMENT LES CINQUANTE CARACTERES'
                  : `PAIEMENT ${i}`,
              montant: i % 5 === 0 ? 100 + i : i % 11 === 0 ? String(-(10 + i / 4)) : -(10 + i / 4),
              ...(i % 13 === 0 ? { justif: { id: 'x'.repeat(32) + '.pdf', name: 'x.pdf' } } : {}),
            },
          }),
        ),
      ]);
      const d = await dossier(admin, 'main');
      const fichiers = [
        await deposer(admin, 'main', 'doc.pdf', facturePdf(FACTURE), 'application/pdf'),
        await deposer(admin, 'main', 'photo.png', TICKET, 'image/png'),
        await deposer(
          admin,
          'main',
          'photo.webp',
          Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')]),
          'image/webp',
        ),
      ];
      const scenarios: Scenario[] = [{}, { convertEchoue: () => true }];
      for (const fichier of fichiers) {
        for (const scenario of scenarios) {
          // la v1, avec le même fichier, le même dossier et les mêmes faux programmes
          const ancienne = fauxAnthropic(() => ({ texte: BONNE_REPONSE('b003') }));
          const v1 = chargerV1<{
            aiRead: (id: string, st: object) => Promise<Record<string, unknown>>;
          }>(['AI_KEY', 'AI_MODEL', 'CAT_KEYS', 'aiRead'], {
            process: {
              env: {
                ANTHROPIC_API_KEY: 'cle-inventee-pour-les-tests',
                ANTHROPIC_BASE: 'https://api.anthropic.com',
              },
            },
            fetch: ancienne.recuperer,
            AbortSignal,
            fs,
            os,
            path,
            run: fauxProgrammes(scenario).lancer,
            UPLOADS: path.join(appli.dossier, 'justificatifs'),
            MIME: {
              '.png': 'image/png',
              '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg',
              '.webp': 'image/webp',
              '.pdf': 'application/pdf',
            },
            stores: {},
          });
          const st = {
            db: {
              config: { societe: d.cfg },
              banque: Object.fromEntries(d.banque.map(({ id, ...x }) => [id, x])),
            },
          };
          const attendu = await v1.aiRead(fichier.id, st);

          const nouvelle = fauxAnthropic(() => ({ texte: BONNE_REPONSE('b003') }));
          appli.reseau.recuperer = nouvelle.recuperer;
          lecture.lancer = fauxProgrammes(scenario).lancer;
          const r = await admin.post('/societes/main/ia/lire', { fileId: fichier.id }).expect(200);

          const [avant, apres] = [ancienne.appels[0] as AppelIa, nouvelle.appels[0] as AppelIa];
          expect(sansAvoirs(apres.corps.messages), fichier.nom).toEqual(avant.corps.messages);
          expect(apres.corps.model).toBe(avant.corps.model);
          expect(apres.url).toBe('https://api.anthropic.com/v1/messages');
          expect(avant.url).toBe(apres.url);
          // la même clé part, mais dans l'en-tête que le kit officiel utilise aujourd'hui
          expect(avant.entetes['x-api-key']).toBe('cle-inventee-pour-les-tests');
          expect(apres.entetes.authorization).toBe('Bearer cle-inventee-pour-les-tests');
          expect(apres.entetes['x-api-key']).toBeUndefined();
          // seule différence voulue : plus de place pour la réponse
          expect(avant.corps.max_tokens).toBe(600);
          expect(apres.corps.max_tokens).toBe(JETONS_MAX);
          expect(Object.keys(apres.corps).sort()).toEqual(['max_tokens', 'messages', 'model']);
          // même réponse rendue
          expect(r.body).toEqual(enJson(attendu));
        }
      }
      // la consigne : les 120 paiements sans justificatif les plus récents, libellés coupés à 50 caractères
      const pays = paiementsIa(d.banque);
      expect(pays).toHaveLength(120);
      expect(pays.every((l) => /^b\d{3} \| 2026-\d\d-\d\d \| .{1,50} \| \d+\.\d\d$/.test(l))).toBe(
        true,
      );
      const consigne = consigneIa(d.cfg, pays, ACTIVITE_PRINCIPALE);
      expect(consigne).toContain(
        `la société française Société Principale Exemple (SIRET ${SIRET}), qui importe et revend des sprinklers.`,
      );
      expect(consigne).toContain(CAT_KEYS);
    });

    it('pour une autre société, la consigne ne parle pas de l’activité de la société principale', async () => {
      const ia = fauxAnthropic(() => ({ texte: BONNE_REPONSE(null) }));
      appli.reseau.recuperer = ia.recuperer;
      const fichier = await deposer(
        clientA,
        a,
        'pour ia.pdf',
        facturePdf(FACTURE),
        'application/pdf',
      );
      await clientA.post(`/societes/${a}/ia/lire`, { fileId: fichier.id }).expect(200);
      const texte = (ia.appels[0] as AppelIa).corps.messages[0]?.content[1]?.text ?? '';
      expect(texte).toContain(
        `la société française Atelier Exemple (SIRET ${SIRET}).\nVoici ses paiements`,
      );
      expect(texte).not.toContain('sprinklers');
      // seuls les paiements de cette société sont montrés à l'IA
      expect(texte).not.toContain('b003');
    });

    it('rend ce que l’IA a lu ; un paiement inventé par l’IA est écarté', async () => {
      const fichier = await deposer(clientA, a, 'ia.pdf', facturePdf(FACTURE), 'application/pdf');
      appli.reseau.recuperer = fauxAnthropic(() => ({
        texte: BONNE_REPONSE('paiement-inconnu'),
      })).recuperer;
      expect(
        (await clientA.post(`/societes/${a}/ia/lire`, { fileId: fichier.id }).expect(200)).body,
      ).toEqual({
        fournisseur: 'Bricomat',
        numero: 'T-004512',
        date: '2026-03-02',
        ht: 299.9,
        tva: 59.98,
        ttc: 359.88,
        sens: 'achat',
        categorie: 'fourn',
        paiement_id: null,
        confiance: 'haute',
        usage: { input_tokens: 1500, output_tokens: 90 },
      });
      // rien n'est enregistré par cette route
      expect((await dossier(admin, a)).pieces.some((p) => p.fileId === fichier.id)).toBe(false);
    });

    it('les pannes donnent les messages de la v1', async () => {
      const fichier = await deposer(
        clientA,
        a,
        'pannes.pdf',
        facturePdf(FACTURE),
        'application/pdf',
      );
      const erreur = (type: string, message: string): object => ({
        type: 'error',
        error: { type, message },
      });
      const cas: [string, ReponseIaFausse | Error, number, object][] = [
        [
          'clé refusée',
          { status: 401, corps: erreur('authentication_error', 'invalid x-api-key') },
          502,
          { error: 'ia', message: 'Clé ANTHROPIC_API_KEY refusée' },
        ],
        [
          'crédit épuisé',
          {
            status: 400,
            corps: erreur(
              'invalid_request_error',
              'Your credit balance is too low to access the Anthropic API.',
            ),
          },
          502,
          { error: 'ia', message: 'Crédit épuisé sur ton compte Anthropic' },
        ],
        [
          'crédit épuisé (402)',
          { status: 402, corps: erreur('billing_error', 'Payment required') },
          502,
          { error: 'ia', message: 'Crédit épuisé sur ton compte Anthropic' },
        ],
        [
          'demande refusée',
          { status: 400, corps: erreur('invalid_request_error', 'messages: image trop grande') },
          502,
          { error: 'ia', message: 'IA : messages: image trop grande' },
        ],
        [
          'modèle inconnu',
          { status: 404, corps: erreur('not_found_error', 'model: claude-xyz') },
          502,
          { error: 'ia', message: 'IA : model: claude-xyz' },
        ],
        [
          'réponse sans JSON',
          { texte: 'Je ne peux pas lire ce document.' },
          502,
          { error: 'ia', message: "réponse de l'IA illisible" },
        ],
        [
          'JSON abîmé',
          { texte: '{"ttc": 12,' + ' "tva": }' },
          502,
          { error: 'ia', message: "réponse de l'IA illisible" },
        ],
        [
          'réponse coupée',
          { texte: '{"fournisseur":"Brico', arret: 'max_tokens' },
          502,
          { error: 'ia', message: "réponse de l'IA coupée avant la fin" },
        ],
        [
          'refus',
          { texte: '', arret: 'refusal' },
          502,
          { error: 'ia', message: "l'IA n'a pas voulu lire ce document" },
        ],
      ];
      for (const [nom, reponse, statut, corps] of cas) {
        const ia = fauxAnthropic(() => reponse);
        appli.reseau.recuperer = ia.recuperer;
        const r = await clientA.post(`/societes/${a}/ia/lire`, { fileId: fichier.id });
        expect({ statut: r.status, corps: r.body }, nom).toEqual({ statut, corps });
        expect(ia.appels.length, nom).toBe(1);
      }
      // Anthropic débordé ou injoignable : une seule nouvelle tentative, puis un message clair
      for (const reponse of [
        { status: 529, corps: erreur('overloaded_error', 'Overloaded') },
        new TypeError('fetch failed'),
      ]) {
        const ia = fauxAnthropic(() => reponse);
        appli.reseau.recuperer = ia.recuperer;
        const r = await clientA.post(`/societes/${a}/ia/lire`, { fileId: fichier.id });
        expect(r.status).toBe(502);
        expect((r.body as { message: string }).message).toBe(
          reponse instanceof Error ? "l'IA ne répond pas, réessaie plus tard" : 'IA : Overloaded',
        );
        expect(ia.appels.length).toBe(2);
      }
    }, 60_000);

    it('les mêmes pannes en v1 : mêmes messages', async () => {
      const fichier = await deposer(
        admin,
        'main',
        'pannes v1.pdf',
        facturePdf(FACTURE),
        'application/pdf',
      );
      const erreur = (type: string, message: string): object => ({
        type: 'error',
        error: { type, message },
      });
      const cas: ReponseIaFausse[] = [
        { status: 401, corps: erreur('authentication_error', 'invalid x-api-key') },
        {
          status: 400,
          corps: erreur(
            'invalid_request_error',
            'Your credit balance is too low to access the Anthropic API.',
          ),
        },
        { status: 400, corps: erreur('invalid_request_error', 'messages: image trop grande') },
        { status: 404, corps: erreur('not_found_error', 'model: claude-xyz') },
        { texte: 'Je ne peux pas lire ce document.' },
      ];
      for (const reponse of cas) {
        const v1 = chargerV1<{ aiRead: (id: string, st: object) => Promise<unknown> }>(
          ['AI_KEY', 'AI_MODEL', 'CAT_KEYS', 'aiRead'],
          {
            process: { env: { ANTHROPIC_API_KEY: 'cle' } },
            fetch: fauxAnthropic(() => reponse).recuperer,
            AbortSignal,
            fs,
            os,
            path,
            run: fauxProgrammes().lancer,
            UPLOADS: path.join(appli.dossier, 'justificatifs'),
            MIME: {},
            stores: {},
          },
        );
        const ancien = await v1.aiRead(fichier.id, { db: { config: {}, banque: {} } }).then(
          () => 'réussi',
          (e: Error) => e.message,
        );
        appli.reseau.recuperer = fauxAnthropic(() => reponse).recuperer;
        const r = await admin.post('/societes/main/ia/lire', { fileId: fichier.id });
        expect((r.body as { message: string }).message).toBe(ancien);
      }
    });

    it('refuse un identifiant de fichier invalide, et le fichier d’une autre société', async () => {
      const ia = fauxAnthropic(() => ({ texte: BONNE_REPONSE(null) }));
      appli.reseau.recuperer = ia.recuperer;
      for (const corps of [
        {},
        { fileId: '../../etc/passwd' },
        { fileId: 12 },
        { fileId: 'a'.repeat(32) },
      ]) {
        const r = await clientA.post(`/societes/${a}/ia/lire`, corps);
        expect({ statut: r.status, corps: r.body }).toEqual({
          statut: 400,
          corps: { error: 'invalid', message: 'Fichier invalide' },
        });
      }
      const chezB = await deposer(
        clientB,
        b,
        'secret de B.pdf',
        facturePdf(FACTURE),
        'application/pdf',
      );
      const r = await clientA.post(`/societes/${a}/ia/lire`, { fileId: chezB.id });
      expect({ statut: r.status, corps: r.body }).toEqual({
        statut: 502,
        corps: { error: 'ia', message: 'fichier introuvable' },
      });
      // même réponse que pour un fichier qui n'existe pas, et rien n'est parti chez Anthropic
      const inconnu = await clientA.post(`/societes/${a}/ia/lire`, {
        fileId: 'f'.repeat(32) + '.pdf',
      });
      expect(inconnu.body).toEqual(r.body);
      expect(ia.appels).toHaveLength(0);
    });

    it('un type que l’IA ne lit pas est refusé avant tout appel payant', async () => {
      const ia = fauxAnthropic(() => ({ texte: BONNE_REPONSE(null) }));
      appli.reseau.recuperer = ia.recuperer;
      lecture.lancer = fauxProgrammes({ convertEchoue: () => true }).lancer;
      const xml = await deposer(clientA, a, 'facture ia.xml', XML_UBL, 'text/xml');
      expect((await clientA.post(`/societes/${a}/ia/lire`, { fileId: xml.id })).body).toEqual({
        error: 'ia',
        message: "l'IA ne lit que les PDF et les photos",
      });
      const heic = await deposer(
        clientA,
        a,
        'photo.heic',
        Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(4)]),
        'image/heic',
      );
      expect((await clientA.post(`/societes/${a}/ia/lire`, { fileId: heic.id })).body).toEqual({
        error: 'ia',
        message: 'photo HEIC illisible sur ce serveur',
      });
      expect(ia.appels).toHaveLength(0);
    });
  });

  describe('accès', () => {
    it('un client ne peut rien lire ni faire lire dans une autre société', async () => {
      const chezB = await deposer(clientB, b, 'chez B.pdf', facturePdf(FACTURE), 'application/pdf');
      const ia = fauxAnthropic(() => ({ texte: BONNE_REPONSE(null) }));
      appli.reseau.recuperer = ia.recuperer;
      const outils = fauxProgrammes({ texte: () => TEXTE_TICKET });
      lecture.lancer = outils.lancer;
      const avant = await dossier(admin, b);

      // les routes de la société B lui sont fermées
      const refus = { error: 'forbidden', message: "Tu n'as pas accès à cette société" };
      for (const [methode, chemin, corps] of [
        ['get', `/societes/${b}/ia`, undefined],
        ['post', `/societes/${b}/ia/lire`, { fileId: chezB.id }],
        ['get', `/societes/${b}/ocr/${chezB.id}`, undefined],
        ['post', `/societes/${b}/justificatifs`, { fichier: chezB }],
        ['post', `/societes/${b}/lecture`, { fichier: chezB }],
        ['post', `/societes/${b}/justificatifs/relire-anciens`, undefined],
        ['post', `/societes/${b}/justificatifs/p1/relire`, undefined],
        ['post', `/societes/${b}/banque/releve`, undefined],
      ] as const) {
        const r = methode === 'get' ? await clientA.get(chemin) : await clientA.post(chemin, corps);
        expect({ chemin, statut: r.status, corps: r.body }).toEqual({
          chemin,
          statut: 403,
          corps: refus,
        });
      }
      // et depuis sa propre société, le fichier de B est « introuvable »
      const ocr = await clientA.get(`/societes/${a}/ocr/${chezB.id}`);
      expect({ statut: ocr.status, corps: ocr.body }).toEqual({
        statut: 404,
        corps: { error: 'not_found', message: 'Fichier introuvable' },
      });
      const depot = await clientA.post(`/societes/${a}/justificatifs`, { fichier: chezB });
      expect({ statut: depot.status, corps: depot.body }).toEqual({
        statut: 404,
        corps: { error: 'not_found', message: 'Fichier introuvable' },
      });
      expect((await dossier(admin, a)).pieces.some((p) => p.fileId === chezB.id)).toBe(false);
      const lu = await clientA.post(`/societes/${a}/lecture`, { fichier: chezB });
      expect({ statut: lu.status, corps: lu.body }).toEqual({
        statut: 404,
        corps: { error: 'not_found', message: 'Fichier introuvable' },
      });

      expect(await dossier(admin, b)).toEqual(avant);
      expect(ia.appels).toHaveLength(0);
      expect(outils.appels).toHaveLength(0);
    });

    it('sans connexion : rien ; en lecture seule : on consulte, on ne dépose pas', async () => {
      const fichier = await deposer(
        clientA,
        a,
        'lecture seule.pdf',
        facturePdf(FACTURE),
        'application/pdf',
      );
      const anonyme = appli.visiteur();
      for (const r of [
        await anonyme.get(`/societes/${a}/ia`),
        await anonyme.get(`/societes/${a}/ocr/${fichier.id}`),
        await anonyme.post(`/societes/${a}/ia/lire`, { fileId: fichier.id }),
        await anonyme.post(`/societes/${a}/justificatifs`, { fichier }),
        await anonyme.post(`/societes/${a}/lecture`, { fichier }),
        await anonyme.post(`/societes/${a}/banque/releve`),
      ]) {
        expect({ statut: r.status, corps: r.body }).toEqual({
          statut: 401,
          corps: { error: 'login' },
        });
      }
      expect((await lecteurA.get(`/societes/${a}/ia`)).status).toBe(200);
      const lectureSeule = { error: 'read_only', message: 'Accès en lecture seule' };
      for (const r of [
        await lecteurA.post(`/societes/${a}/ia/lire`, { fileId: fichier.id }),
        await lecteurA.post(`/societes/${a}/justificatifs`, { fichier }),
        await lecteurA.post(`/societes/${a}/lecture`, { fichier }),
        await lecteurA.post(`/societes/${a}/justificatifs/relire-anciens`),
        await lecteurA.post(`/societes/${a}/justificatifs/p1/relire`),
        await lecteurA.post(`/societes/${a}/banque/releve`),
      ]) {
        expect({ statut: r.status, corps: r.body }).toEqual({ statut: 403, corps: lectureSeule });
      }
    });

    it('sans l’en-tête anti-CSRF, aucune lecture n’est lancée', async () => {
      const fichier = await deposer(clientA, a, 'csrf.pdf', facturePdf(FACTURE), 'application/pdf');
      const r = await clientA
        .requete('post', `/societes/${a}/justificatifs`)
        .unset('X-Compta')
        .send({ fichier });
      expect({ statut: r.status, corps: r.body }).toEqual({
        statut: 403,
        corps: { error: 'forbidden' },
      });
    });
  });
});

describe('sans clé d’IA', () => {
  let appli: Appli;
  let admin: Visiteur;

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('l’IA est dite non réglée, et la lecture classique marche sans elle', async () => {
    expect((await admin.get('/societes/main/ia').expect(200)).body).toEqual({
      configure: false,
      modele: 'claude-haiku-5-5',
    });
    const depose = (
      await admin.deposer('main', 'sans ia.pdf', pdfSansTexte(), 'application/pdf').expect(200)
    ).body as { id: string };
    const r = await admin.post('/societes/main/ia/lire', { fileId: depose.id });
    expect({ statut: r.status, corps: r.body }).toEqual({
      statut: 501,
      corps: { error: 'no_key', message: 'IA non configurée' },
    });

    appli.app.get(LectureService).lancer = fauxProgrammes({ pdftoppm: absent() }).lancer;
    const lu = (
      await admin
        .post('/societes/main/justificatifs', {
          fichier: { id: depose.id, nom: 'sans ia.pdf', type: 'application/pdf' },
        })
        .expect(200)
    ).body as { id: string; lue: boolean };
    expect(lu.lue).toBe(false);
    const d = (await admin.get('/societes/main/dossier')).body as Dossier;
    expect(d.pieces.find((p) => p.id === lu.id)).toMatchObject({
      status: 'a_saisir',
      err: "La lecture des photos n'est pas installée sur le serveur : tape le montant",
    });
  });
});
