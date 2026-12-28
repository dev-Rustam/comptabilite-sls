import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSP_FICHIER, contenuConforme, extension } from '../src/fichiers/signatures';
import { CII_COMPLETE, UBL_COMPLETE } from '../../../packages/engine/test/factures-completes';
import { analyserPdf } from '../src/lecture/pdf';
import { Appli, type Visiteur } from './appli';
import { chargerV1 } from './v1-serveur';

const octets = (...o: (number | string)[]): Buffer =>
  Buffer.concat(
    o.map((x) => (typeof x === 'number' ? Buffer.from([x]) : Buffer.from(x, 'latin1'))),
  );

/** Un début de fichier valable pour chaque extension acceptée. */
const EXEMPLES: Record<string, Buffer> = {
  '.pdf': octets('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n'),
  '.png': octets(0x89, 'PNG\r\n', 0x1a, '\n', 'suite'),
  '.jpg': octets(0xff, 0xd8, 0xff, 0xe0, 'JFIF'),
  '.jpeg': octets(0xff, 0xd8, 0xff, 0xe1, 'Exif'),
  '.gif': octets('GIF89a', 1, 0, 1, 0),
  '.webp': octets('RIFF', 4, 0, 0, 0, 'WEBPVP8 '),
  '.heic': octets(0, 0, 0, 0x18, 'ftypheic', 0, 0, 0, 0),
  '.heif': octets(0, 0, 0, 0x18, 'ftypmif1', 0, 0, 0, 0),
  '.xml': Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<Invoice>é</Invoice>', 'utf8'),
  '.docx': octets('PK', 3, 4, 'contenu'),
  '.xlsx': octets('PK', 3, 4, 'contenu'),
  '.doc': octets(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1),
  '.xls': octets(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1),
};

describe('contrôle du contenu (comme la v1)', () => {
  const v1 = chargerV1<{ contentOk: (ext: string, b: Buffer) => boolean }>(
    ['MIME', 'ATTACH', 'contentOk'],
    {},
  );

  it('donne la même réponse que la v1 pour chaque extension et chaque contenu', () => {
    const contenus = [
      ...Object.values(EXEMPLES),
      Buffer.alloc(0),
      Buffer.from('<html><script>alert(1)</script></html>'),
      Buffer.from('\ufeff  <Invoice/>', 'utf8'),
      Buffer.from('  \n <a/>'),
      Buffer.from('pas du xml <'),
      octets('x'.repeat(1019), '%PDF-'),
      octets('x'.repeat(1020), '%PDF-'),
      octets('RIFF', 4, 0, 0, 0, 'WAVEfmt '),
      octets(0x89, 'PNX'),
      octets('GIF7'),
      octets(0xff),
      octets('P'),
    ];
    const extensions = [...Object.keys(EXEMPLES), '', '.exe', '.html', '.svg', '.zip', '.PDF'];
    for (const ext of extensions) {
      for (const [i, c] of contenus.entries()) {
        expect(contenuConforme(ext, c), `${ext} contenu ${i}`).toBe(v1.contentOk(ext, c));
      }
    }
    for (const [ext, c] of Object.entries(EXEMPLES))
      expect(contenuConforme(ext, c), ext).toBe(true);
  });

  it('lit l’extension d’un nom de fichier', () => {
    expect(extension('Facture Mars.PDF')).toBe('.pdf');
    expect(extension('photo.reçu.JPeG')).toBe('.jpeg');
    expect(extension('archive.tar.gz')).toBe('.gz');
    expect(extension('sans-extension')).toBe('');
    expect(extension('.pdf')).toBe('');
    expect(extension('fichier.')).toBe('');
    expect(extension('dossier.pdf/fichier')).toBe('');
    expect(extension('nom.trop-long')).toBe('');
    expect(extension('nom.p df')).toBe('');
  });
});

describe('fichiers déposés', () => {
  let appli: Appli;
  let admin: Visiteur;
  let a = '';
  let b = '';
  let clientA: Visiteur;
  let clientB: Visiteur;
  let comptable: Visiteur;

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    a = (await admin.post('/societes', { nom: 'Société A' })).body.id as string;
    b = (await admin.post('/societes', { nom: 'Société B' })).body.id as string;
    const compte = async (
      login: string,
      role: string,
      societes: string[],
      lecture = false,
    ): Promise<Visiteur> => {
      await admin
        .post('/comptes', {
          login,
          nom: login,
          role,
          societes,
          lecture,
          password: 'un-bon-mot-de-passe-42',
        })
        .expect(200);
      return appli.visiteur().connecter(login, 'un-bon-mot-de-passe-42');
    };
    clientA = await compte('client-a@exemple.test', 'client', [a]);
    clientB = await compte('client-b@exemple.test', 'client', [b]);
    comptable = await compte('comptable@exemple.test', 'comptable', [a], true);
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('un fichier déposé est rangé hors du site, rattaché à sa société, et se relit à l’identique', async () => {
    const contenu = EXEMPLES['.pdf'] as Buffer;
    const r = await clientA
      .deposer(a, 'Facture été 2026.pdf', contenu, 'application/pdf')
      .expect(200);
    expect(r.body).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{32}\.pdf$/),
      url: `/fichiers/${r.body.id}`,
      sizeBytes: contenu.length,
    });
    const id = r.body.id as string;

    const fiche = await appli.prisma.fichier.findUniqueOrThrow({ where: { id } });
    expect(fiche).toMatchObject({
      societeId: a,
      mime: 'application/pdf',
      taille: contenu.length,
      empreinte: createHash('sha256').update(contenu).digest('hex'),
      deposePar: 'client-a@exemple.test',
    });
    // sur disque : dans le dossier des données, lisible par le seul serveur
    const chemin = join(appli.dossier, 'justificatifs', id);
    expect(readFileSync(chemin).equals(contenu)).toBe(true);
    expect(statSync(chemin).mode & 0o777).toBe(0o600);

    const lu = await clientA.telecharger(id).expect(200);
    expect((lu.body as Buffer).equals(contenu)).toBe(true);
    expect(lu.headers['content-type']).toBe('application/pdf');
    expect(lu.headers['content-length']).toBe(String(contenu.length));
    expect(lu.headers['content-disposition']).toBe('inline');
    expect(lu.headers['cache-control']).toBe('private, max-age=86400');
    expect(lu.headers['x-content-type-options']).toBe('nosniff');
    // un PDF s'affiche dans la visionneuse du navigateur : pas de bac à sable, comme en v1
    expect(lu.headers['content-security-policy']).toBeUndefined();
  });

  it('chaque type accepté est servi avec le bon type, en bac à sable, Word et Excel en téléchargement', async () => {
    const attendus: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.heic': 'image/heic',
      '.heif': 'image/heic',
      '.xml': 'text/plain; charset=utf-8',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.doc': 'application/msword',
      '.xls': 'application/vnd.ms-excel',
    };
    for (const [ext, type] of Object.entries(attendus)) {
      const contenu = EXEMPLES[ext] as Buffer;
      // le type annoncé par le navigateur ne compte pas : seule l'extension décide
      const r = await clientA.deposer(a, `Document${ext.toUpperCase()}`, contenu, 'text/html');
      expect(r.status, ext).toBe(200);
      expect(r.body.id, ext).toMatch(new RegExp(`^[a-f0-9]{32}\\${ext}$`));
      const lu = await clientA.telecharger(r.body.id as string);
      expect(lu.status, ext).toBe(200);
      expect((lu.body as Buffer).equals(contenu), ext).toBe(true);
      expect(lu.headers['content-type'], ext).toBe(type);
      expect(lu.headers['content-security-policy'], ext).toBe(CSP_FICHIER);
      expect(lu.headers['x-content-type-options'], ext).toBe('nosniff');
      const telechargement = ['.docx', '.xlsx', '.doc', '.xls'].includes(ext);
      expect(lu.headers['content-disposition'], ext).toBe(telechargement ? 'attachment' : 'inline');
    }
    expect(CSP_FICHIER).toContain('sandbox');
  });

  it('refuse un type non accepté ou un contenu qui ne correspond pas à l’extension', async () => {
    const avant = await appli.prisma.fichier.count();
    const sur = readdirSync(join(appli.dossier, 'justificatifs')).length;
    const type = {
      error: 'unsupported_type',
      message: 'Seuls les PDF, les images et les factures électroniques XML sont acceptés.',
    };
    const contenu = {
      error: 'unsupported_type',
      message: 'Le contenu du fichier ne correspond pas à son extension.',
    };
    const cas: [string, Buffer | string, object][] = [
      ['virus.exe', 'MZ', type],
      ['page.html', '<html></html>', type],
      ['image.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>', type],
      ['sans-extension', EXEMPLES['.pdf'] as Buffer, type],
      ['facture.pdf.exe', EXEMPLES['.pdf'] as Buffer, type],
      ['.pdf', EXEMPLES['.pdf'] as Buffer, type],
      ['faux.pdf', '<html><script>alert(1)</script></html>', contenu],
      ['faux.png', EXEMPLES['.jpg'] as Buffer, contenu],
      ['faux.jpg', EXEMPLES['.png'] as Buffer, contenu],
      ['faux.xml', 'pas du xml', contenu],
      ['faux.docx', EXEMPLES['.doc'] as Buffer, contenu],
      ['vide.pdf', Buffer.alloc(0), contenu],
    ];
    for (const [nom, c, attendu] of cas) {
      const r = await clientA.deposer(a, nom, c);
      expect(r.status, nom).toBe(400);
      expect(r.body, nom).toEqual(attendu);
    }
    // sans nom du tout
    const sansNom = await clientA
      .requete('post', `/societes/${a}/fichiers`)
      .set('Content-Type', 'application/pdf')
      .send(EXEMPLES['.pdf']);
    expect(sansNom.status).toBe(400);
    expect(sansNom.body).toEqual(type);
    // rien n'a été gardé
    expect(await appli.prisma.fichier.count()).toBe(avant);
    expect(readdirSync(join(appli.dossier, 'justificatifs')).length).toBe(sur);
  });

  it('un fichier annoncé comme du JSON est quand même pris comme un fichier', async () => {
    const xml = EXEMPLES['.xml'] as Buffer;
    // (envoyé en texte : l'outil de test réécrirait des octets annoncés comme du JSON)
    const r = await clientA
      .requete('post', `/societes/${a}/fichiers`)
      .set('X-Filename', 'facture.xml')
      .set('Content-Type', 'application/json')
      .send(xml.toString('utf8'));
    expect(r.body).toMatchObject({ sizeBytes: xml.length });
    expect(r.status).toBe(200);
    const lu = await clientA.telecharger(r.body.id as string).expect(200);
    expect((lu.body as Buffer).equals(xml)).toBe(true);
    // et du vrai JSON envoyé là n'est pas un fichier accepté
    const json = await clientA
      .requete('post', `/societes/${a}/fichiers`)
      .set('X-Filename', 'donnees.json')
      .send({ a: 1 });
    expect(json.status).toBe(400);
    expect(json.body.error).toBe('unsupported_type');
  });

  it('refuse un fichier de plus de 20 Mo', async () => {
    const limite = 20 * 1024 * 1024;
    const juste = Buffer.concat([
      EXEMPLES['.pdf'] as Buffer,
      Buffer.alloc(limite - (EXEMPLES['.pdf'] as Buffer).length, 0x20),
    ]);
    expect(juste.length).toBe(limite);
    const ok = await clientA.deposer(a, 'limite.pdf', juste, 'application/pdf');
    expect(ok.status).toBe(200);
    expect(ok.body.sizeBytes).toBe(limite);
    const trop = await clientA.deposer(
      a,
      'trop.pdf',
      Buffer.concat([juste, Buffer.from(' ')]),
      'application/pdf',
    );
    expect(trop.status).toBe(413);
    expect(trop.body).toEqual({
      error: 'too_large',
      message: 'Fichier trop lourd (20 Mo maximum).',
    });
    expect(
      await appli.prisma.fichier.count({
        where: { id: { endsWith: '.pdf' }, taille: { gt: limite } },
      }),
    ).toBe(0);
  });

  it('une facture électronique s’ouvre en PDF lisible ; le fichier d’origine reste tel quel', async () => {
    for (const xml of [UBL_COMPLETE, CII_COMPLETE]) {
      const id = (await clientA.deposer(a, 'facture.xml', Buffer.from(xml), 'text/xml')).body
        .id as string;
      const r = await clientA.telecharger(id + '/lisible').expect(200);
      expect(r.headers).toMatchObject({
        'content-type': 'application/pdf',
        'cache-control': 'private, max-age=3600',
      });
      expect(r.headers['content-disposition']).toMatch(
        /^inline; filename="Facture Quincaillerie Dupre _ Fils FA-2026-118\.pdf"/,
      );
      expect(r.headers['content-security-policy']).toBeUndefined();
      const lu = await analyserPdf(r.body as Buffer, 3, false);
      const texte = (lu.pages ?? [])
        .flat()
        .map((x) => x.str)
        .join(' ');
      for (const t of ['FA-2026-118', 'Vis 5 × 50', '0,50 €', 'Autoliquidation', '296,00 €'])
        expect(texte, t).toContain(t);

      const origine = await clientA.telecharger(id).expect(200);
      expect(origine.headers['content-type']).toBe('text/plain; charset=utf-8');
      expect((origine.body as Buffer).toString('utf8')).toBe(xml);
    }
  });

  it('un autre fichier demandé en version lisible est servi tel quel', async () => {
    const autres: [string, Buffer][] = [
      ['autre.xml', Buffer.from('<?xml version="1.0"?><note><script>alert(1)</script></note>')],
      ['emboite.xml', Buffer.from('<Invoice>' + '<a>'.repeat(100_000))],
      ['vrai.pdf', EXEMPLES['.pdf'] as Buffer],
    ];
    for (const [nom, contenu] of autres) {
      const id = (await clientA.deposer(a, nom, contenu, 'application/octet-stream')).body
        .id as string;
      const [lisible, direct] = await Promise.all([
        clientA.telecharger(id + '/lisible').expect(200),
        clientA.telecharger(id).expect(200),
      ]);
      expect((lisible.body as Buffer).equals(contenu), nom).toBe(true);
      expect((direct.body as Buffer).equals(contenu), nom).toBe(true);
      for (const e of ['content-type', 'content-disposition', 'content-security-policy'])
        expect(lisible.headers[e], `${nom} ${e}`).toBe(direct.headers[e]);
    }
  });

  describe('accès', () => {
    let fichierA = '';
    let fichierB = '';

    beforeAll(async () => {
      fichierA = (await clientA.deposer(a, 'a.png', EXEMPLES['.png'] as Buffer).expect(200)).body
        .id as string;
      fichierB = (await clientB.deposer(b, 'b.png', EXEMPLES['.png'] as Buffer).expect(200)).body
        .id as string;
    });

    it('un client ne lit jamais un fichier d’une autre société', async () => {
      const refus = await clientB.telecharger(fichierA);
      expect(refus.status).toBe(404);
      expect(JSON.parse((refus.body as Buffer).toString('utf8'))).toEqual({
        error: 'not_found',
        message: 'Fichier introuvable',
      });
      // la réponse est exactement celle d'un fichier qui n'existe pas
      const inconnu = await clientB.telecharger('0123456789abcdef0123456789abcdef.png');
      expect(inconnu.status).toBe(404);
      expect((inconnu.body as Buffer).equals(refus.body as Buffer)).toBe(true);
      expect((await clientA.telecharger(fichierB)).status).toBe(404);
      // chacun lit les siens
      expect((await clientA.telecharger(fichierA)).status).toBe(200);
      expect((await clientB.telecharger(fichierB)).status).toBe(200);
    });

    it('la version lisible suit les mêmes droits que le fichier', async () => {
      const id = (await clientA.deposer(a, 'facture.xml', Buffer.from(UBL_COMPLETE), 'text/xml'))
        .body.id as string;
      const refus = await clientB.telecharger(id + '/lisible');
      expect(refus.status).toBe(404);
      const inconnu = await clientB.telecharger('0123456789abcdef0123456789abcdef.xml/lisible');
      expect((refus.body as Buffer).equals(inconnu.body as Buffer)).toBe(true);
      expect((await appli.visiteur().telecharger(id + '/lisible')).status).toBe(401);
      // en lecture seule, on lit
      expect((await comptable.telecharger(id + '/lisible')).status).toBe(200);
    });

    it('un client ne dépose pas dans une autre société', async () => {
      const avant = await appli.prisma.fichier.count({ where: { societeId: b } });
      const r = await clientA.deposer(b, 'intrus.png', EXEMPLES['.png'] as Buffer);
      expect(r.status).toBe(403);
      expect(await appli.prisma.fichier.count({ where: { societeId: b } })).toBe(avant);
      // ni dans une société qui n'existe pas (même réponse)
      const inconnue = await clientA.deposer(
        'abcdef012345',
        'intrus.png',
        EXEMPLES['.png'] as Buffer,
      );
      expect(inconnue.status).toBe(403);
      expect(inconnue.body).toEqual(r.body);
    });

    it('sans connexion : ni dépôt ni lecture', async () => {
      const anonyme = appli.visiteur();
      expect((await anonyme.deposer(a, 'x.png', EXEMPLES['.png'] as Buffer)).status).toBe(401);
      expect((await anonyme.telecharger(fichierA)).status).toBe(401);
      // un gros envoi sans connexion est refusé sans être lu
      const gros = await anonyme.deposer(
        a,
        'gros.pdf',
        Buffer.alloc(3 * 1024 * 1024, 0x25),
        'application/pdf',
      );
      expect(gros.status).toBe(401);
    });

    it('un dépôt sans l’en-tête anti-CSRF est refusé', async () => {
      const r = await clientA.get(`/societes/${a}/fichiers`).set('X-Filename', 'x.png');
      expect(r.status).toBe(404);
      const sans = await appli
        .visiteur()
        .requete('get', '/moi')
        .set('Authorization', `Bearer ${clientA.jeton}`);
      expect(sans.status).toBe(200);
      const depot = await (
        await import('supertest')
      )
        .default(appli.app.getHttpServer())
        .post(`/societes/${a}/fichiers`)
        .set('Authorization', `Bearer ${clientA.jeton}`)
        .set('X-Filename', 'x.png')
        .set('Content-Type', 'image/png')
        .send(EXEMPLES['.png']);
      expect(depot.status).toBe(403);
      expect(depot.body).toEqual({ error: 'forbidden' });
    });

    it('un compte en lecture seule lit les fichiers mais n’en dépose pas', async () => {
      expect((await comptable.telecharger(fichierA)).status).toBe(200);
      const r = await comptable.deposer(a, 'x.png', EXEMPLES['.png'] as Buffer);
      expect(r.status).toBe(403);
      expect(r.body).toEqual({ error: 'read_only', message: 'Accès en lecture seule' });
      expect((await comptable.telecharger(fichierB)).status).toBe(404);
    });

    it('un super administrateur lit tous les fichiers', async () => {
      expect((await admin.telecharger(fichierA)).status).toBe(200);
      expect((await admin.telecharger(fichierB)).status).toBe(200);
    });

    it('l’accès suit tout de suite les droits du compte', async () => {
      await admin
        .post('/comptes', {
          login: 'client-b@exemple.test',
          nom: 'client-b',
          role: 'client',
          societes: [a, b],
          lecture: false,
        })
        .expect(200);
      // la société A a un comptable : son nouveau client ouvre seulement ce que ses écrans montrent
      expect((await clientB.telecharger(fichierA)).status).toBe(404);
      const { id } = await appli.prisma.utilisateur.findUniqueOrThrow({
        where: { identifiant: 'client-b@exemple.test' },
      });
      await admin.put(`/administration/societes/${a}/acces/${id}`, { droits: null }).expect(200);
      expect((await clientB.telecharger(fichierA)).status).toBe(200);
      await admin
        .post('/comptes', {
          login: 'client-b@exemple.test',
          nom: 'client-b',
          role: 'client',
          societes: [b],
          lecture: false,
        })
        .expect(200);
      expect((await clientB.telecharger(fichierA)).status).toBe(404);
    });

    it('un identifiant mal formé ou un fichier disparu du disque : introuvable', async () => {
      for (const id of [
        '..%2F..%2Fetc%2Fpasswd',
        'abc.png',
        `${'a'.repeat(32)}.PNG`,
        `${'a'.repeat(32)}.png%00`,
        `${'g'.repeat(32)}.png`,
      ]) {
        expect((await admin.telecharger(id)).status, id).toBe(404);
      }
      const id = (await clientA.deposer(a, 'perdu.png', EXEMPLES['.png'] as Buffer).expect(200))
        .body.id as string;
      unlinkSync(join(appli.dossier, 'justificatifs', id));
      expect(existsSync(join(appli.dossier, 'justificatifs', id))).toBe(false);
      expect((await clientA.telecharger(id)).status).toBe(404);
    });
  });
});
