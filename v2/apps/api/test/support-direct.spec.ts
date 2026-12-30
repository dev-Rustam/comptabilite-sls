import type { AddressInfo } from 'node:net';
import { type DroitsAide, HORAIRES_DEPART, lireDroitsAide } from '@compta/engine';
import type { MessageEvent } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hacher } from '../src/securite/mots-de-passe';
import type { ConversationVue, NouveauSupport } from '../src/support/conversations.service';
import {
  BATTEMENT_MS,
  DUREE_LIAISON_MS,
  DirectService,
  LIAISONS_MAX,
} from '../src/support/direct.service';
import { Appli, MOT_DE_PASSE_COMPTE, type Visiteur } from './appli';

// personnes et sociétés inventées
const DU_CLIENT = '/support/direct';
const DU_SUPPORT = '/administration/support/direct';

/** Une page ouverte, reliée en direct : elle garde tout ce qu'elle reçoit. */
class Page {
  recu = '';
  fermee = false;
  private readonly arret = new AbortController();

  constructor(readonly reponse: Response) {}

  static async ouvrir(adresse: string, v: Visiteur): Promise<Page> {
    const arret = new AbortController();
    const reponse = await fetch(adresse, {
      headers: { Authorization: `Bearer ${v.jeton}` },
      signal: arret.signal,
    });
    const page = new Page(reponse);
    page.arret.signal.addEventListener('abort', () => arret.abort());
    if (reponse.status === 200) void page.lire();
    return page;
  }

  private async lire(): Promise<void> {
    const lecteur = this.reponse.body?.pipeThrough(new TextDecoderStream()).getReader();
    try {
      for (;;) {
        const morceau = await lecteur?.read();
        if (!morceau || morceau.done) break;
        this.recu += morceau.value;
      }
    } catch {
      // la page est partie
    }
    this.fermee = true;
  }

  /** Combien de fois elle a été prévenue d'un changement. */
  get changements(): number {
    return this.recu.split('data: change\n').length - 1;
  }

  fermer(): void {
    this.arret.abort();
  }
}

describe('le support en direct', () => {
  let appli: Appli;
  let admin: Visiteur;
  let camille: Visiteur;
  let sacha: Visiteur;
  let base = '';
  let n = 0;
  const pages: Page[] = [];

  const ouvrir = async (v: Visiteur, chemin: string): Promise<Page> => {
    const page = await Page.ouvrir(base + chemin, v);
    pages.push(page);
    if (page.reponse.status === 200)
      await vi.waitFor(() => expect(page.recu).toContain('data: ouvert\n'));
    return page;
  };
  const demander = async (v: Visiteur, texte: string): Promise<string> =>
    ((await v.post('/support/conversations', { texte }).expect(200)).body as ConversationVue).id;
  const nouveau = async (v: Visiteur, chemin = '/support/nouveau'): Promise<NouveauSupport> =>
    (await v.get(chemin).expect(200)).body as NouveauSupport;
  const aide = async (nom: string, droits: Partial<DroitsAide>): Promise<Visiteur> => {
    const identifiant = `${nom.toLowerCase()}-${n}@exemple.test`;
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
    await appli.app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(appli.app.getHttpServer().address() as AddressInfo).port}`;
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    n++;
    await appli.prisma.conversationSupport.deleteMany();
    await admin
      .put('/administration/support/reglages', {
        horaires: { ...HORAIRES_DEPART, jours: [1, 2, 3, 4, 5, 6, 7], de: '00:00', a: '23:59' },
        absent: false,
        message: '',
        adresses: [],
        site: '',
      })
      .expect(200);
    camille = await appli.compte({ identifiant: `camille-${n}@exemple.test`, role: 'client' });
    sacha = await appli.compte({ identifiant: `sacha-${n}@exemple.test`, role: 'client' });
  });
  afterEach(() => {
    for (const p of pages.splice(0)) p.fermer();
  });

  it('chaque message prévient aussitôt l’autre côté, et personne d’autre', async () => {
    const support = await ouvrir(admin, DU_SUPPORT);
    const client = await ouvrir(camille, DU_CLIENT);
    const autre = await ouvrir(sacha, DU_CLIENT);
    expect(client.reponse.headers.get('content-type')).toContain('text/event-stream');
    expect(client.reponse.headers.get('cache-control')).toContain('no-store');

    const id = await demander(camille, 'Une phrase à ne pas laisser passer');
    await vi.waitFor(() => expect(support.changements).toBe(1));
    // son autre onglet aussi est à jour
    await vi.waitFor(() => expect(client.changements).toBe(1));

    await admin.post(`/administration/support/${id}/messages`, { texte: 'Bonjour' }).expect(200);
    await vi.waitFor(() => expect(client.changements).toBe(2));
    await camille.post(`/support/conversations/${id}/messages`, { texte: 'Merci' }).expect(200);
    await vi.waitFor(() => expect(support.changements).toBe(3));
    await admin
      .put(`/administration/support/${id}`, { geste: 'prendre', depuis: null })
      .expect(200);
    await vi.waitFor(() => expect(client.changements).toBe(4));

    expect(autre.changements).toBe(0);
    // la liaison dit qu'il y a du nouveau, jamais quoi
    for (const p of [support, client]) expect(p.recu).not.toMatch(/phrase|Bonjour|Merci|camille/i);
  });

  it('un message refusé ne prévient personne', async () => {
    const support = await ouvrir(admin, DU_SUPPORT);
    await camille.post('/support/conversations', { texte: '   ' }).expect(400);
    await camille.post('/support/conversations/inconnue/messages', { texte: 'Oh' }).expect(404);
    await demander(camille, 'Bonjour');
    await vi.waitFor(() => expect(support.changements).toBe(1));
  });

  it('seul qui a le droit s’y relie', async () => {
    const lea = await aide('Lea', { support: true });
    const noa = await aide('Noa', { journal: true });
    const essais: [Visiteur, string, number][] = [
      [appli.visiteur(), DU_CLIENT, 401],
      [appli.visiteur(), DU_SUPPORT, 401],
      [admin, DU_CLIENT, 403],
      [lea, DU_CLIENT, 403],
      [camille, DU_SUPPORT, 403],
      [noa, DU_SUPPORT, 403],
      [lea, DU_SUPPORT, 200],
    ];
    for (const [v, chemin, statut] of essais)
      expect((await ouvrir(v, chemin)).reponse.status).toBe(statut);
  });

  it('un compte n’ouvre pas des liaisons sans fin, et une page fermée rend sa place', async () => {
    const siennes: Page[] = [];
    for (let i = 0; i < LIAISONS_MAX; i++) siennes.push(await ouvrir(camille, DU_CLIENT));
    const deTrop = await ouvrir(camille, DU_CLIENT);
    expect(deTrop.reponse.status).toBe(429);
    expect(await deTrop.reponse.json()).toMatchObject({ error: 'rate' });
    // les autres ne sont pas gênés
    expect((await ouvrir(sacha, DU_CLIENT)).reponse.status).toBe(200);
    siennes[0]?.fermer();
    await vi.waitFor(async () =>
      expect((await ouvrir(camille, DU_CLIENT)).reponse.status).toBe(200),
    );
  });

  it('ce qui vient d’arriver : le dernier message pas encore lu, et de qui', async () => {
    expect(await nouveau(camille)).toEqual({ nombre: 0, dernier: null });
    const id = await demander(camille, 'Où est\nma facture ?');
    expect(await nouveau(admin, '/administration/support/nouveau')).toEqual({
      nombre: 1,
      dernier: {
        conversation: id,
        nom: `camille-${n}@exemple.test`,
        extrait: 'Où est ma facture ?',
        creeLe: expect.any(String),
      },
    });

    // une fois lue, la question attend toujours, mais n'est plus à annoncer
    const lue = (await admin.get(`/administration/support/${id}`).expect(200))
      .body as ConversationVue;
    await admin
      .post(`/administration/support/${id}/lu`, { message: lue.messages[0]?.id })
      .expect(200);
    expect(await nouveau(admin, '/administration/support/nouveau')).toEqual({
      nombre: 1,
      dernier: null,
    });

    // du support, le client ne voit qu'un nom, jamais l'identifiant ; ici, il n'y en a pas
    await admin.post(`/administration/support/${id}/messages`, { texte: 'Un' }).expect(200);
    await admin.post(`/administration/support/${id}/messages`, { texte: 'Deux' }).expect(200);
    expect(await nouveau(camille)).toMatchObject({
      nombre: 2,
      dernier: { conversation: id, nom: '', extrait: 'Deux' },
    });
    expect(await nouveau(sacha)).toEqual({ nombre: 0, dernier: null });
  });

  it('une question déjà prise n’est annoncée qu’à qui s’en occupe', async () => {
    const lea = await aide('Lea', { support: true });
    const id = await demander(camille, 'Bonjour');
    await lea.post(`/administration/support/${id}/messages`, { texte: 'Bonjour' }).expect(200);
    await camille.post(`/support/conversations/${id}/messages`, { texte: 'Merci' }).expect(200);
    const chemin = '/administration/support/nouveau';
    expect(await nouveau(admin, chemin)).toEqual({ nombre: 1, dernier: null });
    expect(await nouveau(lea, chemin)).toMatchObject({ nombre: 1, dernier: { extrait: 'Merci' } });
  });
});

describe('la vie d’une liaison', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const suivre = (direct: DirectService): { recu: unknown[]; finie: () => boolean } => {
    const recu: unknown[] = [];
    let finie = false;
    direct
      .suivre('compte', () => true)
      .subscribe({
        next: (m: MessageEvent) => recu.push(m.data),
        complete: () => {
          finie = true;
        },
      });
    return { recu, finie: () => finie };
  };

  it('elle donne signe de vie, puis se referme pour que les droits soient recontrôlés', () => {
    const { recu, finie } = suivre(new DirectService());
    expect(recu).toEqual(['ouvert']);
    vi.advanceTimersByTime(BATTEMENT_MS);
    expect(recu).toEqual(['ouvert', 'vivant']);
    vi.advanceTimersByTime(DUREE_LIAISON_MS - BATTEMENT_MS - 1);
    expect(finie()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(finie()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('à l’arrêt de l’API, toutes se referment, et plus aucune ne s’ouvre', () => {
    const direct = new DirectService();
    const avant = suivre(direct);
    direct.onModuleDestroy();
    expect(avant.finie()).toBe(true);
    expect(suivre(direct).finie()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
