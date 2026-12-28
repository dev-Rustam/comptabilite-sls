import { deflateSync } from 'node:zlib';
import type { ConfigModeles, Dossier } from '@compta/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyserPdf, texteDesPages } from '../src/lecture/pdf';
import { Appli, type Visiteur } from './appli';

/** Un vrai PNG uni, de la taille voulue. */
function png(largeur: number, hauteur: number): Buffer {
  const crc = (b: Buffer): number => {
    let c = ~0;
    for (const o of b) {
      c ^= o;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const bloc = (type: string, d: Buffer): Buffer => {
    const corps = Buffer.concat([Buffer.from(type, 'latin1'), d]);
    const tete = Buffer.alloc(4);
    tete.writeUInt32BE(d.length);
    const fin = Buffer.alloc(4);
    fin.writeUInt32BE(crc(corps));
    return Buffer.concat([tete, corps, fin]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largeur, 0);
  ihdr.writeUInt32BE(hauteur, 4);
  ihdr.set([8, 2], 8);
  const ligne = Buffer.concat([Buffer.from([0]), Buffer.alloc(largeur * 3, 0x55)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloc('IHDR', ihdr),
    bloc('IDAT', deflateSync(Buffer.concat(Array.from({ length: hauteur }, () => ligne)))),
    bloc('IEND', Buffer.alloc(0)),
  ]);
}

describe('le modèle de facture', () => {
  let appli: Appli;
  let admin: Visiteur;
  let clientA: Visiteur;
  let lecteurA: Visiteur;
  let a: string;
  let b: string;

  // société, client et montants inventés
  const facture = (o: object = {}): object => ({
    numero: 'F-2026-0001',
    client: 'Menuiserie Exemple',
    date: '2026-03-12',
    echeance: '2026-04-11',
    taux: 20,
    lignes: [{ desc: 'Vanne essai', qte: 3, pu: 33.33 }],
    ...o,
  });
  const complet = (logoId: string): ConfigModeles => ({
    actif: 'm2',
    versions: [
      { cle: 'm1', couleur: '#111111' },
      {
        cle: 'm2',
        police: 'classique',
        couleur: '#1f4e79',
        entete: 'bandeau',
        titrePlace: 'gauche',
        clientPlace: 'gauche',
        tableau: 'zebre',
        logo: { id: logoId, name: 'logo.png' },
        logoPlace: 'centre',
        logoLargeur: 32.5,
        logoFond: false,
        titres: { desc: 'Prestation', qte: 'Nb', pu: 'Prix', tva: 'Taux', total: 'Montant' },
        colonneTva: true,
        conditions: { actif: true, particuliers: true, texte: 'Payable sous 15 jours.' },
        iban: { actif: false, particuliers: false, texte: '' },
        penalites: { actif: true, particuliers: false, texte: 'Pénalités de retard en vigueur.' },
        escompte: { actif: false, particuliers: false, texte: "Pas d'escompte." },
        message: { actif: true, particuliers: true, texte: 'Merci de votre confiance.' },
      },
    ],
  });
  const lire = async (qui: Visiteur, societe: string, chemin: string) => {
    const r = await qui
      .get(`/societes/${societe}/${chemin}/pdf`)
      .buffer(true)
      .parse((reponse, fin) => {
        const morceaux: Buffer[] = [];
        reponse.on('data', (m: Buffer) => morceaux.push(m));
        reponse.on('end', () => fin(null, Buffer.concat(morceaux)));
      });
    const octets = r.body as Buffer;
    const texte =
      r.status === 200 ? texteDesPages((await analyserPdf(octets, 5, false)).pages ?? []) : '';
    return {
      statut: r.status,
      texte,
      image: octets.toString('latin1').includes('/Subtype /Image'),
    };
  };
  const logoDe = async (qui: Visiteur, societe: string, image = png(40, 20)): Promise<string> =>
    ((await qui.deposer(societe, 'logo.png', image).expect(200)).body as { id: string }).id;

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    const creer = async (nom: string): Promise<string> =>
      ((await admin.post('/societes', { nom }).expect(200)).body as { id: string }).id;
    a = await creer('Société A');
    b = await creer('Société B');
    clientA = await appli.compte({
      identifiant: 'modele-a@exemple.fr',
      role: 'client',
      societes: [a],
    });
    lecteurA = await appli.compte({
      identifiant: 'modele-lecture@exemple.fr',
      role: 'client',
      societes: [a],
      lecture: true,
    });
  });
  afterAll(() => appli.fermer());

  it('garde le modèle et ses anciennes versions, à l’identique', async () => {
    const modeles = complet(await logoDe(clientA, a));
    await clientA.put(`/societes/${a}/reglages/modeles`, modeles).expect(200);
    for (const vider of [false, true]) {
      if (vider) await appli.redis.client.flushdb();
      const d = (await clientA.get(`/societes/${a}/dossier`).expect(200)).body as Dossier;
      expect(d.modeles).toEqual(modeles);
    }
    // une nouvelle liste remplace l'ancienne en entier
    const court = { actif: 'classique', versions: [{ cle: 'm1', couleur: '#111111' }] };
    await clientA.put(`/societes/${a}/reglages/modeles`, court).expect(200);
    const d = (await clientA.get(`/societes/${a}/dossier`).expect(200)).body as Dossier;
    expect(d.modeles).toEqual(court);
  });

  it('chaque facture sort avec sa version, et les autres comme avant', async () => {
    await clientA.put(`/societes/${a}/reglages/modeles`, complet(await logoDe(clientA, a)));
    const poser = (id: string, o: object = {}) =>
      clientA.put(`/societes/${a}/donnees/factures/${id}`, facture(o)).expect(200);
    await poser('ancienne');
    await poser('nouvelle', { modele: 'm2' });
    await poser('particulier', { modele: 'm2', clientGenre: 'particulier' });
    await clientA
      .put(`/societes/${a}/donnees/devis/devis1`, { ...facture({ modele: 'm2' }), numero: 'D-1' })
      .expect(200);

    const ancienne = await lire(clientA, a, 'factures/ancienne');
    expect(ancienne.texte).toContain('Désignation');
    expect(ancienne.texte).toContain("Pas d'escompte pour paiement anticipé");
    expect(ancienne.image).toBe(false);

    const nouvelle = await lire(clientA, a, 'factures/nouvelle');
    for (const t of ['Prestation', 'Montant', 'Payable sous 15 jours.', 'Pénalités de retard'])
      expect(nouvelle.texte).toContain(t);
    expect(nouvelle.texte).not.toMatch(/escompte/);
    expect(nouvelle.image).toBe(true);
    // les montants ne dépendent pas du modèle : 3 × 33,33 = 99,99 ; TVA 20,00 ; TTC 119,99
    for (const f of [ancienne, nouvelle])
      for (const montant of ['99,99', '20,00', '119,99']) expect(f.texte).toContain(montant);

    const particulier = await lire(clientA, a, 'factures/particulier');
    expect(particulier.texte).toContain('Payable sous 15 jours.');
    expect(particulier.texte).not.toContain('Pénalités');
    const devis = await lire(clientA, a, 'devis/devis1');
    expect(devis.texte).toContain('Bon pour accord');
    expect(devis.texte).not.toContain('Pénalités');

    const d = (await clientA.get(`/societes/${a}/dossier`).expect(200)).body as Dossier;
    expect(d.factures.find((f) => f.id === 'particulier')).toMatchObject({
      modele: 'm2',
      clientGenre: 'particulier',
    });
    // le modèle disparu, la facture sort quand même
    await clientA.put(`/societes/${a}/reglages/modeles`, {}).expect(200);
    expect((await lire(clientA, a, 'factures/nouvelle')).texte).toContain('Désignation');
  });

  it('un logo d’une autre société, trop grand ou absent n’est jamais dessiné', async () => {
    const chezB = await logoDe(admin, b);
    const geant = await logoDe(clientA, a, png(1601, 1));
    const faux = '0'.repeat(32) + '.png';
    await clientA
      .put(`/societes/${a}/donnees/factures/logo`, facture({ modele: 'm2' }))
      .expect(200);
    for (const [id, vu] of [
      [chezB, false],
      [geant, false],
      [faux, false],
      ['../../etc/passwd', false],
      [await logoDe(clientA, a), true],
    ] as const) {
      await clientA.put(`/societes/${a}/reglages/modeles`, complet(id)).expect(200);
      const r = await lire(clientA, a, 'factures/logo');
      expect([r.statut, r.image], id).toEqual([200, vu]);
    }
  });

  it('refuse un modèle impossible, un lecteur et une autre société', async () => {
    const adresse = `/societes/${a}/reglages/modeles`;
    for (const [versions, message] of [
      [[{ cle: 'm1', couleur: 'red' }], /couleur/],
      [[{ cle: 'm1', police: 'x' }], /n’existe pas/],
      [[{ cle: 'm1', message: { texte: 'x'.repeat(601) } }], /trop long/],
      [[{ couleur: '#111111' }], /version/],
      ['m1', /versions/],
    ] as const) {
      const r = await clientA.put(adresse, { actif: 'm1', versions }).expect(400);
      expect(r.body).toMatchObject({ error: 'modele' });
      expect((r.body as { message: string }).message).toMatch(message);
    }
    await lecteurA.put(adresse, { actif: 'classique' }).expect(403);
    await clientA.put(`/societes/${b}/reglages/modeles`, { actif: 'classique' }).expect(403);
    expect((await lire(clientA, b, 'factures/x')).statut).toBe(403);
  });
});
