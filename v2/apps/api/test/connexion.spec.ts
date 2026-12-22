import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Adresses } from '../src/commun/adresses';
import { CSP_API, ENTETES_SECURITE } from '../src/commun/entetes';
import { AdminPrincipal } from '../src/auth/admin-principal.service';
import { depuisV1 } from '../src/securite/mots-de-passe';
import { Appli, MOT_DE_PASSE_ADMIN } from './appli';
import { chargerV1 } from './v1-serveur';

describe('connexion', () => {
  let appli: Appli;

  beforeAll(async () => {
    appli = await Appli.demarrer();
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    await appli.redis.client.flushdb();
  });

  it('au premier démarrage, la société principale et l’administrateur principal existent', async () => {
    expect(await appli.prisma.societe.findUnique({ where: { id: 'main' } })).not.toBeNull();
    const admin = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'admin' },
    });
    expect(admin).toMatchObject({ role: 'SUPERADMIN', principal: true, lecture: false });
    expect(admin.motDePasse).toMatch(/^\$argon2id\$/);
    // le mot de passe n'est écrit nulle part en clair
    expect(JSON.stringify(admin)).not.toContain(MOT_DE_PASSE_ADMIN);
  });

  it('l’administrateur principal se connecte avec le champ identifiant vide, comme en v1', async () => {
    const v = appli.visiteur();
    const r = await v
      .post('/auth/connexion', { identifiant: '  ', motDePasse: MOT_DE_PASSE_ADMIN })
      .expect(200);
    expect(r.body).toMatchObject({ etape: 'ok' });
    expect(r.body.jeton).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(r.body.expire).getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
    v.jeton = r.body.jeton;

    const moi = await v.get('/moi').expect(200);
    expect(moi.body).toMatchObject({
      login: 'admin',
      role: 'superadmin',
      principal: true,
      lecture: false,
    });
    expect(moi.body.societes).toEqual([{ id: 'main', nom: 'Société sans nom', siret: '' }]);

    // la base ne garde que l'empreinte du jeton
    const sessions = await appli.prisma.session.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.jeton).toBe(crypto.createHash('sha256').update(v.jeton).digest('hex'));
    expect(sessions[0]?.ip).toBe(v.ip);
  });

  it('refuse un mauvais mot de passe : même réponse que le compte existe ou non, pause, journal', async () => {
    appli.limites.pauseEchec = 600;
    try {
      const v = appli.visiteur('203.0.113.21');
      const debut = Date.now();
      const inconnu = await v.post('/auth/connexion', {
        identifiant: 'personne@exemple.test',
        motDePasse: 'x',
      });
      expect(Date.now() - debut).toBeGreaterThanOrEqual(590);
      const connu = await v.post('/auth/connexion', {
        identifiant: '',
        motDePasse: 'pas-le-bon-mot-de-passe',
      });
      for (const r of [inconnu, connu]) {
        expect(r.status).toBe(401);
        expect(r.body).toEqual({
          error: 'refus',
          message: 'Identifiant ou mot de passe incorrect.',
        });
      }
    } finally {
      appli.limites.pauseEchec = 0;
    }
    const admin = await appli.admin();
    const journal = (await admin.get('/securite/journal').expect(200)).body as {
      login: string;
      ok: boolean;
      motif?: string;
      ip: string;
      type: string;
    }[];
    // du plus récent au plus ancien
    expect(journal[0]).toMatchObject({ login: 'admin', ok: true, type: 'connexion' });
    expect(journal[1]).toMatchObject({
      login: 'admin',
      ok: false,
      motif: 'mot de passe',
      ip: '203.0.113.21',
    });
    expect(journal[2]).toMatchObject({
      login: 'personne@exemple.test',
      ok: false,
      motif: 'mot de passe',
    });
  });

  it('sans session valide, toute route protégée répond 401', async () => {
    const http = request(appli.app.getHttpServer());
    for (const chemin of ['/moi', '/societes', '/comptes', '/securite', '/securite/journal']) {
      expect((await http.get(chemin)).body, chemin).toEqual({ error: 'login' });
      expect(
        (await http.get(chemin).set('Authorization', 'Bearer ' + 'x'.repeat(43))).status,
        chemin,
      ).toBe(401);
      expect(
        (await http.get(chemin).set('Authorization', 'Basic YWRtaW46eA==')).status,
        chemin,
      ).toBe(401);
    }
    expect((await http.post('/comptes').set('X-Compta', '1').send({})).status).toBe(401);
  });

  it('une session expirée ou fermée est refusée', async () => {
    await appli.prisma.session.deleteMany();
    const v = await appli.admin();
    await v.get('/moi').expect(200);
    await appli.prisma.session.updateMany({ data: { expireLe: new Date(Date.now() - 1000) } });
    await v.get('/moi').expect(401);
    // la session expirée est effacée au passage
    expect(await appli.prisma.session.count()).toBe(0);

    const w = await appli.admin();
    await w.post('/auth/deconnexion').expect(200);
    await w.get('/moi').expect(401);
  });

  it('protection CSRF : aucune écriture sans l’en-tête de l’application', async () => {
    const v = await appli.admin();
    const http = request(appli.app.getHttpServer());
    const sans = await http
      .post('/societes')
      .set('Authorization', `Bearer ${v.jeton}`)
      .send({ nom: 'Pirate' });
    expect(sans.status).toBe(403);
    expect(sans.body).toEqual({ error: 'forbidden' });
    expect(await appli.prisma.societe.count()).toBe(1);
    // pareil pour la connexion et l'inscription
    expect(
      (await http.post('/auth/connexion').send({ motDePasse: MOT_DE_PASSE_ADMIN })).status,
    ).toBe(403);
    expect((await http.post('/auth/inscription').send({})).status).toBe(403);
    await v.post('/societes', { nom: 'Avec en-tête' }).expect(200);
  });

  it('en-têtes de sécurité sur chaque réponse, erreurs comprises', async () => {
    const http = request(appli.app.getHttpServer());
    const reponses = [
      await http.get('/health'),
      await http.get('/moi'),
      await http.get('/une-route-qui-n-existe-pas'),
      await http.get('/health').set('X-Forwarded-Proto', 'https'),
    ];
    for (const r of reponses) {
      for (const [nom, valeur] of Object.entries(ENTETES_SECURITE)) {
        expect(r.headers[nom.toLowerCase()], nom).toBe(valeur);
      }
      expect(r.headers['content-security-policy']).toBe(CSP_API);
      expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.headers['x-powered-by']).toBeUndefined();
    }
    expect(reponses[0]?.headers['strict-transport-security']).toBeUndefined();
    expect(reponses[3]?.headers['strict-transport-security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
    expect(reponses[2]?.status).toBe(404);
    expect(reponses[2]?.body).toEqual({ error: 'not_found' });
  });

  describe('limites', () => {
    it('10 échecs depuis une adresse : bloquée 15 minutes, même avec le bon mot de passe', async () => {
      const v = appli.visiteur('203.0.113.30');
      for (let i = 0; i < 10; i++) {
        // des comptes différents : c'est bien l'adresse qui est comptée
        await v
          .post('/auth/connexion', { identifiant: `essai${i}@exemple.test`, motDePasse: 'faux' })
          .expect(401);
      }
      const bloque = await v.post('/auth/connexion', {
        identifiant: '',
        motDePasse: MOT_DE_PASSE_ADMIN,
      });
      expect(bloque.status).toBe(429);
      expect(bloque.body).toEqual({
        error: 'bloque',
        message: "Trop d'essais. Réessaie dans 15 minutes.",
      });
      // une autre adresse n'est pas touchée
      const autre = await appli.admin('203.0.113.31');
      const journal = (await autre.get('/securite/journal')).body as {
        motif?: string;
        ip: string;
      }[];
      expect(journal.find((l) => l.motif === 'bloqué')).toMatchObject({ ip: '203.0.113.30' });
    });

    it('une connexion réussie remet le compteur de l’adresse à zéro', async () => {
      const v = appli.visiteur('203.0.113.32');
      for (let i = 0; i < 9; i++)
        await v.post('/auth/connexion', { motDePasse: 'faux' }).expect(401);
      await v.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN }).expect(200);
      for (let i = 0; i < 9; i++)
        await v.post('/auth/connexion', { motDePasse: 'faux' }).expect(401);
      await v.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN }).expect(200);
    });

    it('20 échecs sur un compte : bloqué, quelle que soit l’adresse', async () => {
      await (
        await appli.admin()
      ).post('/comptes', {
        login: 'cible@exemple.test',
        password: 'Tournevis-bleu-42',
        role: 'client',
      });
      for (let i = 0; i < 20; i++) {
        const v = appli.visiteur(`203.0.113.${100 + i}`);
        await v
          .post('/auth/connexion', { identifiant: 'cible@exemple.test', motDePasse: 'faux' })
          .expect(401);
      }
      const neuf = appli.visiteur('203.0.113.200');
      const r = await neuf.post('/auth/connexion', {
        identifiant: 'Cible@Exemple.test ',
        motDePasse: 'Tournevis-bleu-42',
      });
      expect(r.status).toBe(429);
      // les autres comptes passent toujours
      await appli.admin('203.0.113.200');
    });

    it('900 requêtes par minute et par adresse, pas une de plus', async () => {
      const v = await appli.admin('203.0.113.40');
      await appli.redis.client.set('compta:limite:requetes:203.0.113.40', 899, 'PX', 60_000);
      await v.get('/moi').expect(200);
      const trop = await v.get('/moi');
      expect(trop.status).toBe(429);
      expect(trop.body).toEqual({
        error: 'rate',
        message: 'Trop de requêtes, réessaie dans une minute.',
      });
      expect(trop.headers['retry-after']).toBe('60');
      // le compteur se vide tout seul
      const duree = await appli.redis.client.pttl('compta:limite:requetes:203.0.113.40');
      expect(duree).toBeGreaterThan(0);
      expect(duree).toBeLessThanOrEqual(60_000);
      // une autre adresse n'est pas freinée, et la surveillance ne compte pas
      await (await appli.admin('203.0.113.41')).get('/moi').expect(200);
      await request(appli.app.getHttpServer())
        .get('/health')
        .set('X-Forwarded-For', '203.0.113.40')
        .expect(200);
    });
  });

  describe('adresse réelle', () => {
    const journalDe = async (): Promise<{ ip: string; motif?: string }[]> =>
      (await (await appli.admin('203.0.113.50')).get('/securite/journal')).body;

    it('la dernière adresse de X-Forwarded-For compte, pas la première (inventable)', async () => {
      const http = request(appli.app.getHttpServer());
      await http
        .post('/auth/connexion')
        .set('X-Compta', '1')
        .set('X-Forwarded-For', '10.9.8.7, 198.51.100.1,203.0.113.77')
        .send({ motDePasse: 'faux' })
        .expect(401);
      expect((await journalDe()).find((l) => l.motif === 'mot de passe')?.ip).toBe('203.0.113.77');
    });

    it('le site transmet l’adresse dans un en-tête signé ; une signature fausse ou trop vieille est ignorée', async () => {
      const adresses = appli.app.get(Adresses);
      const essai = (entetes: Record<string, string>): Promise<request.Response> =>
        request(appli.app.getHttpServer())
          .post('/auth/connexion')
          .set('X-Compta', '1')
          .set('X-Forwarded-For', '203.0.113.60')
          .set(entetes)
          .send({ motDePasse: 'faux' });

      await essai(adresses.entetes('2001:db8::1234'));
      expect((await journalDe()).find((l) => l.motif === 'mot de passe')?.ip).toBe(
        '2001:db8::1234',
      );

      await appli.prisma.journalSecurite.deleteMany();
      const bons = adresses.entetes('192.0.2.1');
      await essai({ ...bons, 'x-compta-ip-signature': 'A'.repeat(43) });
      await essai({
        'x-compta-ip': '192.0.2.2|' + Date.now(),
        'x-compta-ip-signature': bons['x-compta-ip-signature'] as string,
      });
      await essai(adresses.entetes('192.0.2.3', Date.now() - 6 * 60_000));
      const lignes = (await journalDe()).filter((l) => l.motif === 'mot de passe');
      expect(lignes.map((l) => l.ip)).toEqual(['203.0.113.60', '203.0.113.60', '203.0.113.60']);
    });
  });

  describe('reprise des mots de passe de la v1', () => {
    it('un hachage scrypt de la v1 est accepté, puis remplacé par argon2id au premier login réussi', async () => {
      const { hashPw } = chargerV1<{ hashPw: (pw: string, sel: string) => string }>(['hashPw'], {
        crypto,
      });
      const sel = crypto.randomBytes(16).toString('hex');
      const motDePasse = 'Ancien-mot-de-passe-v1';
      await appli.prisma.utilisateur.create({
        data: {
          identifiant: 'ancien@exemple.test',
          nom: 'Compte repris de la v1',
          role: 'COMPTABLE',
          motDePasse: depuisV1(sel, hashPw(motDePasse, sel)),
        },
      });
      const v = appli.visiteur();
      await v
        .post('/auth/connexion', { identifiant: 'ancien@exemple.test', motDePasse: 'autre-chose' })
        .expect(401);
      const lire = (): Promise<{ motDePasse: string }> =>
        appli.prisma.utilisateur.findUniqueOrThrow({
          where: { identifiant: 'ancien@exemple.test' },
        });
      expect((await lire()).motDePasse).toMatch(/^scrypt-v1\$/);

      await v.connecter('ancien@exemple.test', motDePasse);
      expect((await lire()).motDePasse).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      // le même mot de passe marche toujours, l'ancien hachage n'existe plus
      await appli.visiteur().connecter('ancien@exemple.test', motDePasse);
      expect((await v.get('/moi')).body).toMatchObject({
        login: 'ancien@exemple.test',
        role: 'comptable',
      });
    });
  });

  describe('mot de passe de l’administrateur principal', () => {
    it('est réappliqué quand COMPTA_PASSWORD change, et les sessions de l’administrateur sont fermées', async () => {
      const service = appli.app.get(AdminPrincipal);
      const v = await appli.admin();
      // même valeur : rien ne bouge
      await service.appliquer(MOT_DE_PASSE_ADMIN);
      await v.get('/moi').expect(200);

      await service.appliquer('nouveau-mot-de-passe-admin');
      await v.get('/moi').expect(401);
      await appli
        .visiteur()
        .post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN })
        .expect(401);
      await appli.visiteur().connecter('', 'nouveau-mot-de-passe-admin');

      await expect(service.appliquer('court')).rejects.toThrow(/10 caractères/);
      // sans la variable, le compte existant garde son mot de passe
      await service.appliquer(undefined);
      await service.appliquer(MOT_DE_PASSE_ADMIN);
      await appli.admin();
    });

    it('sans COMPTA_PASSWORD au premier démarrage, l’API refuse de démarrer', async () => {
      await appli.prisma.utilisateur.deleteMany({ where: { identifiant: 'admin' } });
      await expect(appli.app.get(AdminPrincipal).appliquer(undefined)).rejects.toThrow(
        /COMPTA_PASSWORD/,
      );
      await appli.app.get(AdminPrincipal).appliquer(MOT_DE_PASSE_ADMIN);
    });
  });
});
