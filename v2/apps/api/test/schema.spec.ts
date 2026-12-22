import { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { versDecimal, versDecimaux, versNombre } from '../src/prisma/decimal';
import { prisma as commandePrisma } from './preparation';

const databaseUrl = inject('databaseUrl');
const base = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

// sociétés inventées, propres à ce fichier de tests
const A = 'aaaaaaaaaa01';
const B = 'bbbbbbbbbb02';

beforeAll(async () => {
  await base.societe.createMany({
    data: [
      { id: A, nom: 'Atelier Exemple SAS', siret: '00000000000018' },
      { id: B, nom: 'Boutique Essai SARL', siret: '00000000000026' },
    ],
  });
});

afterAll(async () => {
  await base.societe.deleteMany({ where: { id: { in: [A, B] } } });
  await base.utilisateur.deleteMany({ where: { identifiant: { endsWith: '@exemple.test' } } });
  await base.$disconnect();
});

describe('migrations', () => {
  it('les migrations donnent exactement le schéma Prisma', () => {
    // sort avec le code 2 (et lève une erreur) s'il reste une différence
    const sortie = commandePrisma(
      [
        'migrate',
        'diff',
        '--from-url',
        databaseUrl,
        '--to-schema-datamodel',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      databaseUrl,
    );
    expect(sortie).toContain('No difference detected');
  });
});

describe('montants', () => {
  it('garde chaque montant à l’identique, sans arrondi caché', async () => {
    const montants = [
      0.1 + 0.2,
      1.005,
      2.675,
      1e-7,
      123456789.12,
      -0.015,
      1 / 3,
      1234.5,
      0,
      -4521.37,
    ];
    await base.ligneBanque.createMany({
      data: montants.map((montant, i) => ({
        societeId: A,
        id: `bmontant${i}`,
        date: '2026-01-15',
        libelle: `Opération ${i}`,
        montant: versDecimal(montant),
      })),
    });
    const lues = await base.ligneBanque.findMany({
      where: { societeId: A, id: { startsWith: 'bmontant' } },
    });
    expect(lues).toHaveLength(montants.length);
    for (const [i, attendu] of montants.entries()) {
      const lu = lues.find((l) => l.id === `bmontant${i}`)?.montant;
      // le décimal stocké est exactement l'écriture décimale du nombre…
      expect(lu?.toString()).toBe(new Prisma.Decimal(String(attendu)).toString());
      // … et redonne le même nombre au moment du calcul
      expect(Object.is(versNombre(lu), attendu)).toBe(true);
    }
  });

  it('additionne en décimal exact dans la base', async () => {
    await base.ligneBanque.createMany({
      data: [
        { societeId: B, id: 'bsomme1', montant: '0.10' },
        { societeId: B, id: 'bsomme2', montant: '0.20' },
      ],
    });
    const total = await base.ligneBanque.aggregate({
      where: { societeId: B, id: { startsWith: 'bsomme' } },
      _sum: { montant: true },
    });
    // en flottants, 0,1 + 0,2 donne 0,30000000000000004
    expect(total._sum.montant?.toString()).toBe('0.3');
  });

  it('distingue « vide » de « zéro »', async () => {
    await base.bulletin.createMany({
      data: [
        { societeId: A, id: 'paievide', mois: '2026-01', brut: 2000, net: 1560, cotSal: null },
        { societeId: A, id: 'paiezero', mois: '2026-01', brut: 2000, net: 2000, cotSal: 0 },
      ],
    });
    const vide = await base.bulletin.findUniqueOrThrow({
      where: { societeId_id: { societeId: A, id: 'paievide' } },
    });
    const zero = await base.bulletin.findUniqueOrThrow({
      where: { societeId_id: { societeId: A, id: 'paiezero' } },
    });
    expect(vide.cotSal).toBeNull();
    expect(zero.cotSal?.toNumber()).toBe(0);
  });

  it('garde les listes : relances, montants lus sur une pièce, conventions', async () => {
    await base.facture.create({
      data: {
        societeId: A,
        id: 'flistes',
        numero: 'F-2026-0001',
        relances: ['2026-02-01', '2026-03-01'],
      },
    });
    await base.piece.create({
      data: {
        societeId: A,
        id: 'plistes',
        montants: versDecimaux([120, 100, 19.99]),
        fiable: null,
      },
    });
    await base.societe.update({ where: { id: A }, data: { idcc: ['573', '1596'] } });

    const facture = await base.facture.findUniqueOrThrow({
      where: { societeId_id: { societeId: A, id: 'flistes' } },
    });
    const piece = await base.piece.findUniqueOrThrow({
      where: { societeId_id: { societeId: A, id: 'plistes' } },
    });
    const societe = await base.societe.findUniqueOrThrow({ where: { id: A } });
    expect(facture.relances).toEqual(['2026-02-01', '2026-03-01']);
    expect(piece.montants.map((m) => m.toNumber())).toEqual([120, 100, 19.99]);
    expect(piece.fiable).toBeNull();
    expect(piece.texte).toBeNull();
    expect(societe.idcc).toEqual(['573', '1596']);
  });
});

describe('cloisonnement par société', () => {
  it('le même identifiant peut exister dans deux sociétés, pas deux fois dans la même', async () => {
    await base.client.create({ data: { societeId: A, id: 'cmeme', nom: 'Client de A' } });
    await base.client.create({ data: { societeId: B, id: 'cmeme', nom: 'Client de B' } });
    await expect(
      base.client.create({ data: { societeId: A, id: 'cmeme', nom: 'Doublon' } }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const deA = await base.client.findMany({ where: { societeId: A, id: 'cmeme' } });
    expect(deA.map((c) => c.nom)).toEqual(['Client de A']);
  });

  it('refuse une donnée rattachée à une société inconnue', async () => {
    await expect(
      base.produit.create({
        data: { societeId: 'inconnue0000', id: 'p1', nom: 'Produit orphelin' },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('supprimer une société supprime toutes ses données, et seulement les siennes', async () => {
    const C = 'cccccccccc03';
    await base.societe.create({ data: { id: C, nom: 'Société à supprimer' } });
    await base.facture.create({
      data: {
        societeId: C,
        id: 'fsuppr',
        numero: 'F-2026-0009',
        lignes: { create: [{ rang: 0, desc: 'Prestation', qte: 2, pu: 150.5 }] },
      },
    });
    await base.facture.create({
      data: {
        societeId: B,
        id: 'fsuppr',
        numero: 'F-2026-0001',
        lignes: { create: [{ rang: 0, desc: 'Vente', qte: 1, pu: 80 }] },
      },
    });
    await base.salarie.create({
      data: {
        societeId: C,
        id: 'ssuppr',
        nom: 'Camille Exemple',
        visites: {
          create: [{ k: 'v1', rang: 0, date: '2026-01-10', type: 'Visite à la demande' }],
        },
      },
    });
    await base.bulletin.create({
      data: {
        societeId: C,
        id: 'bsuppr',
        mois: '2026-01',
        detail: { create: { brut: 295.44, net: 233.03 } },
        lignes: {
          create: [{ rang: 0, g: 'Santé', lab: 'Prévoyance', base: 295.44, ts: 0.248, s: 0.73 }],
        },
      },
    });
    await base.fichier.create({
      data: {
        id: '0123456789abcdef0123456789abcdef.pdf',
        societeId: C,
        mime: 'application/pdf',
        taille: 1024,
      },
    });
    await base.utilisateur.create({
      data: {
        identifiant: 'client-c@exemple.test',
        motDePasse: 'hachage-de-test',
        acces: { create: [{ societeId: C }, { societeId: B }] },
      },
    });

    await base.societe.delete({ where: { id: C } });

    expect(await base.facture.count({ where: { societeId: C } })).toBe(0);
    expect(await base.factureLigne.count({ where: { societeId: C } })).toBe(0);
    expect(await base.salarie.count({ where: { societeId: C } })).toBe(0);
    expect(await base.visiteMedicale.count({ where: { societeId: C } })).toBe(0);
    expect(await base.bulletin.count({ where: { societeId: C } })).toBe(0);
    expect(await base.bulletinDetail.count({ where: { societeId: C } })).toBe(0);
    expect(await base.bulletinLigne.count({ where: { societeId: C } })).toBe(0);
    expect(await base.fichier.count({ where: { societeId: C } })).toBe(0);
    // le compte reste, avec son seul accès à l'autre société
    const compte = await base.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'client-c@exemple.test' },
      include: { acces: true },
    });
    expect(compte.acces.map((a) => a.societeId)).toEqual([B]);
    // la société B n'a rien perdu
    expect(await base.factureLigne.count({ where: { societeId: B, factureId: 'fsuppr' } })).toBe(1);
  });
});

describe('comptes', () => {
  it('un identifiant de connexion est unique', async () => {
    await base.utilisateur.create({
      data: { identifiant: 'unique@exemple.test', motDePasse: 'hachage-de-test' },
    });
    await expect(
      base.utilisateur.create({
        data: { identifiant: 'unique@exemple.test', motDePasse: 'autre-hachage' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('un nouveau compte est un client, sans lecture seule ni double authentification', async () => {
    const compte = await base.utilisateur.create({
      data: { identifiant: 'defauts@exemple.test', motDePasse: 'hachage-de-test' },
    });
    expect(compte).toMatchObject({
      role: 'CLIENT',
      principal: false,
      lecture: false,
      generation: 1,
      totpActif: false,
      inscrit: false,
    });
  });

  it('supprimer un compte ferme ses sessions et retire ses codes de secours', async () => {
    const compte = await base.utilisateur.create({
      data: {
        identifiant: 'sessions@exemple.test',
        motDePasse: 'hachage-de-test',
        sessions: {
          create: [
            { jeton: 'empreinte-de-test-1', generation: 1, expireLe: new Date('2030-01-01') },
          ],
        },
        codesSecours: { create: [{ hachage: 'empreinte-code-1' }] },
      },
    });
    await base.utilisateur.delete({ where: { id: compte.id } });
    expect(await base.session.count({ where: { utilisateurId: compte.id } })).toBe(0);
    expect(await base.codeSecours.count({ where: { utilisateurId: compte.id } })).toBe(0);
  });
});
