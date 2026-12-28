import { type Dossier, LIEN_DEPOTS_MAX, type Piece, messagesLien } from '@compta/engine';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DepotsService } from '../src/depots/depots.service';
import { LectureService } from '../src/lecture/lecture.service';
import { rapprocher } from '../src/rapprochement/rapprochement';
import { empreinte } from '../src/securite/secrets';
import { Appli, type Visiteur } from './appli';

// personnes, commerces et montants inventés
const SAISIE = { nom: 'Camille Essai', moyen: 'perso', ttc: '24,50', motif: 'repas' };
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from('JFIF\0'),
  Buffer.alloc(200, 1),
]);
const HEURE = 3600e3;

interface Lien {
  id: string;
  jeton: string;
  nom: string;
  expireLe: string;
  depots: number;
}

describe('liens temporaires de dépôt', () => {
  let appli: Appli;
  let admin: Visiteur;
  let clientA: Visiteur;
  let lecteurA: Visiteur;
  let clientB: Visiteur;
  let a: string;
  let b: string;
  let n = 0;
  /** Quelqu'un sans compte, à une adresse neuve : les essais ratés d'un test ne gênent pas l'autre. */
  let salarie: Visiteur;

  const creer = async (personne = ''): Promise<Lien> =>
    (await clientA.post(`/societes/${a}/liens-depot`, { personne }).expect(200)).body as Lien;
  const ouvrir = (jeton: string, v = salarie): request.Test =>
    v.get('/depot').set('X-Depot', jeton);
  const envoyer = (
    jeton: string,
    o: { saisie?: unknown; nom?: string; octets?: Buffer; v?: Visiteur } = {},
  ): request.Test =>
    (o.v ?? salarie)
      .requete('post', '/depot')
      .set('X-Depot', jeton)
      .set('X-Depot-Saisie', encodeURIComponent(JSON.stringify(o.saisie ?? SAISIE)))
      .set('X-Filename', encodeURIComponent(o.nom ?? 'ticket.jpg'))
      .set('Content-Type', 'application/octet-stream')
      .send(o.octets ?? JPEG);
  const dossier = async (id = a): Promise<Dossier> =>
    (await admin.get(`/societes/${id}/dossier`).expect(200)).body as Dossier;

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    const societe = async (nom: string): Promise<string> =>
      ((await admin.post('/societes', { nom }).expect(200)).body as { id: string }).id;
    a = await societe('Atelier Dépôt');
    b = await societe('Société Voisine');
    clientA = await appli.compte({
      identifiant: 'lien-a@exemple.fr',
      role: 'client',
      societes: [a],
    });
    clientB = await appli.compte({
      identifiant: 'lien-b@exemple.fr',
      role: 'client',
      societes: [b],
    });
    lecteurA = await appli.compte({
      identifiant: 'lien-lecture@exemple.fr',
      role: 'comptable',
      societes: [a],
      lecture: true,
    });
    await clientA.put(`/societes/${a}/donnees/salaries/s1`, { nom: 'ESSAI Camille' }).expect(200);
  });
  beforeEach(() => {
    salarie = appli.visiteur(`203.0.113.${100 + n++}`);
  });
  afterAll(() => appli.fermer());

  it('un salarié dépose sans compte, et ne voit que le nom de la société', async () => {
    const lien = await creer('salarie:s1');
    expect(lien).toMatchObject({ nom: 'ESSAI Camille', depots: 0 });
    // 24 heures, à la minute près
    expect(new Date(lien.expireLe).getTime() - Date.now()).toBeGreaterThan(24 * HEURE - 60_000);
    expect(new Date(lien.expireLe).getTime() - Date.now()).toBeLessThanOrEqual(24 * HEURE);

    expect((await ouvrir(lien.jeton).expect(200)).body).toEqual({
      societe: 'Atelier Dépôt',
      nom: 'ESSAI Camille',
      expireLe: lien.expireLe,
    });
    // le nom du lien l'emporte sur celui qui serait envoyé ; rien de ce qui est rangé n'est rendu
    const r = await envoyer(lien.jeton, { saisie: { ...SAISIE, nom: 'Quelqu’un d’autre' } });
    expect([r.status, r.body]).toEqual([200, { recu: true }]);
    const p = (await dossier()).pieces.find((x) => x.name === 'ticket.jpg');
    expect(p).toMatchObject({
      mime: 'image/jpeg',
      depot: {
        qui: { genre: 'salarie', id: 's1', nom: 'ESSAI Camille' },
        moyen: 'perso',
        ttc: 24.5,
        motif: 'repas',
      },
    });
    const fichier = await appli.prisma.fichier.findUniqueOrThrow({ where: { id: p?.fileId } });
    expect(fichier).toMatchObject({ societeId: a, deposePar: 'lien ' + lien.id });

    // le lien ne donne aucun autre droit : ni lire le fichier, ni la société
    const curieux = appli.visiteur(salarie.ip);
    curieux.jeton = lien.jeton;
    for (const chemin of [`/fichiers/${p?.fileId}`, `/societes/${a}/dossier`, '/moi'])
      await curieux.get(chemin).set('X-Depot', lien.jeton).expect(401);
  });

  it('sans personne choisie, chacun écrit son nom et il est reconnu', async () => {
    const lien = await creer();
    expect((await ouvrir(lien.jeton)).body).toMatchObject({ nom: '' });
    await envoyer(lien.jeton, { nom: 'a.jpg' }).expect(200);
    await envoyer(lien.jeton, { nom: 'b.jpg', saisie: { ...SAISIE, nom: 'Passage' } }).expect(200);
    const { pieces } = await dossier();
    expect(pieces.find((p) => p.name === 'a.jpg')?.depot?.qui).toMatchObject({ id: 's1' });
    expect(pieces.find((p) => p.name === 'b.jpg')?.depot?.qui).toEqual({
      genre: 'autre',
      id: '',
      nom: 'Passage',
    });
    const L = (await clientA.get(`/societes/${a}/liens-depot`).expect(200)).body as Lien[];
    expect(L.find((l) => l.id === lien.id)).toMatchObject({ depots: 2, nom: '' });
    // la liste ne redonne jamais le lien, et la base n'en garde que l'empreinte
    expect(JSON.stringify(L)).not.toContain(lien.jeton);
    const enBase = await appli.prisma.lienDepot.findUniqueOrThrow({ where: { id: lien.id } });
    expect(enBase.empreinte).toBe(empreinte(lien.jeton));
    expect(JSON.stringify(enBase)).not.toContain(lien.jeton);
  });

  it('le ticket illisible est complété par ce qui a été tapé, puis cherche son paiement', async () => {
    const jour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
    await clientA
      .put(`/societes/${a}/donnees/banque/b-lien`, {
        date: jour,
        libelle: 'CB BRASSERIE INVENTEE',
        montant: -31.4,
      })
      .expect(200);
    const lien = await creer('salarie:s1');
    const lecture = appli.app.get(LectureService);
    const lire = async (nom: string, moyen: string): Promise<Piece | undefined> => {
      await envoyer(lien.jeton, { nom, saisie: { ...SAISIE, moyen, ttc: '31,40' } }).expect(200);
      const id = (await dossier()).pieces.find((p) => p.name === nom)?.id ?? '';
      await lecture.lirePiece(a, id, 'depot', null);
      return (await dossier()).pieces.find((p) => p.id === id);
    };
    expect(await lire('perso.jpg', 'perso')).toMatchObject({ status: 'lue', ttc: 31.4 });
    expect((await lire('carte.jpg', 'carte'))?.bankId).toBe('b-lien');
  });

  it('refuse une saisie incomplète ou un faux fichier, sans compter le dépôt', async () => {
    const lien = await creer();
    const avant = (await dossier()).pieces.length;
    const fichiers = await appli.prisma.fichier.count();
    for (const [o, statut, message] of [
      [{ saisie: { ...SAISIE, ttc: '' } }, 400, messagesLien.montant],
      [{ saisie: { ...SAISIE, moyen: 'autre' } }, 400, messagesLien.moyen],
      [{ saisie: { ...SAISIE, nom: '' } }, 400, messagesLien.nom],
      [{ saisie: ['x'] }, 400, 'Saisie non valable'],
      [{ nom: 'tableau.xlsx' }, 400, messagesLien.fichier],
      [{ nom: 'page.html' }, 400, /Seuls les PDF/],
      [{ nom: 'faux.pdf' }, 400, /ne correspond pas/],
      [{ octets: Buffer.alloc(21 * 1024 * 1024, 1) }, 413, /trop lourd/],
    ] as const) {
      const r = await envoyer(lien.jeton, o);
      expect(r.status, String(message)).toBe(statut);
      expect((r.body as { message: string }).message).toMatch(message);
    }
    expect((await dossier()).pieces).toHaveLength(avant);
    expect(await appli.prisma.fichier.count()).toBe(fichiers);
    expect(await appli.prisma.lienDepot.findUnique({ where: { id: lien.id } })).toMatchObject({
      depots: 0,
    });
  });

  it('un lien arrêté, expiré, plein ou inventé ne marche plus', async () => {
    const arrete = await creer();
    await clientB.delete(`/societes/${a}/liens-depot/${arrete.id}`).expect(403);
    await clientB.delete(`/societes/${b}/liens-depot/${arrete.id}`).expect(404);
    await ouvrir(arrete.jeton).expect(200);
    await clientA.delete(`/societes/${a}/liens-depot/${arrete.id}`).expect(200);

    const expire = await creer();
    const { id } = expire;
    await appli.prisma.lienDepot.update({ where: { id }, data: { expireLe: new Date() } });
    for (const jeton of [arrete.jeton, expire.jeton, 'x'.repeat(43), 'court', '']) {
      for (const r of [await ouvrir(jeton), await envoyer(jeton)])
        expect([r.status, r.body]).toEqual([410, { error: 'lien', message: messagesLien.fini }]);
    }
    const L = (await clientA.get(`/societes/${a}/liens-depot`)).body as Lien[];
    expect(L.map((l) => l.id)).not.toEqual(expect.arrayContaining([arrete.id]));
    expect(L.map((l) => l.id)).not.toEqual(expect.arrayContaining([expire.id]));

    // deux envois en même temps sur la dernière place : un seul passe
    const plein = await creer();
    await appli.prisma.lienDepot.update({
      where: { id: plein.id },
      data: { depots: LIEN_DEPOTS_MAX - 1 },
    });
    const v = appli.visiteur('203.0.113.200');
    const deux = await Promise.all([envoyer(plein.jeton, { v }), envoyer(plein.jeton, { v })]);
    expect(deux.map((r) => r.status).sort()).toEqual([200, 410]);

    // un mois plus tard, le ménage les efface
    const depots = appli.app.get(DepotsService);
    expect(await depots.purger(new Date(Date.now() + 29 * 24 * HEURE))).toBe(0);
    expect(await depots.purger(new Date(Date.now() + 32 * 24 * HEURE))).toBeGreaterThan(3);
  });

  it('l’adresse qui essaie des liens au hasard est bloquée un moment', async () => {
    const lien = await creer();
    for (let i = 0; i < 20; i++) await ouvrir('z'.repeat(43)).expect(410);
    const r = await ouvrir(lien.jeton).expect(429);
    expect(r.headers['retry-after']).toBe('900');
    // les autres adresses ne sont pas gênées
    await ouvrir(lien.jeton, appli.visiteur('203.0.113.201')).expect(200);
  });

  it('seul un compte qui peut écrire dans la société crée un lien', async () => {
    const chemin = `/societes/${a}/liens-depot`;
    await lecteurA.post(chemin, {}).expect(403);
    await lecteurA.get(chemin).expect(200);
    await clientB.post(chemin, {}).expect(403);
    await clientB.get(chemin).expect(403);
    await appli.visiteur().post(chemin, {}).expect(401);
    const inconnu = await clientA.post(chemin, { personne: 'salarie:absent' }).expect(400);
    expect(inconnu.body).toMatchObject({ error: 'personne' });
    // une page d'un autre site ne peut pas déposer
    const lien = await creer();
    const r = await envoyer(lien.jeton).unset('X-Compta');
    expect(r.status).toBe(403);
  });

  it('payé avec son argent : le rapprochement automatique n’y touche pas', () => {
    const ticket = (moyen: 'carte' | 'perso') => ({
      cfg: {},
      banque: [{ id: 'b1', date: '2026-05-12', libelle: 'CB BRASSERIE', montant: -24.5 }],
      pieces: [
        {
          id: 'p1',
          status: 'lue',
          ttc: 24.5,
          date: '2026-05-12',
          depot: { qui: { genre: 'autre', id: '', nom: 'A' }, moyen, ttc: 24.5 },
        },
      ],
    });
    const lancer = (moyen: 'carte' | 'perso'): number =>
      rapprocher(ticket(moyen) as unknown as Dossier).rattachees;
    expect([lancer('carte'), lancer('perso')]).toEqual([1, 0]);
  });
});
