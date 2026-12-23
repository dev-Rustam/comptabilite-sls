import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Appli, type Visiteur } from './appli';

const FICHE = {
  nom: 'Dupont Marie',
  matricule: 'EMP001',
  entree: '2026-01-05',
  naissance: '1990-04-12',
  secu: '2 90 04 00 000 000 00',
  adr: '1 rue des Essais',
  ville: '75000 Paris',
  statut: 'noncadre',
  anciennete: '2024-09-02',
  repriseBulletins: 14,
  repriseConges: 8.5,
  repriseAnnee: 2026,
  repriseBrut: 4000.1,
  repriseNet: 3000.2,
  repriseImposable: 3200.55,
  repriseHeures: 303.34,
};

describe('salariés et bulletins de la v2', () => {
  let appli: Appli;
  let admin: Visiteur;
  let client: Visiteur;
  let comptable: Visiteur;
  let second: Visiteur;
  let a = '';
  let base = '';

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    a = (await admin.post('/societes', { nom: 'Atelier Paie' }).expect(200)).body.id as string;
    base = `/societes/${a}/donnees`;
    const compte = (identifiant: string, role: 'client' | 'comptable' | 'superadmin') =>
      appli.compte({ identifiant, role, societes: [a] });
    client = await compte('client-paie@exemple.test', 'client');
    comptable = await compte('comptable-paie@exemple.test', 'comptable');
    second = await compte('admin-paie@exemple.test', 'superadmin');
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('range les nouveaux champs en base et les rend tels quels', async () => {
    await client.put(`${base}/salaries/s1`, FICHE).expect(200);
    expect((await client.get(`${base}/salaries/s1`).expect(200)).body).toMatchObject(FICHE);
    const S = await appli.prisma.salarie.findFirstOrThrow({ where: { societeId: a, id: 's1' } });
    expect([S.repriseBrut?.toString(), S.repriseBulletins, S.extra]).toEqual(['4000.1', 14, null]);

    const bulletin = {
      salId: 's1',
      salarie: FICHE.nom,
      mois: '2026-03',
      net: 1500,
      netImp: 1600.12,
      heures: 151.67,
      congesAcquis: 2.5,
      congesPris: 1,
      virements: ['b1', 'b2'],
      fiche: { adr: FICHE.adr, matricule: 'EMP001', statut: 'noncadre' },
    };
    await client.put(`${base}/paie/p1`, bulletin).expect(200);
    expect((await client.get(`${base}/paie/p1`).expect(200)).body).toMatchObject(bulletin);
    const P = await appli.prisma.bulletin.findFirstOrThrow({ where: { societeId: a, id: 'p1' } });
    expect([P.congesAcquis?.toString(), P.virements, P.ficheMatricule, P.extra]).toEqual([
      '2.5',
      ['b1', 'b2'],
      'EMP001',
      null,
    ]);
  });

  it('refuse de changer un champ définitif, par toutes les routes, sauf à un super administrateur', async () => {
    const modifications = (donnees: object, op: string): object => ({
      modifications: [{ op, collection: 'salaries', id: 's1', donnees }],
    });
    for (const qui of [client, comptable]) {
      for (const r of [
        await qui.patch(`${base}/salaries/s1`, { matricule: 'EMP002' }),
        await qui.put(`${base}/salaries/s1`, { ...FICHE, entree: '2026-02-05' }),
        await qui.patch(`${base}/salaries/s1`, { naissance: '' }),
        await qui.post(
          `/societes/${a}/modifications`,
          modifications({ secu: '1 80 01 00 000 000 00' }, 'modifier'),
        ),
        await qui.post(
          `/societes/${a}/modifications`,
          modifications({ ...FICHE, matricule: '' }, 'remplacer'),
        ),
      ]) {
        expect(r.status).toBe(403);
        expect(r.body.error).toBe('definitif');
        expect(r.body.message).toContain('seul un super administrateur peut corriger');
      }
    }
    expect((await admin.get(`${base}/salaries/s1`)).body).toMatchObject(FICHE);

    // le reste se modifie, et le même numéro écrit sans espaces n'est pas un changement
    await comptable
      .patch(`${base}/salaries/s1`, { adr: '2 rue Neuve', secu: '290040000000000' })
      .expect(200);
    // un champ encore vide se remplit une fois
    await client.put(`${base}/salaries/s2`, { nom: 'Martin Paul' }).expect(200);
    await client.patch(`${base}/salaries/s2`, { matricule: 'EMP002' }).expect(200);
    expect((await client.patch(`${base}/salaries/s2`, { matricule: 'EMP003' })).status).toBe(403);

    // un super administrateur corrige une faute de frappe
    await second.patch(`${base}/salaries/s1`, { entree: '2026-01-06' }).expect(200);
    await admin.patch(`${base}/salaries/s1`, { matricule: 'EMP010' }).expect(200);
    expect((await admin.get(`${base}/salaries/s1`)).body).toMatchObject({
      entree: '2026-01-06',
      matricule: 'EMP010',
      adr: '2 rue Neuve',
    });
  });

  it('un lot refusé n’écrit rien du tout', async () => {
    const r = await client.post(`/societes/${a}/modifications`, {
      modifications: [
        { op: 'modifier', collection: 'paie', id: 'p1', donnees: { net: 1 } },
        { op: 'modifier', collection: 'salaries', id: 's1', donnees: { matricule: 'X' } },
      ],
    });
    expect(r.status).toBe(403);
    expect((await admin.get(`${base}/paie/p1`)).body).toMatchObject({ net: 1500 });
  });
});
