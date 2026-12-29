import { lireDroitsAide } from '@compta/engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hacher } from '../src/securite/mots-de-passe';
import { AvisService, type CoteAvis, DELAI_AVIS_MS } from '../src/support/avis.service';
import type { ConversationVue } from '../src/support/conversations.service';
import type { VueReglages } from '../src/support/support.controller';
import { Appli, type Visiteur } from './appli';
import { FausseBoite, lisible } from './faux-smtp';

// personnes, sociétés, adresses et mot de passe inventés
const PASSE = 'mot-de-passe-de-la-boite-inventee';
const BOITE = 'support@exemple.test';
const SITE = 'https://compta.exemple.test';
const QUESTION = 'QUESTION-CONFIDENTIELLE-8c2f';
const REPONSE = 'REPONSE-CONFIDENTIELLE-51aa';

describe('les mails du support', () => {
  let boite: FausseBoite;
  let appli: Appli;
  let admin: Visiteur;
  let s = '';
  let n = 0;
  let camille: Visiteur;
  const mailCamille = (): string => `camille-${n}@exemple.test`;

  const demander = async (texte = QUESTION): Promise<string> =>
    (
      (await camille.post('/support/conversations', { texte, page: `/s/${s}` }).expect(200))
        .body as ConversationVue
    ).id;
  const ecrire = async (id: string): Promise<ConversationVue> =>
    (await camille.post(`/support/conversations/${id}/messages`, { texte: QUESTION }).expect(200))
      .body as ConversationVue;
  const repondre = async (id: string): Promise<ConversationVue> =>
    (await admin.post(`/administration/support/${id}/messages`, { texte: REPONSE }).expect(200))
      .body as ConversationVue;
  const prevenir = (id: string, cote: CoteAvis): Promise<number> =>
    appli.app.get(AvisService).prevenir(id, cote);
  const regler = async (o: { adresses?: string[]; site?: string }): Promise<VueReglages> =>
    (
      await admin
        .put('/administration/support/reglages', {
          horaires: { jours: [1, 2, 3, 4, 5, 6, 7], de: '00:00', a: '23:59' },
          absent: false,
          message: '',
          adresses: [],
          site: SITE,
          ...o,
        })
        .expect(200)
    ).body as VueReglages;
  const reglages = async (): Promise<VueReglages> =>
    (await admin.get('/administration/support/reglages').expect(200)).body as VueReglages;

  beforeAll(async () => {
    boite = await FausseBoite.ouvrir(PASSE);
    appli = await Appli.demarrer({
      COMPTA_MAIL_SERVEUR: '127.0.0.1',
      COMPTA_MAIL_PORT: String(boite.port),
      COMPTA_MAIL_ADRESSE: BOITE,
      COMPTA_MAIL_MOT_DE_PASSE: PASSE,
    });
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
    await boite.fermer();
  });
  beforeEach(async () => {
    n++;
    boite.mails.length = 0;
    boite.refusees.clear();
    await appli.prisma.conversationSupport.deleteMany();
    s = (
      (await admin.post('/societes', { nom: `Atelier <${n}>` }).expect(200)).body as { id: string }
    ).id;
    camille = await appli.compte({ identifiant: mailCamille(), role: 'client', societes: [s] });
    await regler({ adresses: ['rustine@exemple.test'] });
  });

  it('prévient le support une fois, avec un lien, sans répéter la question', async () => {
    const id = await demander();
    expect(await prevenir(id, 'support')).toBe(1);
    expect(boite.mails).toMatchObject([{ de: BOITE, a: ['rustine@exemple.test'] }]);
    const texte = lisible(boite.mails[0] as never);
    expect(texte).toContain(`Support : ${mailCamille()} attend une réponse`);
    expect(texte).toContain(`${SITE}/ouvrir#/admin/support/${id}`);
    expect(texte).toContain('Auto-Submitted: auto-generated');
    // le nom de la société ne devient jamais du code dans la page du mail
    expect(texte).toContain(`Atelier &#60;${n}&#62;`);
    expect(boite.mails[0]?.brut + texte).not.toContain(QUESTION);

    // elle insiste : pas de second mail tant que personne n'est venu lire
    const insiste = await ecrire(id);
    expect(await prevenir(id, 'support')).toBe(0);
    await admin
      .post(`/administration/support/${id}/lu`, { message: insiste.messages.at(-1)?.id })
      .expect(200);
    expect(await prevenir(id, 'support')).toBe(0);
    await ecrire(id);
    expect(await prevenir(id, 'support')).toBe(1);
    expect(boite.mails).toHaveLength(2);
  });

  it('ne prévient de rien quand le message est déjà lu, répondu ou effacé', async () => {
    const lue = await demander();
    const { messages } = (await camille.get(`/support/conversations/${lue}`).expect(200))
      .body as ConversationVue;
    await admin.post(`/administration/support/${lue}/lu`, { message: messages[0]?.id }).expect(200);
    const repondue = await demander();
    await repondre(repondue);
    for (const id of [lue, repondue, 'inconnue']) expect(await prevenir(id, 'support')).toBe(0);
    expect(boite.mails).toEqual([]);
  });

  it('prévient la personne quand on lui a répondu, sans répéter la réponse', async () => {
    const id = await demander();
    const r = await repondre(id);
    expect(await prevenir(id, 'auteur')).toBe(1);
    expect(boite.mails).toMatchObject([{ de: BOITE, a: [mailCamille()] }]);
    const texte = lisible(boite.mails[0] as never);
    expect(texte).toContain('Le support a répondu à ta question');
    expect(texte).toContain(`${SITE}/ouvrir#aide`);
    for (const secret of [QUESTION, REPONSE]) expect(texte).not.toContain(secret);
    // l'identifiant du super administrateur n'y est pas non plus
    expect(texte).not.toMatch(/\badmin\b/);

    await repondre(id);
    expect(await prevenir(id, 'auteur')).toBe(0);
    await camille
      .post(`/support/conversations/${id}/lu`, { message: r.messages.at(-1)?.id })
      .expect(200);
    // la première est lue, la seconde attend encore
    expect(await prevenir(id, 'auteur')).toBe(1);
    // un compte bloqué ne reçoit rien
    await repondre(await demander());
    await appli.prisma.utilisateur.updateMany({
      where: { identifiant: mailCamille() },
      data: { bloqueLe: new Date() },
    });
    boite.mails.length = 0;
    const autre = await appli.prisma.conversationSupport.findFirstOrThrow({
      where: { id: { not: id } },
    });
    expect(await prevenir(autre.id, 'auteur')).toBe(0);
  });

  it('écrit à la personne qui s’en occupe, sinon à ceux qui répondent', async () => {
    const compte = async (nom: string, droits: object, bloque = false): Promise<string> =>
      (
        await appli.prisma.utilisateur.create({
          data: {
            identifiant: `${nom}-${n}@exemple.test`,
            nom,
            role: 'AIDE',
            droits: lireDroitsAide(droits),
            motDePasse: await hacher('aide'),
            bloqueLe: bloque ? new Date() : null,
          },
        })
      ).id;
    const lea = await compte('lea', { support: true });
    await compte('noa', { journal: true });
    await compte('tom', { support: true }, true);
    // sans adresse choisie : ceux qui répondent (l'identifiant « admin » n'est pas une adresse)
    expect((await regler({})).destinataires).toEqual([`lea-${n}@exemple.test`]);
    await regler({ adresses: ['rustine@exemple.test', 'bis@exemple.test'] });
    const id = await demander();
    expect(await prevenir(id, 'support')).toBe(2);
    expect(boite.mails.flatMap((m) => m.a).sort()).toEqual([
      'bis@exemple.test',
      'rustine@exemple.test',
    ]);
    boite.mails.length = 0;
    const prise = await demander();
    await appli.prisma.conversationSupport.update({
      where: { id: prise },
      data: { prisParId: lea },
    });
    expect(await prevenir(prise, 'support')).toBe(1);
    expect(boite.mails.flatMap((m) => m.a)).toEqual([`lea-${n}@exemple.test`]);
    // on lui a retiré ce droit : la question ne reste pas sans personne
    boite.mails.length = 0;
    await appli.prisma.utilisateur.update({
      where: { id: lea },
      data: { droits: lireDroitsAide({ voirComme: true }) },
    });
    await appli.prisma.conversationSupport.update({
      where: { id: prise },
      data: { mailSupport: null },
    });
    expect(await prevenir(prise, 'support')).toBe(2);
    expect(boite.mails.flatMap((m) => m.a).sort()).toEqual([
      'bis@exemple.test',
      'rustine@exemple.test',
    ]);
  });

  it('une adresse fausse n’empêche pas les autres ; si rien ne part, il réessaiera', async () => {
    await regler({ adresses: ['fausse@exemple.test', 'rustine@exemple.test'] });
    boite.refusees.add('fausse@exemple.test');
    const id = await demander();
    expect(await prevenir(id, 'support')).toBe(1);
    boite.refusees.add('rustine@exemple.test');
    const autre = await demander();
    await expect(prevenir(autre, 'support')).rejects.toThrow('refuse l’adresse du destinataire');
    expect((await reglages()).panne).toMatchObject({
      message: 'La boîte mail refuse l’adresse du destinataire.',
    });
    boite.refusees.clear();
    expect(await prevenir(autre, 'support')).toBe(2);
    expect((await reglages()).panne).toBeNull();
  });

  it('le mail d’essai part tout de suite ; sans adresse, il dit quoi faire', async () => {
    const r = await admin.post('/administration/support/reglages/essai').expect(200);
    expect(r.body).toEqual({ adresses: ['rustine@exemple.test'] });
    expect(lisible(boite.mails[0] as never)).toContain('l’envoi marche');
    await appli.prisma.utilisateur.deleteMany({ where: { role: 'AIDE' } });
    await regler({});
    expect((await admin.post('/administration/support/reglages/essai').expect(400)).body).toEqual({
      error: 'adresse',
      message: 'Ajoute d’abord une adresse à prévenir.',
    });
  });

  it('un message programme son mail, deux minutes plus tard', async () => {
    const file = appli.taches.file('courrier');
    await file.pause();
    appli.taches.automatique = true;
    try {
      const id = await demander();
      await repondre(id);
      const taches = await file.getDelayed();
      expect(taches.map((t) => t.data as unknown)).toEqual(
        expect.arrayContaining([
          { conversationId: id, cote: 'support' },
          { conversationId: id, cote: 'auteur' },
        ]),
      );
      for (const t of taches) expect(t.opts.delay).toBe(DELAI_AVIS_MS);
      // l'ouvrier fait bien partir le mail
      const deLAuteur = taches.find((t) => (t.data as { cote: string }).cote === 'auteur');
      await deLAuteur?.promote();
      await file.resume();
      for (let i = 0; i < 300 && !boite.mails.length; i++)
        await new Promise((ok) => setTimeout(ok, 10));
      expect(boite.mails.map((m) => m.a)).toEqual([[mailCamille()]]);
      // il a fini de ranger sa tâche avant qu'on vide la file
      for (let i = 0; i < 300 && (await file.getActiveCount()); i++)
        await new Promise((ok) => setTimeout(ok, 10));
    } finally {
      appli.taches.automatique = false;
      await file.resume();
      await file.obliterate({ force: true });
    }
  });
});

describe('sans boîte mail, ou mal réglée', () => {
  const lancer = async (
    env: Record<string, string>,
    verifier: (a: Appli, admin: Visiteur) => Promise<void>,
  ): Promise<void> => {
    const appli = await Appli.demarrer(env);
    try {
      const admin = await appli.admin();
      await admin
        .put('/administration/support/reglages', {
          horaires: { jours: [1], de: '09:00', a: '18:00' },
          absent: false,
          message: '',
          adresses: ['rustine@exemple.test'],
          site: '',
        })
        .expect(200);
      await verifier(appli, admin);
    } finally {
      await appli.fermer();
    }
  };

  it('le chat marche, aucun mail ne part, et l’écran dit ce qui manque', () =>
    lancer({ COMPTA_MAIL_SERVEUR: '127.0.0.1' }, async (appli, admin) => {
      appli.taches.automatique = true;
      const paul = await appli.compte({ identifiant: 'paul@exemple.test', role: 'client' });
      await paul.post('/support/conversations', { texte: 'Bonjour' }).expect(200);
      expect(await appli.taches.file('courrier').getDelayedCount()).toBe(0);
      const vue = (await admin.get('/administration/support/reglages').expect(200)).body as object;
      expect(vue).toMatchObject({
        expediteur: '',
        manquantes: ['COMPTA_MAIL_ADRESSE', 'COMPTA_MAIL_MOT_DE_PASSE'],
      });
      const essai = await admin.post('/administration/support/reglages/essai').expect(400);
      expect((essai.body as { message: string }).message).toContain('pas encore réglé');
    }));

  it('mauvais mot de passe : il le dit, sans jamais montrer le mot de passe', async () => {
    const boite = await FausseBoite.ouvrir(PASSE);
    const env = (port: number): Record<string, string> => ({
      COMPTA_MAIL_SERVEUR: '127.0.0.1',
      COMPTA_MAIL_PORT: String(port),
      COMPTA_MAIL_ADRESSE: BOITE,
      COMPTA_MAIL_MOT_DE_PASSE: 'faux-mot-de-passe-invente',
    });
    const essayer = async (admin: Visiteur): Promise<string> => {
      const r = await admin.post('/administration/support/reglages/essai').expect(502);
      expect(JSON.stringify(r.body)).not.toContain('faux-mot-de-passe-invente');
      return (r.body as { message: string }).message;
    };
    const { port } = boite;
    await lancer(env(port), async (_, admin) => {
      expect(await essayer(admin)).toContain('refuse l’adresse ou le mot de passe');
      expect(boite.mails).toEqual([]);
      await boite.fermer();
      expect(await essayer(admin)).toContain('ne répond pas');
    });
  });
});
