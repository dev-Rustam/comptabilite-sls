import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Appli, type Visiteur } from './appli';

describe('comptes et sociétés (super administrateurs)', () => {
  let appli: Appli;
  let admin: Visiteur;
  let autre = '';

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    autre = (await admin.post('/societes', { nom: 'Boutique Essai' }).expect(200)).body.id;
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    await appli.redis.client.flushdb();
  });

  it('ajouter une société : super administrateurs seulement, 50 au plus', async () => {
    expect(autre).toMatch(/^[0-9a-f]{12}$/);
    expect((await admin.get('/societes')).body).toEqual([
      { id: 'main', nom: 'Société sans nom', siret: '' },
      { id: autre, nom: 'Boutique Essai', siret: '' },
    ]);
    // un nom trop long est coupé à 120 caractères, un nom absent est toléré (comme en v1)
    const longue = (await admin.post('/societes', { nom: 'x'.repeat(300) })).body.id as string;
    const sansNom = (await admin.post('/societes', {})).body.id as string;
    const lues = await appli.prisma.societe.findMany({ where: { id: { in: [longue, sansNom] } } });
    expect(lues.find((s) => s.id === longue)?.nomProvisoire).toHaveLength(120);
    expect(lues.find((s) => s.id === sansNom)?.nomProvisoire).toBe('');
    await appli.prisma.societe.deleteMany({ where: { id: { in: [longue, sansNom] } } });

    await appli.prisma.societe.createMany({
      data: Array.from({ length: 48 }, (_, i) => ({
        id: `ffffffffff${String(i).padStart(2, '0')}`,
      })),
    });
    const trop = await admin.post('/societes', { nom: 'La 51e' });
    expect(trop.status).toBe(400);
    expect(trop.body).toEqual({ error: 'limit', message: '50 sociétés au maximum' });
    await appli.prisma.societe.deleteMany({ where: { id: { startsWith: 'ffffffffff' } } });
  });

  it('donner un accès : le compte se connecte et ne voit que ses sociétés', async () => {
    await admin
      .post('/comptes', {
        login: ' Paul@Exemple.test ',
        nom: 'Paul Exemple',
        password: 'Tournevis-bleu-42',
        role: 'comptable',
        lecture: true,
        societes: [autre, 'inconnue12345', 42],
      })
      .expect(200);
    const liste = (await admin.get('/comptes').expect(200)).body as Record<string, unknown>[];
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({
      login: 'paul@exemple.test',
      nom: 'Paul Exemple',
      role: 'comptable',
      societes: [autre],
      lecture: true,
      derniere: '',
      inscrit: false,
    });
    expect(String(liste[0]?.cree)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // ni mot de passe ni hachage dans la réponse
    expect(JSON.stringify(liste)).not.toMatch(/argon2|motDePasse|password/);

    const paul = await appli.visiteur().connecter('paul@exemple.test', 'Tournevis-bleu-42');
    expect((await paul.get('/moi')).body).toMatchObject({
      login: 'paul@exemple.test',
      role: 'comptable',
      lecture: true,
      societes: [{ id: autre, nom: 'Boutique Essai', siret: '' }],
    });
    expect((await admin.get('/comptes')).body[0].derniere).toMatch(/^\d{4}-/);

    // réservé aux super administrateurs
    for (const r of [
      await paul.get('/comptes'),
      await paul.post('/comptes', {
        login: 'pirate@exemple.test',
        password: 'Tournevis-bleu-42',
        role: 'superadmin',
      }),
      await paul.delete('/comptes/paul@exemple.test'),
    ]) {
      expect(r.status).toBe(403);
      expect(r.body).toEqual({ error: 'forbidden', message: 'Réservé aux super administrateurs' });
    }
    const ajout = await paul.post('/societes', { nom: 'Pirate' });
    expect(ajout.status).toBe(403);
    expect(ajout.body).toEqual({
      error: 'forbidden',
      message: 'Seul un super administrateur peut ajouter une société',
    });
    expect(await appli.prisma.utilisateur.count()).toBe(2);
  });

  it('refuse un identifiant ou un mot de passe qui ne va pas, avec les messages de la v1', async () => {
    const identifiant =
      'Identifiant : 3 caractères au moins, lettres minuscules, chiffres, point, tiret ou @';
    const cas: [Record<string, unknown>, string][] = [
      [{ login: 'ab', password: 'Tournevis-bleu-42' }, identifiant],
      [{ login: 'admin', password: 'Tournevis-bleu-42' }, identifiant],
      [{ login: 'avec espace', password: 'Tournevis-bleu-42' }, identifiant],
      [{ password: 'Tournevis-bleu-42' }, identifiant],
      [{ login: 'nouveau@exemple.test' }, 'Mot de passe : 10 caractères au moins'],
      [
        { login: 'nouveau@exemple.test', password: 'court' },
        'Mot de passe : 10 caractères au moins',
      ],
      [{ login: 'paul@exemple.test', password: 'court' }, 'Mot de passe : 10 caractères au moins'],
      [
        { login: 'nouveau@exemple.test', password: 'nouveau-2026-ok' },
        'Mot de passe trop facile à deviner.',
      ],
    ];
    for (const [corps, message] of cas) {
      const r = await admin.post('/comptes', corps);
      expect(r.status, JSON.stringify(corps)).toBe(400);
      expect(r.body, JSON.stringify(corps)).toEqual({ error: 'invalid', message });
    }
    expect(await appli.prisma.utilisateur.count()).toBe(2);
  });

  it('modifier : lier ou délier une société et lever la lecture seule s’appliquent tout de suite, sans reconnexion', async () => {
    const paul = await appli.visiteur().connecter('paul@exemple.test', 'Tournevis-bleu-42');
    await admin
      .post('/comptes', {
        login: 'paul@exemple.test',
        role: 'comptable',
        lecture: false,
        societes: ['main', autre],
      })
      .expect(200);
    const moi = (await paul.get('/moi').expect(200)).body;
    expect(moi).toMatchObject({ nom: 'Paul Exemple', lecture: false });
    expect(moi.societes.map((s: { id: string }) => s.id)).toEqual(['main', autre]);

    await admin.post('/comptes', {
      login: 'paul@exemple.test',
      nom: 'Paul E.',
      role: 'comptable',
      societes: [],
    });
    expect((await paul.get('/moi')).body).toMatchObject({ nom: 'Paul E.', societes: [] });
    expect((await paul.get('/societes')).body).toEqual([]);
    // sans mot de passe dans l'envoi, l'ancien reste valable
    await appli.visiteur().connecter('paul@exemple.test', 'Tournevis-bleu-42');
  });

  it('changer le rôle ou le mot de passe ferme toutes les sessions du compte', async () => {
    const paul = await appli.visiteur().connecter('paul@exemple.test', 'Tournevis-bleu-42');
    await admin.post('/comptes', {
      login: 'paul@exemple.test',
      role: 'superadmin',
      lecture: true,
      societes: [autre],
    });
    await paul.get('/moi').expect(401);

    const promu = await appli.visiteur().connecter('paul@exemple.test', 'Tournevis-bleu-42');
    // un super administrateur voit tout et n'est jamais en lecture seule
    const moi = (await promu.get('/moi')).body;
    expect(moi).toMatchObject({ role: 'superadmin', lecture: false, principal: false });
    expect(moi.societes.map((s: { id: string }) => s.id)).toEqual(['main', autre]);
    await promu.get('/comptes').expect(200);

    await admin.post('/comptes', {
      login: 'paul@exemple.test',
      role: 'superadmin',
      password: 'Marteau-rouge-77',
      societes: [autre],
    });
    await promu.get('/moi').expect(401);
    await appli
      .visiteur()
      .post('/auth/connexion', {
        identifiant: 'paul@exemple.test',
        motDePasse: 'Tournevis-bleu-42',
      })
      .expect(401);
    await appli.visiteur().connecter('paul@exemple.test', 'Marteau-rouge-77');

    const journal = (await admin.get('/securite/journal')).body as {
      motif?: string;
      login: string;
      type: string;
    }[];
    const motifs = journal
      .filter((l) => l.type === 'compte' && l.login === 'paul@exemple.test')
      .map((l) => l.motif);
    expect(motifs).toContain('compte créé par un administrateur');
    expect(motifs).toContain('rôle : comptable → superadmin ; sociétés autorisées modifiées');
    expect(motifs).toContain('mot de passe changé par un administrateur');
  });

  it('supprimer un compte, sauf le sien et celui de l’administrateur principal', async () => {
    const paul = await appli.visiteur().connecter('paul@exemple.test', 'Marteau-rouge-77');
    const soi = await paul.delete('/comptes/paul%40exemple.test');
    expect(soi.status).toBe(400);
    expect(soi.body).toEqual({
      error: 'self',
      message: 'Tu ne peux pas supprimer ton propre compte.',
    });
    expect((await admin.delete('/comptes/admin')).status).toBe(400);
    const principal = await paul.delete('/comptes/admin');
    expect(principal.status).toBe(400);
    expect(principal.body.error).toBe('principal');
    // un compte inconnu : pas d'erreur, comme en v1
    await admin.delete('/comptes/personne@exemple.test').expect(200);

    await admin.delete('/comptes/paul%40exemple.test').expect(200);
    await paul.get('/moi').expect(401);
    expect((await admin.get('/comptes')).body).toEqual([]);
    await appli
      .visiteur()
      .post('/auth/connexion', { identifiant: 'paul@exemple.test', motDePasse: 'Marteau-rouge-77' })
      .expect(401);
    // l'administrateur principal est toujours là
    await appli.admin();
  });

  it('supprimer une société de la base retire les accès qui y menaient', async () => {
    await admin.post('/comptes', {
      login: 'zoe@exemple.test',
      password: 'Tournevis-bleu-42',
      role: 'client',
      societes: [autre],
    });
    await appli.prisma.societe.delete({ where: { id: autre } });
    const zoe = await appli.visiteur().connecter('zoe@exemple.test', 'Tournevis-bleu-42');
    expect((await zoe.get('/societes')).body).toEqual([]);
  });
});
