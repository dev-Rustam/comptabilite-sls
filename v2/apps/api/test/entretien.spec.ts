import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EntretienService } from '../src/entretien/entretien.service';
import { Appli, type Visiteur } from './appli';

describe('ménage quotidien', () => {
  let appli: Appli;
  let admin: Visiteur;

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
  });

  const ilYA = (o: { jours?: number; mois?: number }): Date => {
    const d = new Date();
    if (o.mois) d.setMonth(d.getMonth() - o.mois);
    d.setDate(d.getDate() - (o.jours ?? 0));
    return d;
  };

  it('efface les sessions expirées et le journal de plus de 12 mois, rien d’autre', async () => {
    // deux autres appareils du même compte : l'un a expiré hier, l'autre expire demain
    const moi = await appli.prisma.session.findFirstOrThrow();
    const modele = {
      utilisateurId: moi.utilisateurId,
      generation: moi.generation,
      ip: '203.0.113.7',
      agent: 'essai',
    };
    await appli.prisma.session.createMany({
      data: [
        { ...modele, jeton: 'empreinte-expiree', expireLe: ilYA({ jours: 1 }) },
        { ...modele, jeton: 'empreinte-valide', expireLe: ilYA({ jours: -1 }) },
      ],
    });
    await appli.prisma.journalSecurite.deleteMany();
    await appli.prisma.journalSecurite.createMany({
      data: [
        { type: 'connexion', identifiant: 'vieux', date: ilYA({ mois: 12, jours: 2 }) },
        { type: 'connexion', identifiant: 'très vieux', date: ilYA({ mois: 30 }) },
        { type: 'connexion', identifiant: 'presque un an', date: ilYA({ mois: 12, jours: -2 }) },
        { type: 'compte', identifiant: 'récent', date: ilYA({ jours: 3 }) },
      ],
    });

    // la tâche passe par la file, comme le rendez-vous quotidien
    expect(await appli.taches.executer('entretien', 'menage', {}, 10_000)).toEqual({
      sessions: 1,
      journal: 2,
      liens: 0,
      invitations: 0,
      captures: 0,
    });

    expect(
      (await appli.prisma.session.findMany({ orderBy: { jeton: 'asc' } }))
        .map((s) => s.jeton)
        .sort(),
    ).toEqual([moi.jeton, 'empreinte-valide'].sort());
    expect(
      (await appli.prisma.journalSecurite.findMany({ orderBy: { date: 'asc' } })).map(
        (l) => l.identifiant,
      ),
    ).toEqual(['presque un an', 'récent']);
    // la session en cours marche toujours
    await admin.get('/moi').expect(200);
    // un second passage ne trouve plus rien
    expect(await appli.app.get(EntretienService).menage()).toEqual({
      sessions: 0,
      journal: 0,
      liens: 0,
      invitations: 0,
      captures: 0,
    });
  });

  it('le rendez-vous est pris une fois par jour, et le premier passage a lieu tout de suite', async () => {
    const file = appli.taches.file('entretien');
    expect(await file.getJobSchedulers()).toEqual([]);
    await appli.prisma.journalSecurite.create({
      data: { type: 'connexion', identifiant: 'vieux', date: ilYA({ mois: 14 }) },
    });
    appli.taches.automatique = true;
    try {
      appli.app.get(EntretienService).onApplicationBootstrap();
      for (
        let i = 0;
        i < 200 && (await appli.prisma.journalSecurite.count({ where: { identifiant: 'vieux' } }));
        i++
      ) {
        await new Promise((ok) => setTimeout(ok, 25));
      }
      expect(await appli.prisma.journalSecurite.count({ where: { identifiant: 'vieux' } })).toBe(0);
      expect(
        (await file.getJobSchedulers()).map((r) => ({ nom: r.key, toutesLes: Number(r.every) })),
      ).toEqual([{ nom: 'menage', toutesLes: 24 * 3600 * 1000 }]);
    } finally {
      appli.taches.automatique = false;
      await file.removeJobScheduler('menage');
    }
  });
});
