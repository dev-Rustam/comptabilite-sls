import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Appli } from './appli';

const demande = (plus: Record<string, unknown> = {}): Record<string, unknown> => ({
  nom: 'Camille Exemple',
  email: 'camille@exemple.test',
  societe: 'Atelier Exemple',
  siret: '000 000 000 00018',
  motDePasse: 'Tournevis-bleu-42',
  motDePasse2: 'Tournevis-bleu-42',
  ...plus,
});

describe('création de compte publique', () => {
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

  it('la page de connexion sait si la création de compte est ouverte', async () => {
    expect((await appli.visiteur().get('/auth/reglages').expect(200)).body).toEqual({
      inscription: true,
      doubleAuth: false,
    });
  });

  it('crée le compte client et sa société, et ouvre la session', async () => {
    const v = appli.visiteur('203.0.113.70');
    const r = await v
      .post('/auth/inscription', demande({ email: '  Camille@Exemple.test ' }))
      .expect(200);
    expect(r.body.societe).toMatch(/^[0-9a-f]{12}$/);
    v.jeton = r.body.jeton;

    const moi = (await v.get('/moi').expect(200)).body;
    expect(moi).toMatchObject({
      login: 'camille@exemple.test',
      nom: 'Camille Exemple',
      role: 'client',
      lecture: false,
    });
    // la société porte le nom et le SIRET donnés ; le client ne voit qu'elle
    expect(moi.societes).toEqual([
      { id: r.body.societe, nom: 'Atelier Exemple', siret: '00000000000018' },
    ]);
    expect((await v.get('/societes')).body).toEqual(moi.societes);

    const u = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'camille@exemple.test' },
      include: { acces: true },
    });
    expect(u).toMatchObject({ role: 'CLIENT', inscrit: true, lecture: false, principal: false });
    expect(u.motDePasse).toMatch(/^\$argon2id\$/);
    expect(u.derniereConnexion).not.toBeNull();
    expect(u.acces.map((a) => a.societeId)).toEqual([r.body.societe]);

    // côté super administrateur : compte « inscrit lui-même », et journal
    const admin = await appli.admin();
    expect((await admin.get('/comptes')).body).toEqual([
      expect.objectContaining({
        login: 'camille@exemple.test',
        role: 'client',
        inscrit: true,
        societes: [r.body.societe],
      }),
    ]);
    const journal = (await admin.get('/securite/journal')).body as {
      motif?: string;
      login: string;
      ip: string;
    }[];
    expect(journal.find((l) => l.motif === 'compte créé (Atelier Exemple)')).toMatchObject({
      login: 'camille@exemple.test',
      ip: '203.0.113.70',
    });
    // un client n'a accès ni aux comptes ni au journal
    expect((await v.get('/comptes')).status).toBe(403);
    expect((await v.get('/securite/journal')).body).toEqual({
      error: 'forbidden',
      message: 'Réservé aux super administrateurs',
    });
  });

  it('refuse ce qui ne va pas, avec les messages de la v1, dans le même ordre', async () => {
    const v = appli.visiteur('203.0.113.71');
    const cas: [Record<string, unknown>, string][] = [
      [{ nom: ' ' }, 'Indique ton nom et le nom de ta société.'],
      [{ societe: '' }, 'Indique ton nom et le nom de ta société.'],
      [{ email: 'pas-un-email' }, 'Adresse e-mail invalide.'],
      [{ email: 'a b@exemple.test' }, 'Adresse e-mail invalide.'],
      [{ email: 'camille@exemple.test' }, 'Un compte existe déjà avec cet e-mail.'],
      [
        { email: 'b@exemple.test', motDePasse: 'court', motDePasse2: 'court' },
        'Le mot de passe doit faire 10 caractères au moins.',
      ],
      [
        { email: 'b@exemple.test', motDePasse2: 'Tournevis-bleu-43' },
        'Les deux mots de passe ne sont pas identiques.',
      ],
      [
        { email: 'b@exemple.test', motDePasse: '1234567890abc', motDePasse2: '1234567890abc' },
        'Mot de passe trop facile à deviner.',
      ],
      [
        {
          email: 'benoit@exemple.test',
          motDePasse: 'benoit-2026-ok',
          motDePasse2: 'benoit-2026-ok',
        },
        'Mot de passe trop facile à deviner.',
      ],
    ];
    for (const [plus, message] of cas) {
      await appli.redis.client.flushdb();
      const r = await v.post('/auth/inscription', demande(plus));
      expect(r.status, message).toBe(400);
      expect(r.body, JSON.stringify(plus)).toEqual({ error: 'invalid', message });
    }
    expect(await appli.prisma.utilisateur.count({ where: { inscrit: true } })).toBe(1);
  });

  it('5 demandes par heure et par adresse, réussies ou non', async () => {
    const v = appli.visiteur('203.0.113.72');
    for (let i = 0; i < 3; i++) {
      await v.post('/auth/inscription', demande({ email: `serie${i}@exemple.test` })).expect(200);
    }
    await v.post('/auth/inscription', demande({ email: 'invalide' })).expect(400);
    await v.post('/auth/inscription', demande({ email: 'invalide' })).expect(400);
    const sixieme = await v.post('/auth/inscription', demande({ email: 'serie6@exemple.test' }));
    expect(sixieme.status).toBe(429);
    expect(sixieme.body).toEqual({
      error: 'rate',
      message: 'Trop de comptes créés depuis cette connexion. Réessaie plus tard.',
    });
    expect(
      await appli.prisma.utilisateur.count({ where: { identifiant: 'serie6@exemple.test' } }),
    ).toBe(0);

    // la fenêtre est d'une heure : après 16 minutes l'adresse est toujours bloquée, après une heure non
    const cle = 'compta:limite:inscription:ip:203.0.113.72';
    const vieillir = async (minutes: number): Promise<void> => {
      const membres = await appli.redis.client.zrange(cle, 0, -1);
      await appli.redis.client.del(cle);
      for (const m of membres) await appli.redis.client.zadd(cle, Date.now() - minutes * 60_000, m);
    };
    await vieillir(16);
    await v.post('/auth/inscription', demande({ email: 'serie6@exemple.test' })).expect(429);
    await vieillir(61);
    await v.post('/auth/inscription', demande({ email: 'serie6@exemple.test' })).expect(200);
    // une autre adresse n'est pas touchée
    await appli
      .visiteur('203.0.113.73')
      .post('/auth/inscription', demande({ email: 'ailleurs@exemple.test' }))
      .expect(200);
  });

  it('60 comptes créés en 15 minutes, toutes adresses confondues : on ferme un moment', async () => {
    const maintenant = Date.now();
    for (let i = 0; i < 60; i++) {
      await appli.redis.client.zadd('compta:limite:inscription:tous', maintenant - i, `essai-${i}`);
    }
    await appli
      .visiteur('203.0.113.74')
      .post('/auth/inscription', demande({ email: 'tard@exemple.test' }))
      .expect(429);
  });

  it('COMPTA_INSCRIPTION=0 ferme la création de compte', async () => {
    const fermee = await Appli.demarrer({ COMPTA_INSCRIPTION: '0' }, true);
    try {
      expect((await fermee.visiteur().get('/auth/reglages')).body).toMatchObject({
        inscription: false,
      });
      const r = await fermee
        .visiteur('203.0.113.75')
        .post('/auth/inscription', demande({ email: 'ferme@exemple.test' }));
      expect(r.status).toBe(403);
      expect(r.body).toEqual({
        error: 'ferme',
        message: "La création de compte n'est pas ouverte.",
      });
      expect(
        await fermee.prisma.utilisateur.count({ where: { identifiant: 'ferme@exemple.test' } }),
      ).toBe(0);
    } finally {
      await fermee.fermer();
    }
  });
});
