import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hotp, pasActuel } from '../src/securite/totp';
import { Appli, MOT_DE_PASSE_ADMIN } from './appli';

const code = (secret: string, decalage = 0): string =>
  hotp(secret, pasActuel(Date.now()) + decalage);

describe('double authentification et sécurité du compte', () => {
  describe('désactivée par défaut', () => {
    let appli: Appli;
    beforeAll(async () => {
      appli = await Appli.demarrer();
    });
    afterAll(async () => {
      await appli.fermer();
    });

    it('n’est pas proposée, et ses routes répondent qu’elle est arrêtée', async () => {
      const v = await appli.admin();
      expect((await v.get('/securite').expect(200)).body).toEqual({
        login: 'admin',
        totpDispo: false,
        totp: false,
        obligatoire: false,
        secours: 0,
      });
      for (const route of ['debut', 'confirmer', 'desactiver']) {
        const r = await v.post('/securite/totp/' + route, { code: '123456' });
        expect(r.status).toBe(400);
        expect(r.body).toEqual({
          error: 'off',
          message: "La double authentification est désactivée pour l'instant.",
        });
      }
    });

    it('un compte qui l’avait activée se connecte quand même avec son seul mot de passe (comme en v1)', async () => {
      await appli.prisma.utilisateur.update({
        where: { identifiant: 'admin' },
        data: { totpActif: true },
      });
      await appli.admin();
      await appli.prisma.utilisateur.update({
        where: { identifiant: 'admin' },
        data: { totpActif: false },
      });
    });
  });

  describe('activée avec COMPTA_2FA=1', () => {
    let appli: Appli;
    beforeAll(async () => {
      appli = await Appli.demarrer({ COMPTA_2FA: '1' });
    });
    afterAll(async () => {
      await appli.fermer();
    });
    beforeEach(async () => {
      await appli.redis.client.flushdb();
    });

    let secret = '';
    let secours: string[] = [];

    it('mise en place : un secret, un premier code juste, dix codes de secours', async () => {
      const v = await appli.admin();
      const autre = await appli.admin();
      expect((await v.get('/securite')).body).toMatchObject({
        totpDispo: true,
        totp: false,
        secours: 0,
      });

      const debut = (await v.post('/securite/totp/debut').expect(200)).body as {
        secret: string;
        uri: string;
      };
      secret = debut.secret;
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(debut.uri).toBe(
        `otpauth://totp/Ma%20compta%3Aadmin?secret=${secret}&issuer=Ma%20compta&algorithm=SHA1&digits=6&period=30`,
      );
      // en base, le secret est chiffré
      const enBase = await appli.prisma.utilisateur.findUniqueOrThrow({
        where: { identifiant: 'admin' },
      });
      expect(enBase.totpEnAttente).toMatch(/^v1\./);
      expect(enBase.totpEnAttente).not.toContain(secret);
      expect(enBase.totpActif).toBe(false);

      const faux = await v.post('/securite/totp/confirmer', {
        code: '000000' === code(secret) ? '000001' : '000000',
      });
      expect(faux.status).toBe(400);
      expect(faux.body).toEqual({
        error: 'code',
        message: "Code incorrect : vérifie l'heure de ton téléphone et réessaie.",
      });

      const ok = (await v.post('/securite/totp/confirmer', { code: code(secret) }).expect(200))
        .body;
      secours = ok.secours as string[];
      expect(secours).toHaveLength(10);
      for (const c of secours) expect(c).toMatch(/^[0-9A-F]{5}-[0-9A-F]{5}$/);
      expect((await v.get('/securite')).body).toMatchObject({ totp: true, secours: 10 });
      // les codes de secours ne sont gardés que hachés
      const gardes = await appli.prisma.codeSecours.findMany();
      expect(gardes).toHaveLength(10);
      for (const g of gardes) expect(secours).not.toContain(g.hachage);
      // les autres appareils sont déconnectés, celui-ci reste ouvert
      await autre.get('/moi').expect(401);
      await v.get('/moi').expect(200);
      // une seconde mise en place est refusée
      const deja = await v.post('/securite/totp/debut');
      expect(deja.body).toEqual({
        error: 'deja',
        message: 'La double authentification est déjà active.',
      });
    });

    it('à la connexion, le mot de passe ne suffit plus : il faut le code', async () => {
      const v = appli.visiteur('203.0.113.80');
      const etape = (
        await v.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN }).expect(200)
      ).body;
      expect(etape.etape).toBe('code');
      expect(Object.keys(etape).sort()).toEqual(['etape', 'jeton']);
      // ce jeton d'étape n'ouvre aucune route
      v.jeton = etape.jeton;
      await v.get('/moi').expect(401);
      v.jeton = '';

      const faux = await v.post('/auth/code', { jeton: etape.jeton, code: '12' });
      expect(faux.status).toBe(401);
      expect(faux.body).toEqual({ error: 'code', message: 'Code incorrect.' });

      // le pas précédent est accepté : le code de la mise en place, lui, ne ressert pas
      const bon = code(secret, 1);
      const ouverte = (
        await v.post('/auth/code', { jeton: etape.jeton, code: ` ${bon} ` }).expect(200)
      ).body;
      v.jeton = ouverte.jeton;
      expect((await v.get('/moi').expect(200)).body).toMatchObject({ login: 'admin' });
      // le jeton d'étape ne sert qu'une fois
      const rejoue = await appli
        .visiteur('203.0.113.80')
        .post('/auth/code', { jeton: etape.jeton, code: bon });
      expect(rejoue.body).toEqual({
        error: 'expire',
        message: 'Ta connexion a expiré : recommence depuis le début.',
      });

      // un code déjà accepté ne passe pas une seconde fois
      const w = appli.visiteur('203.0.113.81');
      const etape2 = (await w.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN })).body;
      await w.post('/auth/code', { jeton: etape2.jeton, code: bon }).expect(401);

      const journal = (await v.get('/securite/journal')).body as { motif?: string; ok: boolean }[];
      expect(journal.filter((l) => l.motif === 'code' && !l.ok).length).toBe(2);
      expect(journal.some((l) => l.motif === 'double authentification activée')).toBe(true);
    });

    it('un code de secours ouvre la session, une seule fois', async () => {
      const v = appli.visiteur('203.0.113.82');
      const e1 = (await v.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN })).body;
      const secoursUtilise = (secours[0] as string).toLowerCase().replace('-', ' ');
      v.jeton = (
        await v.post('/auth/code', { jeton: e1.jeton, code: secoursUtilise }).expect(200)
      ).body.jeton;
      expect((await v.get('/securite')).body).toMatchObject({ totp: true, secours: 9 });

      const w = appli.visiteur('203.0.113.83');
      const e2 = (await w.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN })).body;
      await w.post('/auth/code', { jeton: e2.jeton, code: secours[0] }).expect(401);
      await w.post('/auth/code', { jeton: e2.jeton, code: secours[1] }).expect(200);
    });

    it('les essais de code sont limités comme les mots de passe', async () => {
      const v = appli.visiteur('203.0.113.84');
      const e = (await v.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN })).body;
      for (let i = 0; i < 10; i++)
        await v.post('/auth/code', { jeton: e.jeton, code: 'faux' }).expect(401);
      const r = await v.post('/auth/code', { jeton: e.jeton, code: secours[2] });
      expect(r.status).toBe(429);
      expect(r.body).toEqual({
        error: 'bloque',
        message: "Trop d'essais. Réessaie dans 15 minutes.",
      });
    });

    it('l’étape « code » expire au bout de 5 minutes', async () => {
      const v = appli.visiteur('203.0.113.85');
      const e = (await v.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN })).body;
      const cles = await appli.redis.client.keys('compta:pre:*');
      expect(cles).toHaveLength(1);
      const duree = await appli.redis.client.ttl(cles[0] as string);
      expect(duree).toBeGreaterThan(290);
      expect(duree).toBeLessThanOrEqual(300);
      // la clé ne contient pas le jeton lui-même
      expect(cles[0]).not.toContain(e.jeton);
      await appli.redis.client.del(cles[0] as string);
      await v.post('/auth/code', { jeton: e.jeton, code: secours[3] }).expect(401);
      await v.post('/auth/code', { code: secours[3] }).expect(401);
    });

    it('se désactive contre un code juste', async () => {
      const v = appli.visiteur('203.0.113.86');
      const e = (await v.post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN })).body;
      v.jeton = (
        await v.post('/auth/code', { jeton: e.jeton, code: secours[4] }).expect(200)
      ).body.jeton;

      const faux = await v.post('/securite/totp/desactiver', { code: '1' });
      expect(faux.body).toEqual({ error: 'code', message: 'Code incorrect.' });
      await v.post('/securite/totp/desactiver', { code: secours[5] }).expect(200);
      expect((await v.get('/securite')).body).toMatchObject({ totp: false, secours: 0 });
      expect(await appli.prisma.codeSecours.count()).toBe(0);
      const u = await appli.prisma.utilisateur.findUniqueOrThrow({
        where: { identifiant: 'admin' },
      });
      expect(u).toMatchObject({ totpActif: false, totpSecret: null, totpEnAttente: null });
      // le mot de passe suffit de nouveau
      await appli.admin('203.0.113.87');
    });
  });

  describe('sessions et mot de passe', () => {
    let appli: Appli;
    beforeAll(async () => {
      appli = await Appli.demarrer();
      await (
        await appli.admin()
      ).post('/comptes', {
        login: 'lea@exemple.test',
        nom: 'Léa Exemple',
        password: 'Tournevis-bleu-42',
        role: 'client',
        lecture: true,
        societes: ['main'],
      });
    });
    afterAll(async () => {
      await appli.fermer();
    });
    beforeEach(async () => {
      await appli.redis.client.flushdb();
    });

    it('« déconnecter tous mes autres appareils » ferme les autres sessions, pas celle-ci', async () => {
      const ici = await appli.visiteur().connecter('lea@exemple.test', 'Tournevis-bleu-42');
      const telephone = await appli.visiteur().connecter('lea@exemple.test', 'Tournevis-bleu-42');
      const admin = await appli.admin();
      // un compte en lecture seule règle quand même sa propre sécurité
      await ici.post('/securite/deconnexion').expect(200);
      await telephone.get('/moi').expect(401);
      await ici.get('/moi').expect(200);
      // les sessions des autres comptes ne sont pas touchées
      await admin.get('/moi').expect(200);
      const journal = (await admin.get('/securite/journal')).body as {
        motif?: string;
        login: string;
      }[];
      expect(journal[0]).toMatchObject({
        motif: 'tous les appareils déconnectés',
        login: 'lea@exemple.test',
      });
    });

    it('changer son mot de passe : l’actuel est exigé, le nouveau est contrôlé, les autres appareils sont déconnectés', async () => {
      const ici = await appli.visiteur().connecter('lea@exemple.test', 'Tournevis-bleu-42');
      const ailleurs = await appli.visiteur().connecter('lea@exemple.test', 'Tournevis-bleu-42');

      const mauvais = await ici.post('/securite/mot-de-passe', {
        actuel: 'pas-le-bon',
        nouveau: 'Marteau-rouge-77',
      });
      expect(mauvais.body).toEqual({
        error: 'actuel',
        message: 'Ton mot de passe actuel est incorrect.',
      });
      for (const [nouveau, message] of [
        ['court', 'Le mot de passe doit faire 10 caractères au moins.'],
        ['aaaaaaaaaaaa', 'Mot de passe trop facile à deviner.'],
        ['lea-et-son-chat', 'Mot de passe trop facile à deviner.'],
        ['Tournevis-bleu-42', "Le nouveau mot de passe doit être différent de l'ancien."],
      ] as const) {
        const r = await ici.post('/securite/mot-de-passe', {
          actuel: 'Tournevis-bleu-42',
          nouveau,
        });
        expect(r.status, nouveau).toBe(400);
        expect(r.body.message, nouveau).toBe(message);
      }

      await ici
        .post('/securite/mot-de-passe', {
          actuel: 'Tournevis-bleu-42',
          nouveau: 'Marteau-rouge-77',
        })
        .expect(200);
      await ailleurs.get('/moi').expect(401);
      await ici.get('/moi').expect(200);
      await appli
        .visiteur()
        .post('/auth/connexion', {
          identifiant: 'lea@exemple.test',
          motDePasse: 'Tournevis-bleu-42',
        })
        .expect(401);
      await appli.visiteur().connecter('lea@exemple.test', 'Marteau-rouge-77');
    });

    it('les essais sur le mot de passe actuel sont limités eux aussi', async () => {
      const v = await appli
        .visiteur('203.0.113.90')
        .connecter('lea@exemple.test', 'Marteau-rouge-77');
      for (let i = 0; i < 10; i++) {
        await v
          .post('/securite/mot-de-passe', { actuel: 'faux', nouveau: 'Marteau-rouge-78' })
          .expect(400);
      }
      const r = await v.post('/securite/mot-de-passe', {
        actuel: 'Marteau-rouge-77',
        nouveau: 'Marteau-rouge-78',
      });
      expect(r.status).toBe(429);
    });
  });
});
