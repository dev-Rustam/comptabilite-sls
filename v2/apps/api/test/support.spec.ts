import { existsSync } from 'node:fs';
import { readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type DroitsAide, HORAIRES_DEPART, lireDroitsAide, messageAbsence } from '@compta/engine';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MESSAGES } from '../src/commun/erreurs';
import { EntretienService } from '../src/entretien/entretien.service';
import { MESSAGES_FICHIERS } from '../src/fichiers/fichiers.service';
import { hacher } from '../src/securite/mots-de-passe';
import type {
  AccueilSupport,
  ConversationDuSupport,
  ConversationVue,
  ListeSupport,
} from '../src/support/conversations.service';
import type { JointVu } from '../src/support/joints.service';
import { MESSAGES_SUPPORT } from '../src/support/messages';
import { Appli, MOT_DE_PASSE_COMPTE, type Visiteur } from './appli';

// personnes et sociétés inventées
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('capture inventée'),
]);
/** Un mardi à 10 h, heure de Paris : quelqu'un répond. Et le samedi suivant : personne. */
const OUVERT = new Date('2026-12-29T09:00:00Z');
const FERME = new Date('2027-01-02T09:00:00Z');
const MINUTE = 60_000;

const refus = async (r: PromiseLike<{ status: number; body: unknown }>): Promise<unknown> => {
  const { status, body } = await r;
  return { statut: status, ...(body as { error: string; message: string }) };
};

describe('le support', () => {
  let appli: Appli;
  let admin: Visiteur;
  let camille: Visiteur;
  let paul: Visiteur;
  let s = '';
  let n = 0;

  const demander = async (v: Visiteur, texte: string, page = ''): Promise<ConversationVue> =>
    (await v.post('/support/conversations', { texte, page }).expect(200)).body as ConversationVue;
  const joindre = (v: Visiteur, nom: string, contenu: Buffer): request.Test =>
    v
      .requete('post', '/support/fichiers')
      .set('X-Filename', encodeURIComponent(nom))
      .set('Content-Type', 'application/octet-stream')
      .send(contenu);
  const coteSupport = async (v: Visiteur, id: string): Promise<ConversationDuSupport> =>
    (await v.get(`/administration/support/${id}`).expect(200)).body as ConversationDuSupport;
  const liste = async (v: Visiteur, statut = 'a_traiter'): Promise<ListeSupport> =>
    (await v.get(`/administration/support?statut=${statut}`).expect(200)).body as ListeSupport;
  const nombre = async (v: Visiteur, chemin = '/support/nouveau'): Promise<number> =>
    ((await v.get(chemin).expect(200)).body as { nombre: number }).nombre;
  const avancer = (ms: number): void => {
    appli.horloge.fixe = new Date(appli.horloge.maintenant().getTime() + ms);
  };
  const dernier = (c: ConversationVue): string => c.messages.at(-1)?.id ?? '';
  const aide = async (droits: Partial<DroitsAide>, nom: string): Promise<Visiteur> => {
    const identifiant = `equipe-${n}-${nom === 'Léa' ? 'lea' : 'noa'}@exemple.test`;
    await appli.prisma.utilisateur.create({
      data: {
        identifiant,
        nom,
        role: 'AIDE',
        droits: lireDroitsAide(droits),
        motDePasse: await hacher(MOT_DE_PASSE_COMPTE),
      },
    });
    return appli.visiteur().connecter(identifiant, MOT_DE_PASSE_COMPTE);
  };

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    n++;
    appli.horloge.fixe = null;
    await appli.prisma.conversationSupport.deleteMany();
    await appli.prisma.reglagesSupport.deleteMany();
    s = (
      (await admin.post('/societes', { nom: `Atelier ${n}` }).expect(200)).body as { id: string }
    ).id;
    camille = await appli.compte({
      identifiant: `camille-${n}@exemple.test`,
      role: 'client',
      societes: [s],
    });
    paul = await appli.compte({
      identifiant: `paul-${n}@exemple.test`,
      role: 'comptable',
      societes: [s],
    });
    appli.horloge.fixe = OUVERT;
  });

  it('une question, une réponse, puis réglée : chacun voit où on en est', async () => {
    const q = await demander(
      camille,
      '  Où est ma facture ?\nJe ne la vois plus. ',
      `/s/${s}/ventes`,
    );
    expect(q).toMatchObject({
      statut: 'a_traiter',
      messages: [{ duSupport: false, automatique: false, texte: expect.any(String), joint: null }],
    });
    expect(q.messages[0]?.texte).toBe('Où est ma facture ?\nJe ne la vois plus.');

    expect(await nombre(admin, '/administration/support/nouveau')).toBe(1);
    const recue = await liste(admin);
    expect(recue).toMatchObject({
      nombres: { a_traiter: 1, en_cours: 0, reglee: 0 },
      conversations: [
        {
          id: q.id,
          extrait: 'Où est ma facture ? Je ne la vois plus.',
          attendLe: OUVERT.toISOString(),
          auteur: { nom: `camille-${n}@exemple.test`, role: 'client' },
          societe: { id: s, nom: `Atelier ${n}` },
          prisPar: null,
        },
      ],
    });
    expect(await coteSupport(admin, q.id)).toMatchObject({ page: `/s/${s}/ventes` });

    avancer(5 * MINUTE);
    const r = (
      await admin
        .post(`/administration/support/${q.id}/messages`, { texte: 'Elle est dans l’archive.' })
        .expect(200)
    ).body as ConversationDuSupport;
    expect(r).toMatchObject({ statut: 'en_cours', attendLe: '', prisPar: { moi: true } });
    expect(await nombre(admin, '/administration/support/nouveau')).toBe(0);

    // Camille voit un chiffre, lit, et le chiffre s'en va
    expect(await nombre(camille)).toBe(1);
    const accueil = (await camille.get('/support').expect(200)).body as AccueilSupport;
    expect(accueil).toEqual({
      ouvert: true,
      horaires: 'du lundi au vendredi, de 9\u00a0h à 18\u00a0h',
      conversations: [
        {
          id: q.id,
          statut: 'en_cours',
          extrait: 'Elle est dans l’archive.',
          dernierLe: appli.horloge.maintenant().toISOString(),
          nonLus: 1,
        },
      ],
    });
    const lue = (await camille.get(`/support/conversations/${q.id}`).expect(200))
      .body as ConversationVue;
    // l'identifiant de connexion du super administrateur n'est pas montré
    expect(lue.messages[1]).toMatchObject({ duSupport: true, texte: 'Elle est dans l’archive.' });
    expect(JSON.stringify(lue)).not.toContain('admin');
    await camille.post(`/support/conversations/${q.id}/lu`, { message: dernier(lue) }).expect(200);
    expect(await nombre(camille)).toBe(0);

    await admin
      .put(`/administration/support/${q.id}`, { geste: 'regler', message: dernier(r) })
      .expect(200);
    expect((await liste(admin, 'reglee')).nombres).toEqual({
      a_traiter: 0,
      en_cours: 0,
      reglee: 1,
    });

    // elle réécrit : la question revient toute seule dans « à traiter », avec la même personne
    avancer(MINUTE);
    await camille.post(`/support/conversations/${q.id}/messages`, { texte: 'Merci !' }).expect(200);
    expect((await liste(admin)).conversations).toMatchObject([
      { id: q.id, extrait: 'Merci !', prisPar: { moi: true } },
    ]);
  });

  it('personne d’autre ne voit la question : ni son comptable, ni un collègue, ni l’équipe sans ce droit', async () => {
    const q = await demander(camille, 'Une question à moi');
    const capture = (await joindre(camille, 'écran.png', PNG).expect(200)).body as JointVu;
    await camille
      .post(`/support/conversations/${q.id}/messages`, { texte: '', joint: capture.id })
      .expect(200);
    const collegue = await appli.compte({
      identifiant: `alex-${n}@exemple.test`,
      role: 'client',
      societes: [s],
    });
    const introuvable = {
      statut: 404,
      error: 'not_found',
      message: MESSAGES_SUPPORT.introuvable,
    };
    for (const v of [paul, collegue]) {
      expect(((await v.get('/support').expect(200)).body as AccueilSupport).conversations).toEqual(
        [],
      );
      expect(await refus(v.get(`/support/conversations/${q.id}`))).toEqual(introuvable);
      expect(
        await refus(v.post(`/support/conversations/${q.id}/messages`, { texte: 'Coucou' })),
      ).toEqual(introuvable);
      expect(
        await refus(v.post(`/support/conversations/${q.id}/lu`, { message: dernier(q) })),
      ).toEqual(introuvable);
      expect(await refus(v.get(`/support/fichiers/${capture.id}`))).toMatchObject({ statut: 404 });
      await v.get(`/administration/support/${q.id}`).expect(403);
    }
    const sansDroit = await aide({ voirComme: true, journal: true }, 'Noa');
    const confie = { statut: 403, error: 'forbidden', message: MESSAGES.aide };
    for (const r of [
      sansDroit.get('/administration/support'),
      sansDroit.get('/administration/support/nouveau'),
      sansDroit.get(`/administration/support/${q.id}`),
      sansDroit.post(`/administration/support/${q.id}/messages`, { texte: 'Bonjour' }),
      sansDroit.put(`/administration/support/${q.id}`, { geste: 'rouvrir' }),
    ])
      expect(await refus(r)).toEqual(confie);
    expect(await refus(sansDroit.get(`/support/fichiers/${capture.id}`))).toMatchObject({
      statut: 404,
    });
    expect(await refus(joindre(sansDroit, 'écran.png', PNG))).toMatchObject({ statut: 403 });
    // et avec le droit, elle voit la question et la capture, mais pas les réglages
    const avecDroit = await aide({ support: true }, 'Léa');
    expect((await coteSupport(avecDroit, q.id)).messages).toHaveLength(2);
    await avecDroit.get(`/support/fichiers/${capture.id}`).expect(200);
    await avecDroit.get('/administration/support/reglages').expect(403);
    await avecDroit.post('/administration/support/reglages/essai').expect(403);
    expect((await coteSupport(admin, q.id)).messages).toHaveLength(2);
  });

  it('on ne répond pas à deux : le premier s’en occupe, l’autre doit prendre la main', async () => {
    const lea = await aide({ support: true }, 'Léa');
    const noa = await aide({ support: true }, 'Noa');
    const q = await demander(camille, 'Au secours');
    const [un, deux] = await Promise.all(
      [lea, noa].map((v) =>
        v.post(`/administration/support/${q.id}/messages`, { texte: 'J’arrive' }),
      ),
    );
    expect([un?.status, deux?.status].sort()).toEqual([200, 409]);
    const [gagnante, perdante, nom] = un?.status === 200 ? [lea, noa, 'Léa'] : [noa, lea, 'Noa'];
    expect((un?.status === 409 ? un : deux)?.body).toEqual({
      error: 'prise',
      message: MESSAGES_SUPPORT.prise(nom),
    });
    const vue = await coteSupport(perdante, q.id);
    expect(vue.messages).toHaveLength(2);
    expect(vue.prisPar).toMatchObject({ nom, moi: false });

    // elle prend la main, puis répond ; l'autre l'apprend si son écran date d'avant
    const depuis = vue.prisPar?.id ?? null;
    const prise = (
      await perdante
        .put(`/administration/support/${q.id}`, { geste: 'prendre', depuis })
        .expect(200)
    ).body as ConversationDuSupport;
    expect(prise.prisPar?.moi).toBe(true);
    await perdante
      .post(`/administration/support/${q.id}/messages`, { texte: 'Je reprends' })
      .expect(200);
    expect(
      await refus(
        gagnante.put(`/administration/support/${q.id}`, { geste: 'prendre', depuis: null }),
      ),
    ).toMatchObject({ statut: 409, error: 'prise' });
    // la cliente voit les deux prénoms
    const lue = (await camille.get(`/support/conversations/${q.id}`).expect(200))
      .body as ConversationVue;
    expect(
      lue.messages
        .map((m) => m.nom)
        .slice(1)
        .sort(),
    ).toEqual(['Léa', 'Noa']);
  });

  it('un message arrivé entre-temps n’est jamais enterré', async () => {
    const q = await demander(camille, 'Un');
    const vue = await coteSupport(admin, q.id);
    avancer(MINUTE);
    await camille.post(`/support/conversations/${q.id}/messages`, { texte: 'Deux' }).expect(200);
    const regler = (message: string): request.Test =>
      admin.put(`/administration/support/${q.id}`, { geste: 'regler', message });
    expect(await refus(regler(dernier(vue)))).toEqual({
      statut: 409,
      error: 'nouveau',
      message: MESSAGES_SUPPORT.nouveau,
    });
    expect(await refus(regler('inconnu'))).toMatchObject({ statut: 409 });
    await regler(dernier(await coteSupport(admin, q.id))).expect(200);

    // même chose du côté de Camille : lire le premier message ne marque pas le second comme lu
    const un = (
      await admin.post(`/administration/support/${q.id}/messages`, { texte: 'A' }).expect(200)
    ).body as ConversationVue;
    await admin.post(`/administration/support/${q.id}/messages`, { texte: 'B' }).expect(200);
    await camille.post(`/support/conversations/${q.id}/lu`, { message: dernier(un) }).expect(200);
    expect(await nombre(camille)).toBe(1);
    // l'attente se compte depuis le premier message sans réponse
    avancer(MINUTE);
    const debut = appli.horloge.maintenant().toISOString();
    await camille.post(`/support/conversations/${q.id}/messages`, { texte: 'C' }).expect(200);
    avancer(MINUTE);
    await camille.post(`/support/conversations/${q.id}/messages`, { texte: 'D' }).expect(200);
    expect((await coteSupport(admin, q.id)).attendLe).toBe(debut);
  });

  it('personne n’est là : une réponse automatique, une seule', async () => {
    appli.horloge.fixe = FERME;
    const q = await demander(camille, 'Bonjour ?');
    expect(q.messages).toMatchObject([
      { duSupport: false },
      { duSupport: true, automatique: true, nom: '', texte: messageAbsence(HORAIRES_DEPART) },
    ]);
    // elle ne compte pas comme une réponse
    expect(q.statut).toBe('a_traiter');
    expect(await nombre(camille)).toBe(0);
    expect((await liste(admin)).conversations[0]?.extrait).toBe('Bonjour ?');
    const ecrire = async (texte: string): Promise<number> =>
      (
        (await camille.post(`/support/conversations/${q.id}/messages`, { texte }).expect(200))
          .body as ConversationVue
      ).messages.filter((m) => m.automatique).length;
    avancer(MINUTE);
    expect(await ecrire('Allô')).toBe(1);
    avancer(24 * 60 * MINUTE);
    expect(await ecrire('Toujours personne')).toBe(2);

    // le super administrateur se dit absent, avec sa phrase, même en pleine journée
    const reglages = {
      horaires: { jours: [2, 1], de: '08:30', a: '12:00' },
      absent: true,
      message: ' Je reviens lundi. ',
      adresses: [],
      site: '',
    };
    const enregistres = (await admin.put('/administration/support/reglages', reglages).expect(200))
      .body as Record<string, unknown>;
    expect(enregistres).toMatchObject({
      horaires: { jours: [1, 2], de: '08:30', a: '12:00' },
      absent: true,
      message: 'Je reviens lundi.',
    });
    appli.horloge.fixe = OUVERT;
    expect((await demander(camille, 'Et là ?')).messages.at(-1)).toMatchObject({
      automatique: true,
      texte: 'Je reviens lundi.',
    });
    expect((await camille.get('/support').expect(200)).body).toMatchObject({
      ouvert: false,
      horaires: 'le lundi et le mardi, de 8\u00a0h\u00a030 à 12\u00a0h',
    });
    await admin.put('/administration/support/reglages', { ...reglages, absent: false }).expect(200);
    expect((await demander(camille, 'Et maintenant ?')).messages).toHaveLength(1);
  });

  it('refuse des réglages faux', async () => {
    const bons = {
      horaires: { jours: [1], de: '09:00', a: '18:00' },
      absent: false,
      message: '',
      adresses: [],
      site: '',
    };
    const essayer = (o: object): Promise<unknown> =>
      refus(admin.put('/administration/support/reglages', { ...bons, ...o }));
    expect(await essayer({ horaires: { jours: [], de: '09:00', a: '18:00' } })).toMatchObject({
      statut: 400,
      message: MESSAGES_SUPPORT.horaires,
    });
    expect(await essayer({ adresses: ['paul@exemple.test', 'paul'] })).toMatchObject({
      statut: 400,
      message: MESSAGES_SUPPORT.adresse('paul'),
    });
    for (const site of ['javascript:alert(1)', 'http://compta.exemple.test', 'compta'])
      expect(await essayer({ site })).toMatchObject({
        statut: 400,
        message: MESSAGES_SUPPORT.site,
      });
    expect(await appli.prisma.reglagesSupport.count()).toBe(0);
    expect(
      (
        await admin
          .put('/administration/support/reglages', {
            ...bons,
            site: 'https://compta.exemple.test/admin?x=1',
            adresses: [' Paul@Exemple.test', 'paul@exemple.test', ''],
          })
          .expect(200)
      ).body,
    ).toMatchObject({ site: 'https://compta.exemple.test', adresses: ['paul@exemple.test'] });
  });

  it('un compte en lecture seule écrit au support ; « Voir comme » regarde sans rien écrire', async () => {
    const lecteur = await appli.compte({
      identifiant: `lise-${n}@exemple.test`,
      role: 'client',
      societes: [s],
      lecture: true,
    });
    const q = await demander(lecteur, 'Je ne peux rien modifier, c’est normal ?');
    await joindre(lecteur, 'écran.png', PNG).expect(200);
    // la société est retrouvée, même sans page
    expect((await coteSupport(admin, q.id)).societe?.id).toBe(s);

    const { id } = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: `camille-${n}@exemple.test` },
    });
    const sienne = await demander(camille, 'Ma question');
    const vue = appli.visiteur();
    vue.jeton = (
      (await admin.post('/auth/voir-comme', { compte: id }).expect(200)).body as { jeton: string }
    ).jeton;
    expect(
      ((await vue.get('/support').expect(200)).body as AccueilSupport).conversations,
    ).toHaveLength(1);
    const regarde = { statut: 403, error: 'regarde', message: MESSAGES.tuRegardes };
    for (const r of [
      vue.post('/support/conversations', { texte: 'À sa place' }),
      vue.post(`/support/conversations/${sienne.id}/messages`, { texte: 'À sa place' }),
      vue.post(`/support/conversations/${sienne.id}/lu`, { message: dernier(sienne) }),
      joindre(vue, 'écran.png', PNG),
    ])
      expect(await refus(r)).toEqual(regarde);
  });

  it('le super administrateur et son équipe répondent, ils ne s’écrivent pas à eux-mêmes', async () => {
    const lea = await aide({ support: true }, 'Léa');
    for (const v of [admin, lea])
      for (const r of [v.get('/support'), v.post('/support/conversations', { texte: 'Moi ?' })])
        expect(await refus(r)).toEqual({
          statut: 403,
          error: 'support',
          message: MESSAGES_SUPPORT.repondsLaBas,
        });
  });

  it('la page et la société annoncées ne sont gardées que si elles sont vraies', async () => {
    const autre = (
      (await admin.post('/societes', { nom: 'Ailleurs' }).expect(200)).body as { id: string }
    ).id;
    const sans = await appli.compte({ identifiant: `sans-${n}@exemple.test`, role: 'comptable' });
    // une société qui n'est pas à lui : elle n'est pas nommée
    const q = await demander(sans, 'Bonjour', `/s/${autre}/ventes`);
    expect((await coteSupport(admin, q.id)).societe).toBeNull();
    const faux = await demander(camille, 'Bonjour', 'https://ailleurs.exemple.test/s/main');
    expect(await coteSupport(admin, faux.id)).toMatchObject({ page: '', societe: { id: s } });
  });

  it('les captures : images et PDF seulement, au vrai contenu, une seule fois', async () => {
    const type = { statut: 400, error: 'unsupported_type' };
    expect(await refus(joindre(camille, 'page.html', Buffer.from('<b>')))).toEqual({
      ...type,
      message: MESSAGES_SUPPORT.type,
    });
    expect(await refus(joindre(camille, 'facture.xml', Buffer.from('<a/>')))).toMatchObject(type);
    expect(await refus(joindre(camille, 'faux.png', Buffer.from('<script>')))).toEqual({
      ...type,
      message: MESSAGES_FICHIERS.contenu,
    });
    const capture = (await joindre(camille, 'écran.png', PNG).expect(200)).body as JointVu;
    expect(capture).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{32}\.png$/) as string,
      nom: 'écran.png',
      taille: PNG.length,
    });
    const envoyer = (v: Visiteur): request.Test =>
      v.post('/support/conversations', { joint: capture.id });
    // tant qu'elle n'est pas envoyée, elle n'est qu'à elle
    await camille.get(`/support/fichiers/${capture.id}`).expect(200);
    await admin.get(`/support/fichiers/${capture.id}`).expect(404);
    expect(await refus(envoyer(paul))).toMatchObject({
      statut: 400,
      message: MESSAGES_SUPPORT.joint,
    });
    const q = (await envoyer(camille).expect(200)).body as ConversationVue;
    expect(q.messages[0]).toMatchObject({ texte: '', joint: capture });
    expect((await liste(admin)).conversations[0]?.extrait).toBe('écran.png');
    expect(await refus(envoyer(camille))).toMatchObject({ statut: 400 });
    // ni la question de Paul ni la seconde de Camille n'ont été gardées à moitié
    expect(await appli.prisma.conversationSupport.count()).toBe(1);

    const servie = await admin.get(`/support/fichiers/${capture.id}`).expect(200);
    expect(servie.headers).toMatchObject({
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
    });
    expect(servie.headers['content-security-policy']).toContain('sandbox');
    expect(await refus(camille.post('/support/conversations', { texte: '  ' }))).toMatchObject({
      statut: 400,
      message: MESSAGES_SUPPORT.vide,
    });
    await camille.post('/support/conversations', { texte: 'a'.repeat(4001) }).expect(400);
  });

  it('le ménage : les captures jamais envoyées, et celles d’un compte supprimé', async () => {
    const dossier = join(appli.dossier, 'support');
    await appli.prisma.fichierSupport.deleteMany();
    for (const f of await readdir(dossier))
      await utimes(join(dossier, f), new Date(0), new Date(0));
    await appli.app.get(EntretienService).menage();
    const envoyee = (await joindre(camille, 'a.png', PNG).expect(200)).body as JointVu;
    const oubliee = (await joindre(camille, 'b.png', PNG).expect(200)).body as JointVu;
    await camille.post('/support/conversations', { joint: envoyee.id }).expect(200);
    await writeFile(join(dossier, 'note.txt'), 'pas une capture');
    const menage = (jours: number): Promise<{ captures: number }> =>
      appli.app.get(EntretienService).menage(new Date(Date.now() + jours * 24 * 60 * MINUTE));
    expect((await menage(0)).captures).toBe(0);
    expect((await menage(2)).captures).toBe(1);
    expect(existsSync(join(dossier, oubliee.id))).toBe(false);
    expect(existsSync(join(dossier, envoyee.id))).toBe(true);

    await admin.delete(`/comptes/camille-${n}@exemple.test`).expect(200);
    expect(await appli.prisma.conversationSupport.count()).toBe(0);
    expect((await menage(2)).captures).toBe(1);
    expect(existsSync(join(dossier, envoyee.id))).toBe(false);
    expect(existsSync(join(dossier, 'note.txt'))).toBe(true);
  });

  it('freine qui écrit beaucoup, sans freiner les réponses', async () => {
    const q = await demander(camille, 'Un');
    for (let i = 0; i < 9; i++) await demander(camille, `Question ${i}`);
    const trop = { statut: 429, error: 'rate', message: MESSAGES_SUPPORT.trop };
    expect(await refus(camille.post('/support/conversations', { texte: 'Encore' }))).toEqual(trop);
    // elle peut toujours continuer une conversation
    await camille.post(`/support/conversations/${q.id}/messages`, { texte: 'Suite' }).expect(200);
    for (let i = 0; i < 25; i++) await joindre(admin, 'a.png', PNG).expect(200);
    for (let i = 0; i < 20; i++) await joindre(camille, 'a.png', PNG).expect(200);
    expect(await refus(joindre(camille, 'a.png', PNG))).toEqual(trop);
  });
});
