import { type DroitsAide, PROFILS_CABINET, PROFILS_CLIENT, lireDroitsAide } from '@compta/engine';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  ResultatRecherche,
  TableauDeBord,
} from '../src/administration/administration.service';
import { type EquipeSuper, MESSAGES_AIDES } from '../src/administration/aides.service';
import { AdminPrincipal } from '../src/auth/admin-principal.service';
import { MESSAGES_AUTH } from '../src/auth/auth.service';
import type { Cabinet } from '../src/cabinet/cabinet.service';
import { MESSAGES_INVITATION } from '../src/cabinet/invitations.service';
import { MESSAGES } from '../src/commun/erreurs';
import { hotp, pasActuel } from '../src/securite/totp';
import { Appli, MOT_DE_PASSE_ADMIN, MOT_DE_PASSE_COMPTE, type Visiteur } from './appli';
import { ecrireDossier, jeuComplet } from './jeux';

// personnes, cabinets et sociétés inventés
const JOUR = 86_400_000;
const MOT_DE_PASSE = 'une-phrase-inventee-77';
const RIEN = lireDroitsAide({});
const avec = (...gestes: (keyof DroitsAide)[]): DroitsAide => ({
  ...RIEN,
  ...Object.fromEntries(gestes.map((g) => [g, true])),
});
const refus = async (r: PromiseLike<{ status: number; body: unknown }>): Promise<unknown> => {
  const { status, body } = await r;
  return { statut: status, ...(body as { error: string; message: string }) };
};
const CONFIE = { statut: 403, error: 'forbidden', message: MESSAGES.aide };

describe('« Voir comme » et l’équipe du super administrateur', () => {
  let appli: Appli;
  let admin: Visiteur;
  let martin: Visiteur;
  let camille: Visiteur;
  let s = '';
  let camilleId = '';
  let martinId = '';
  let n = 0;

  const idDe = async (identifiant: string): Promise<string> =>
    (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant } })).id;
  const voir = (v: Visiteur, compte: string): request.Test =>
    v.post('/auth/voir-comme', { compte });
  const ouvrir = async (v: Visiteur, compte: string): Promise<Visiteur> => {
    const vue = appli.visiteur();
    vue.jeton = ((await voir(v, compte).expect(200)).body as { jeton: string }).jeton;
    return vue;
  };
  const invitation = (v: Visiteur, jeton: string, chemin: string, corps: object): request.Test =>
    v.requete('post', `/invitation/${chemin}`).set('X-Invitation', jeton).send(corps);
  const jetonAide = async (droits: DroitsAide): Promise<string> =>
    (
      (await admin.post('/administration/equipe/invitations', { nom: 'Noa', droits }).expect(200))
        .body as { jeton: string }
    ).jeton;
  /** Une personne invitée dans l'équipe, connectée. */
  const aide = async (droits: DroitsAide): Promise<{ v: Visiteur; id: string; login: string }> => {
    const login = `noa-${++n}@equipe.test`;
    const v = appli.visiteur(`198.51.100.${n}`);
    const r = await invitation(v, await jetonAide(droits), 'compte', {
      nom: 'Noa Équipe',
      email: login,
      motDePasse: MOT_DE_PASSE,
      motDePasse2: MOT_DE_PASSE,
    }).expect(200);
    v.jeton = (r.body as { jeton: string }).jeton;
    return { v, id: await idDe(login), login };
  };

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    martin = await appli.compte({ identifiant: 'martin@cabinet.test', role: 'comptable' });
    martinId = await idDe('martin@cabinet.test');
    s = (
      (await martin.post('/cabinet/clients', { nom: 'Boulangerie' }).expect(200)).body as {
        id: string;
      }
    ).id;
    await ecrireDossier(admin, s, jeuComplet(5));
    camille = await appli.compte({
      identifiant: 'camille@exemple.test',
      role: 'client',
      societes: [s],
    });
    camilleId = await idDe('camille@exemple.test');
    await martin
      .put(`/cabinet/clients/${s}/acces/${camilleId}`, { droits: PROFILS_CLIENT.essentiel.droits })
      .expect(200);
  }, 60_000);
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    await appli.redis.client.flushdb();
  });

  describe('« Voir comme »', () => {
    it('montre l’écran exact du compte, sans déranger la personne ni compter comme sa visite', async () => {
      const avant = await appli.prisma.utilisateur.findUniqueOrThrow({ where: { id: camilleId } });
      const vue = await ouvrir(admin, camilleId);
      const sien = (await camille.get('/moi').expect(200)).body as object;
      expect((await vue.get('/moi').expect(200)).body).toEqual({
        ...sien,
        regarde: { id: camilleId, par: 'admin' },
      });
      for (const route of ['dossier', 'espace', 'calculs'])
        expect((await vue.get(`/societes/${s}/${route}`).expect(200)).body).toEqual(
          (await camille.get(`/societes/${s}/${route}`).expect(200)).body,
        );
      // ce qui lui est fermé l'est aussi pour celui qui regarde
      await vue.get(`/societes/${s}/exports/journal`).expect(403);

      const apres = await appli.prisma.utilisateur.findUniqueOrThrow({ where: { id: camilleId } });
      expect(apres.derniereConnexion).toEqual(avant.derniereConnexion);
      const profil = await admin.get(`/administration/comptes/${camilleId}`).expect(200);
      expect((profil.body as { appareils: number }).appareils).toBe(1);

      const cabinet = await ouvrir(admin, martinId);
      expect(((await cabinet.get('/cabinet').expect(200)).body as Cabinet).clients).toMatchObject([
        { id: s },
      ]);
      // un seul écran à la fois : le premier s'est fermé
      await vue.get('/moi').expect(401);
      await camille.get('/moi').expect(200);
    });

    it('ne modifie rien, et le dit simplement', async () => {
      const vue = await ouvrir(admin, camilleId);
      const attendu = { statut: 403, error: 'regarde', message: MESSAGES.tuRegardes };
      expect(await refus(vue.put(`/societes/${s}/donnees/clients/x`, { nom: 'Essai' }))).toEqual(
        attendu,
      );
      expect(
        await refus(vue.post('/securite/mot-de-passe', { actuel: 'a', nouveau: 'b' })),
      ).toEqual(attendu);
      expect(await refus(vue.post('/securite/totp/debut'))).toEqual(attendu);
      // (une vue n'en ouvre pas une autre)
      expect(await refus(voir(vue, martinId))).toEqual(attendu);
    });

    it('chaque passage est noté, et un bulletin téléchargé l’est au nom de la personne qui regarde', async () => {
      await appli.prisma.journalSecurite.deleteMany();
      const vue = await ouvrir(admin, martinId);
      const paie = (await vue.get(`/societes/${s}/donnees/paie`).expect(200)).body as {
        id: string;
        detail?: unknown;
        variables?: unknown;
      }[];
      const bulletin = paie.find((p) => p.detail && p.variables)?.id;
      await vue.get(`/societes/${s}/bulletins/${bulletin}/pdf`).expect(200);
      const lignes = await appli.prisma.journalSecurite.findMany({ orderBy: { date: 'asc' } });
      expect(lignes.map(({ type, identifiant, motif }) => ({ type, identifiant, motif }))).toEqual([
        {
          type: 'voir_comme',
          identifiant: 'admin',
          motif: 'écran de martin@cabinet.test regardé',
        },
        { type: 'bulletin', identifiant: 'admin', motif: 'bulletin de paie téléchargé' },
      ]);
    });

    it('refuse un super administrateur, son équipe, un inconnu et un compte bloqué', async () => {
      await appli.compte({ identifiant: 'chef@exemple.test', role: 'superadmin' });
      const inconnu = { statut: 404, error: 'not_found', message: MESSAGES_AUTH.vueInconnue };
      const membre = await aide(RIEN);
      for (const id of [await idDe('chef@exemple.test'), await idDe('admin'), membre.id, 'rien'])
        expect(await refus(voir(admin, id))).toEqual(inconnu);
      for (const v of [martin, camille])
        expect(await refus(voir(v, camilleId))).toMatchObject({ statut: 403 });

      const vue = await ouvrir(admin, camilleId);
      const bloquer = (bloque: boolean): request.Test =>
        admin.put(`/administration/comptes/${camilleId}/blocage`, { bloque });
      await bloquer(true).expect(200);
      await vue.get('/moi').expect(401);
      expect(await refus(voir(admin, camilleId))).toEqual({
        statut: 400,
        error: 'bloque',
        message: MESSAGES_AUTH.vueBloquee,
      });
      await bloquer(false).expect(200);
      camille = await appli.visiteur().connecter('camille@exemple.test', MOT_DE_PASSE_COMPTE);
    });

    it('se ferme avec la session de la personne qui regarde, et au bout d’une heure', async () => {
      const chef = await appli.admin();
      const vue = await ouvrir(chef, camilleId);
      await chef.post('/auth/deconnexion').expect(200);
      await vue.get('/moi').expect(401);

      const autre = await ouvrir(admin, camilleId);
      const [ouverte] = await appli.prisma.session.findMany({ where: { parentId: { not: null } } });
      const reste = (ouverte?.expireLe.getTime() ?? 0) - Date.now();
      expect(reste).toBeGreaterThan(59 * 60_000);
      expect(reste).toBeLessThanOrEqual(3600e3);
      await appli.prisma.session.update({
        where: { id: ouverte?.id ?? '' },
        data: { expireLe: new Date(Date.now() - 1) },
      });
      await autre.get('/moi').expect(401);
      await admin.get('/moi').expect(200);
    });
  });

  describe('l’équipe du super administrateur', () => {
    it('une personne invitée voit vers le bas : ni le super administrateur, ni l’équipe', async () => {
      const { v, login } = await aide(avec('journal'));
      expect((await v.get('/moi').expect(200)).body).toMatchObject({
        role: 'aide',
        societes: [],
        aide: avec('journal'),
      });
      const T = (await v.get('/administration').expect(200)).body as TableauDeBord;
      expect(T.comptes).toMatchObject({
        total: 2,
        parRole: { superadmin: 0, aide: 0, client: 1, comptable: 1 },
      });
      expect(T.acces).toMatchObject({ principal: null, autres: [] });
      const R = (await v.post('/administration/recherche', { q: '' }).expect(200))
        .body as ResultatRecherche;
      expect(R.comptes.map((c) => c.role).sort()).toEqual(['client', 'comptable']);
      await v.get(`/administration/comptes/${await idDe('admin')}`).expect(404);

      const journal = (await v.get('/securite/journal').expect(200)).body as { login: string }[];
      expect(journal.length).toBeGreaterThan(0);
      expect(journal.map((l) => l.login)).not.toContain('admin');
      expect(journal.map((l) => l.login)).not.toContain(login);
    });

    it('chaque geste s’ouvre et se ferme tout de suite, un par un', async () => {
      const { v, id, login } = await aide(RIEN);
      const profil = `/administration/comptes/${camilleId}`;
      const regler = (droits: unknown): request.Test =>
        admin.put(`/administration/equipe/${id}`, { droits });
      expect(await refus(voir(v, camilleId))).toEqual(CONFIE);
      expect(await refus(v.put(`${profil}/blocage`, { bloque: true }))).toEqual(CONFIE);
      expect(await refus(v.post('/administration/invitations', {}))).toEqual(CONFIE);
      expect(await refus(v.get('/securite/journal'))).toEqual(CONFIE);
      expect((await v.get(profil).expect(200)).body).toMatchObject({ journal: null });

      await regler(avec('voirComme')).expect(200);
      const vue = await ouvrir(v, camilleId);
      expect((await vue.get('/moi').expect(200)).body).toMatchObject({
        regarde: { id: camilleId, par: login },
      });
      // retiré : l'écran déjà ouvert se ferme
      await regler(avec('bloquer', 'inviter')).expect(200);
      await vue.get('/moi').expect(401);
      expect(await refus(voir(v, camilleId))).toEqual(CONFIE);

      await v.put(`${profil}/blocage`, { bloque: true }).expect(200);
      await v.put(`${profil}/blocage`, { bloque: false }).expect(200);
      camille = await appli.visiteur().connecter('camille@exemple.test', MOT_DE_PASSE_COMPTE);
      await v.post('/administration/invitations', { nom: 'Cabinet' }).expect(200);
      // jamais le super administrateur, ni quelqu'un de l'équipe
      const autre = await aide(RIEN);
      for (const cible of [await idDe('admin'), autre.id])
        await v.put(`/administration/comptes/${cible}/blocage`, { bloque: true }).expect(404);

      for (const droits of [{}, { ...RIEN, voirComme: 'oui' }, { ...RIEN, tout: true }, null])
        await regler(droits).expect(400);
    });

    it('lui seul règle son équipe ; bloquée, une personne est déconnectée', async () => {
      const { v, id, login } = await aide(avec('voirComme', 'inviter', 'bloquer', 'journal'));
      const E = (await admin.get('/administration/equipe').expect(200)).body as EquipeSuper;
      expect(E.membres.find((m) => m.id === id)).toMatchObject({ login, bloque: false });
      for (const r of [
        v.get('/administration/equipe'),
        v.put(`/administration/equipe/${id}`, { droits: RIEN }),
        v.post('/administration/equipe/invitations', { droits: RIEN }),
        v.put(`/administration/societes/${s}/comptable`, { compte: null }),
        v.delete(`/administration/comptes/${camilleId}/code`),
        v.post('/comptes', {}),
        v.post('/societes', { nom: 'Essai' }),
        v.get(`/societes/${s}/dossier`),
      ])
        await r.expect(403);
      expect(
        await refus(admin.put(`/administration/equipe/${camilleId}`, { droits: RIEN })),
      ).toEqual({
        statut: 404,
        error: 'not_found',
        message: MESSAGES_AIDES.personne,
      });

      // « Créer un compte » ne change pas son rôle, seulement son nom ou son mot de passe
      await admin.post('/comptes', { login, nom: 'Noa', role: 'superadmin' }).expect(200);
      expect((await v.get('/moi').expect(200)).body).toMatchObject({ nom: 'Noa', role: 'aide' });

      await admin.put(`/administration/comptes/${id}/blocage`, { bloque: true }).expect(200);
      await v.get('/moi').expect(401);
    });

    it('l’invitation crée un compte neuf, et s’arrête', async () => {
      const jeton = await jetonAide(RIEN);
      expect(await refus(invitation(camille, jeton, 'accepter', {}))).toEqual({
        statut: 400,
        error: 'role',
        message: MESSAGES_INVITATION.pourAide,
      });
      const { invitations } = (await admin.get('/administration/equipe').expect(200))
        .body as EquipeSuper;
      expect(invitations).toMatchObject([{ nom: 'Noa', droits: RIEN }]);
      // (elle n'est pas dans la liste des comptables invités, et ne s'arrête pas par là)
      await admin.delete(`/administration/invitations/${invitations[0]?.id}`).expect(404);
      await admin.delete(`/administration/equipe/invitations/${invitations[0]?.id}`).expect(200);
      await invitation(appli.visiteur(), jeton, 'accepter', {}).expect(401);
      const r = await appli.visiteur().requete('get', '/invitation').set('X-Invitation', jeton);
      expect(r.status).toBe(410);
    });
  });

  it('le tableau de bord repère les comptes inactifs et bloqués', async () => {
    const vieux = await appli.compte({ identifiant: 'vieux@exemple.test', role: 'client' });
    await vieux.get('/moi').expect(200);
    const id = await idDe('vieux@exemple.test');
    const date = new Date(Date.now() - 91 * JOUR);
    await appli.prisma.utilisateur.update({
      where: { id },
      data: { creeLe: date, derniereConnexion: date },
    });
    const { comptes } = (await admin.get('/administration').expect(200)).body as TableauDeBord;
    const trouve = async (filtre: string): Promise<string[]> => {
      const r = await admin.post('/administration/recherche', { q: '', filtre }).expect(200);
      return (r.body as ResultatRecherche).comptes.map((c) => c.login);
    };
    expect(await trouve('inactifs')).toEqual(['vieux@exemple.test']);
    expect(comptes.inactifs).toBe(1);
    await admin.put(`/administration/comptes/${id}/blocage`, { bloque: true }).expect(200);
    const bloques = await trouve('bloques');
    expect(bloques).toContain('vieux@exemple.test');
    expect(bloques).toHaveLength(comptes.bloques + 1);
    await admin.post('/administration/recherche', { q: '', filtre: 'autre' }).expect(400);
  });
});

describe('le code à la connexion, obligatoire pour qui voit plusieurs dossiers', () => {
  let appli: Appli;
  const code = (secret: string, decalage = 0): string =>
    hotp(secret, pasActuel(Date.now()) + decalage);
  /** Installe le code d'un compte déjà connecté ; rend ses codes de secours. */
  const installer = async (v: Visiteur): Promise<string[]> => {
    const { secret } = (await v.post('/securite/totp/debut').expect(200)).body as {
      secret: string;
    };
    const r = await v.post('/securite/totp/confirmer', { code: code(secret) }).expect(200);
    return (r.body as { secours: string[] }).secours;
  };
  let admin: Visiteur;
  let secours: string[];

  beforeAll(async () => {
    appli = await Appli.demarrer({ COMPTA_2FA: '1' });
    admin = await appli.admin();
  }, 60_000);
  afterAll(async () => {
    await appli.fermer();
  });

  it('sans lui, le super administrateur n’ouvre que sa propre sécurité', async () => {
    expect((await admin.get('/moi').expect(200)).body).toMatchObject({
      role: 'superadmin',
      codeAFaire: true,
      societes: [],
    });
    expect((await admin.get('/securite').expect(200)).body).toMatchObject({
      totp: false,
      obligatoire: true,
    });
    const attendu = { statut: 403, error: 'code_a_faire', message: MESSAGES.codeAFaire };
    for (const route of [
      '/societes',
      '/societes/main/dossier',
      '/administration',
      '/comptes',
      '/securite/journal',
      `/fichiers/${'0'.repeat(32)}.pdf`,
    ])
      expect(await refus(admin.get(route)), route).toEqual(attendu);
    expect(await refus(admin.post('/societes', { nom: 'Essai' }))).toEqual(attendu);
    expect(await refus(admin.put('/societes/main/reglages/societe', { nom: 'x' }))).toEqual(
      attendu,
    );

    secours = await installer(admin);
    const moi = (await admin.get('/moi').expect(200)).body as { codeAFaire?: boolean };
    expect(moi.codeAFaire).toBeUndefined();
    await admin.get('/administration').expect(200);
  });

  it('un comptable et un collaborateur aussi ; un client choisit', async () => {
    const creer = async (login: string, role: string): Promise<Visiteur> => {
      const corps = { login, nom: login, role, societes: ['main'], password: MOT_DE_PASSE_COMPTE };
      await admin.post('/comptes', corps).expect(200);
      return appli.visiteur().connecter(login, MOT_DE_PASSE_COMPTE);
    };
    const client = await creer('camille@exemple.test', 'client');
    await client.get('/societes/main/dossier').expect(200);
    expect((await client.get('/securite').expect(200)).body).toMatchObject({
      totpDispo: true,
      obligatoire: false,
    });

    const martin = await creer('martin@cabinet.test', 'comptable');
    await martin.get('/cabinet').expect(403);
    // la personne qui regarde voit son écran habituel, pas la page qui réclame le code
    const { id } = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'martin@cabinet.test' },
    });
    const vue = appli.visiteur();
    vue.jeton = (
      (await admin.post('/auth/voir-comme', { compte: id }).expect(200)).body as { jeton: string }
    ).jeton;
    await vue.get('/cabinet').expect(200);

    await installer(martin);
    await martin.get('/cabinet').expect(200);
    const { jeton } = (
      await martin
        .post('/cabinet/equipe/invitations', { droits: PROFILS_CABINET.saisie.droits })
        .expect(200)
    ).body as { jeton: string };
    const sacha = appli.visiteur();
    const r = await sacha
      .requete('post', '/invitation/compte')
      .set('X-Invitation', jeton)
      .send({
        nom: 'Sacha',
        email: 'sacha@cabinet.test',
        motDePasse: MOT_DE_PASSE,
        motDePasse2: MOT_DE_PASSE,
      })
      .expect(200);
    sacha.jeton = (r.body as { jeton: string }).jeton;
    await sacha.get('/cabinet').expect(403);
    await installer(sacha);
    await sacha.get('/cabinet').expect(200);
  });

  it('téléphone perdu : le super administrateur retire le code, la personne en installe un autre', async () => {
    const { id } = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'martin@cabinet.test' },
    });
    const retirer = (cible: string): request.Test =>
      admin.delete(`/administration/comptes/${cible}/code`);
    await retirer(id).expect(200);
    expect(await refus(retirer(id))).toMatchObject({ statut: 400, error: 'code' });
    const { id: soi } = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'admin' },
    });
    expect(await refus(retirer(soi))).toMatchObject({ statut: 400, error: 'self' });
    // son mot de passe suffit pour revenir, mais seulement pour installer un nouveau code
    const martin = await appli.visiteur().connecter('martin@cabinet.test', MOT_DE_PASSE_COMPTE);
    await martin.get('/cabinet').expect(403);
    await installer(martin);
    await martin.get('/cabinet').expect(200);
  });

  it('le super administrateur a tout perdu : COMPTA_PASSWORD, changé sur le serveur, retire son code', async () => {
    const principal = appli.app.get(AdminPrincipal);
    const nouveau = 'Clef-de-secours-51';
    const connexion = async (motDePasse: string): Promise<unknown> =>
      (await appli.visiteur().post('/auth/connexion', { motDePasse }).expect(200)).body;
    // un redémarrage avec la même variable ne change rien
    await principal.onApplicationBootstrap();
    expect(await connexion(MOT_DE_PASSE_ADMIN)).toMatchObject({ etape: 'code' });
    await principal.appliquer(nouveau);
    expect(await connexion(nouveau)).toMatchObject({ etape: 'ok' });
    const admin2 = await appli.visiteur().connecter('', nouveau);
    expect((await admin2.get('/securite').expect(200)).body).toMatchObject({
      totp: false,
      secours: 0,
    });
    await admin2.get('/administration').expect(403);
    const ligne = await appli.prisma.journalSecurite.findFirst({
      where: { type: 'mot_de_passe' },
      orderBy: { date: 'desc' },
    });
    expect(ligne?.motif).toBe(
      'mot de passe changé sur le serveur (COMPTA_PASSWORD) : code à la connexion retiré',
    );
    // (l'environnement des tests suivants)
    await principal.appliquer(MOT_DE_PASSE_ADMIN);
    admin = await appli.admin();
    secours = await installer(admin);
  });

  it('changer de téléphone : l’ancien code part, rien ne s’ouvre avant le nouveau', async () => {
    await admin.post('/securite/totp/desactiver', { code: secours[0] }).expect(200);
    await admin.get('/administration').expect(403);
    await installer(admin);
    await admin.get('/administration').expect(200);
    const etape = await appli
      .visiteur()
      .post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN });
    expect(etape.body).toMatchObject({ etape: 'code' });
  });
});
