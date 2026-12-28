import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminPrincipal } from '../src/auth/admin-principal.service';
import type {
  ProfilCompte,
  ProfilSociete,
  ResultatRecherche,
  TableauDeBord,
} from '../src/administration/administration.service';
import { Appli, MOT_DE_PASSE_COMPTE, type Visiteur } from './appli';

const JOUR = 86_400_000;

/** Toutes les personnes, sociétés et numéros sont inventés. */
describe('super administrateur, administrateur test et comptes classiques', () => {
  let appli: Appli;
  /** Le compte `admin`. */
  let admin: Visiteur;
  /** Le super administrateur séparé. */
  let chef: Visiteur;
  let client: Visiteur;
  let boulangerie = '';
  let garage = '';
  let vide = '';

  const tableau = async (v = chef): Promise<TableauDeBord> =>
    (await v.get('/administration').expect(200)).body as TableauDeBord;
  const cherche = async (q: string): Promise<{ comptes: string[]; societes: string[] }> => {
    const r = (await chef.post('/administration/recherche', { q }).expect(200))
      .body as ResultatRecherche;
    expect(r.total).toEqual({ comptes: r.comptes.length, societes: r.societes.length });
    return { comptes: r.comptes.map((c) => c.login), societes: r.societes.map((s) => s.nom) };
  };
  const idCompte = async (identifiant: string): Promise<string> =>
    (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant } })).id;

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    const societe = async (nom: string, fiche: object): Promise<string> => {
      const { id } = (await admin.post('/societes', { nom }).expect(200)).body as { id: string };
      await admin.put(`/societes/${id}/reglages/societe`, { nom, ...fiche }).expect(200);
      return id;
    };
    boulangerie = await societe('Boulangerie Épi Doré', {
      siret: '000 000 018 00012',
      ville: '00100 Villefictive',
      dirigeant: 'Hélène Dupré',
      tvai: 'FR00000000018',
    });
    garage = await societe('Garage du Test', { siret: '00000002600013', ville: 'Essaiville' });
    vide = await societe('Société oubliée', {});
    client = await appli.compte({
      identifiant: 'helene@exemple.test',
      role: 'client',
      societes: [boulangerie, garage],
    });
    await appli.compte({
      identifiant: 'cabinet@exemple.test',
      role: 'comptable',
      societes: [boulangerie],
      lecture: true,
    });
    chef = await appli.compte({ identifiant: 'chef@exemple.test', role: 'superadmin' });
  }, 60_000);
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    await appli.redis.client.flushdb();
  });

  it('le tableau de bord compte les sociétés, les actives et les comptes par rôle', async () => {
    const T = await tableau();
    expect(T).toMatchObject({
      societes: { total: 4, actives: 4, nouvelles: 4, sansCompte: 2 },
      comptes: {
        total: 4,
        parRole: { superadmin: 2, admintest: 0, client: 1, comptable: 1 },
        connectes: 4,
        nouveaux: 4,
        inactifs: 0,
        bloques: 0,
      },
      jours: { active: 90, recent: 30 },
    });

    // rien d'enregistré depuis 91 jours, et aucun de ses comptes n'est venu : plus active
    const vieux = new Date(Date.now() - 91 * JOUR);
    const { prisma } = appli;
    const reculer = (id: string): Promise<number> =>
      prisma.$executeRaw`UPDATE "societes" SET "modifieLe" = ${vieux}, "creeLe" = ${vieux} WHERE "id" = ${id}`;
    await reculer(vide);
    await reculer(garage);
    // le garage reste actif : sa cliente s'est connectée aujourd'hui
    expect((await tableau()).societes).toMatchObject({ total: 4, actives: 3, nouvelles: 2 });
    const profil = (await chef.get(`/administration/societes/${vide}`).expect(200))
      .body as ProfilSociete;
    expect(profil).toMatchObject({ active: false, activite: vieux.toISOString() });
  });

  it('la recherche trouve par e-mail, nom, SIREN, ville ou dirigeant, et relie comptes et sociétés', async () => {
    // par e-mail : le compte, puis les sociétés qu'il gère
    expect(await cherche('helene@exemple')).toEqual({
      comptes: ['helene@exemple.test'],
      societes: ['Boulangerie Épi Doré', 'Garage du Test'].sort((a, b) => a.localeCompare(b)),
    });
    // par SIREN, avec ou sans espaces : la société, puis ceux qui la gèrent
    for (const q of ['000000018', '000 000 018', 'FR00000000018']) {
      const r = await cherche(q);
      expect(r.societes[0], q).toBe('Boulangerie Épi Doré');
      expect([...r.comptes].sort(), q).toEqual(['cabinet@exemple.test', 'helene@exemple.test']);
    }
    expect((await cherche('epi dore')).societes).toEqual(['Boulangerie Épi Doré']);
    expect((await cherche('essaiville')).societes).toEqual(['Garage du Test']);
    // ce qui correspond directement passe devant : la dirigeante, puis le reste
    expect((await cherche('dupré')).societes).toEqual(['Boulangerie Épi Doré']);
    expect(await cherche('personne-inconnue')).toEqual({ comptes: [], societes: [] });
    // une recherche vide montre tout, le plus récent d'abord
    const tout = await cherche('');
    expect(tout.comptes[0]).toBe('chef@exemple.test');
    expect(tout.comptes).toHaveLength(4);
    expect(tout.societes).toHaveLength(4);
    for (const corps of [{}, { q: 12 }, { q: 'x'.repeat(501) }])
      await chef.post('/administration/recherche', corps).expect(400);
  });

  it('le profil d’un compte dit ce qu’il gère ; celui d’une société, qui la gère', async () => {
    const c = (
      await chef.get(`/administration/comptes/${await idCompte('helene@exemple.test')}`).expect(200)
    ).body as ProfilCompte;
    expect(c).toMatchObject({
      login: 'helene@exemple.test',
      role: 'client',
      principal: false,
      lecture: false,
      doubleAuth: false,
      appareils: 1,
      societes: [
        { id: boulangerie, nom: 'Boulangerie Épi Doré', siret: '000 000 018 00012' },
        { id: garage, nom: 'Garage du Test' },
      ],
    });
    expect(c.derniere).toMatch(/^\d{4}-/);
    // son journal, et seulement le sien
    expect(c.journal?.length).toBeGreaterThan(0);
    expect(new Set(c.journal?.map((l) => l.login))).toEqual(new Set(['helene@exemple.test']));

    const s = (await chef.get(`/administration/societes/${boulangerie}`).expect(200))
      .body as ProfilSociete;
    expect(s).toMatchObject({
      nom: 'Boulangerie Épi Doré',
      dirigeant: 'Hélène Dupré',
      tva: 'FR00000000018',
      active: true,
      qonto: false,
      contenu: { ventes: 0, achats: 0, justificatifs: 0, salaries: 0 },
    });
    expect(s.comptes.map((x) => [x.login, x.role, x.lecture])).toEqual([
      ['cabinet@exemple.test', 'comptable', true],
      ['helene@exemple.test', 'client', false],
    ]);
    // ni mot de passe, ni secret, ni IBAN ne sortent
    for (const x of [c, s]) expect(JSON.stringify(x)).not.toMatch(/argon|motDePasse|secret|iban/i);

    for (const adresse of ['comptes/inconnu', 'societes/inconnue'])
      await chef.get(`/administration/${adresse}`).expect(404);
  });

  it('personne d’autre n’entre dans cet espace', async () => {
    for (const chemin of [
      '',
      `/comptes/${await idCompte('chef@exemple.test')}`,
      '/societes/main',
    ]) {
      await client.get('/administration' + chemin).expect(403);
      await appli
        .visiteur()
        .get('/administration' + chemin)
        .expect(401);
    }
    await client.post('/administration/recherche', { q: 'chef' }).expect(403);
  });

  describe('le compte « admin » devient l’administrateur test', () => {
    const versTest = (v: Visiteur, societes: string[]): ReturnType<Visiteur['post']> =>
      v.post('/comptes', { login: 'admin', nom: 'Compte de test', role: 'admintest', societes });

    it('pas par lui-même, ni avec un autre rôle, ni avec un mot de passe', async () => {
      expect((await versTest(admin, ['main'])).body).toMatchObject({ error: 'invalid' });
      for (const role of ['client', 'comptable'])
        expect((await chef.post('/comptes', { login: 'admin', role })).body).toMatchObject({
          error: 'principal',
        });
      const r = await chef.post('/comptes', {
        login: 'admin',
        role: 'admintest',
        password: 'Tournevis-bleu-42',
      });
      expect(r.status).toBe(400);
      expect(r.body.message).toContain('COMPTA_PASSWORD');
      expect((await tableau()).acces).toMatchObject({
        principal: { superAdmin: true },
        autres: [{ login: 'chef@exemple.test', dejaVenu: true }],
      });
    });

    it('il garde toutes les fonctions sur ses sociétés, et ne voit plus rien d’autre', async () => {
      await versTest(chef, ['main', garage]).expect(200);
      // son rôle a changé : ses sessions sont fermées
      await admin.get('/moi').expect(401);
      admin = await appli.admin();
      const moi = (await admin.get('/moi').expect(200)).body as {
        role: string;
        lecture: boolean;
        societes: { id: string }[];
      };
      expect(moi).toMatchObject({ role: 'admintest', lecture: false });
      expect(moi.societes.map((s) => s.id).sort()).toEqual([garage, 'main'].sort());

      await admin.get(`/societes/${boulangerie}/dossier`).expect(403);
      for (const chemin of ['/administration', '/comptes', '/securite/journal'])
        await admin.get(chemin).expect(403);
      await admin.post('/comptes', { login: 'x@exemple.test', role: 'superadmin' }).expect(403);

      // il ajoute une société : elle est à lui, tout de suite
      const { id } = (await admin.post('/societes', { nom: 'Essai complet' }).expect(200)).body as {
        id: string;
      };
      await admin.put(`/societes/${id}/reglages/societe`, { nom: 'Essai complet' }).expect(200);
      expect((await client.get(`/societes/${id}/dossier`)).status).toBe(403);
      // et corrige un champ définitif, comme un super administrateur
      const fiche = `/societes/${id}/donnees/salaries/s1`;
      await admin.put(fiche, { nom: 'Essai Paul', matricule: 'EMP001' }).expect(200);
      await admin.patch(fiche, { matricule: 'EMP002' }).expect(200);

      expect(await tableau()).toMatchObject({
        comptes: { parRole: { superadmin: 1, admintest: 1 } },
        acces: { principal: { superAdmin: false } },
      });
      await appli.prisma.societe.delete({ where: { id } });
    });

    it('il reste toujours un super administrateur', async () => {
      // le seul qui reste ne peut ni changer son rôle, ni se supprimer
      const soi = await chef.post('/comptes', { login: 'chef@exemple.test', role: 'client' });
      expect(soi.body).toMatchObject({ error: 'self' });
      await chef.delete('/comptes/chef%40exemple.test').expect(400);

      // deux super administrateurs qui se retirent l'un l'autre au même instant : un seul y arrive
      for (let tour = 0; tour < 5; tour++) {
        await chef
          .post('/comptes', {
            login: 'second@exemple.test',
            role: 'superadmin',
            password: MOT_DE_PASSE_COMPTE,
          })
          .expect(200);
        const autre = await appli.visiteur().connecter('second@exemple.test', MOT_DE_PASSE_COMPTE);
        const [x, y] = await Promise.all([
          chef.post('/comptes', { login: 'second@exemple.test', role: 'client' }),
          autre.post('/comptes', { login: 'chef@exemple.test', role: 'client' }),
        ]);
        const restants = await appli.prisma.utilisateur.findMany({
          where: { role: 'SUPERADMIN' },
          select: { identifiant: true },
        });
        expect(restants, `${x.status} ${y.status}`).toHaveLength(1);
        // on remet tout en place pour le tour suivant
        await appli.prisma.utilisateur.update({
          where: { identifiant: 'chef@exemple.test' },
          data: { role: 'SUPERADMIN' },
        });
        await appli.prisma.utilisateur.deleteMany({
          where: { identifiant: 'second@exemple.test' },
        });
        await appli.redis.client.flushdb();
        chef = await appli.visiteur().connecter('chef@exemple.test', MOT_DE_PASSE_COMPTE);
      }
    });

    it('un redémarrage ne change rien ; un nouveau COMPTA_PASSWORD lui rend ses droits (clé de secours)', async () => {
      const principal = appli.app.get(AdminPrincipal);
      const role = async (): Promise<string> =>
        (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant: 'admin' } }))
          .role;
      await principal.onApplicationBootstrap();
      expect(await role()).toBe('ADMIN_TEST');
      await principal.appliquer('Clef-de-secours-51');
      expect(await role()).toBe('SUPERADMIN');
      expect((await tableau()).acces.principal).toMatchObject({ superAdmin: true });
      const { journal } = (
        await chef.get(`/administration/comptes/${await idCompte('admin')}`).expect(200)
      ).body as ProfilCompte;
      expect(journal?.[0]).toMatchObject({
        type: 'mot_de_passe',
        login: 'admin',
        motif: 'mot de passe changé sur le serveur (COMPTA_PASSWORD) : de nouveau super admin',
      });

      // une base sans aucun super administrateur : `admin` le redevient au démarrage
      await appli.prisma.utilisateur.updateMany({ data: { role: 'CLIENT' } });
      await principal.garantirUnSuper();
      expect(await role()).toBe('SUPERADMIN');
      expect(await appli.prisma.utilisateur.count({ where: { role: 'SUPERADMIN' } })).toBe(1);
    });
  });
});
