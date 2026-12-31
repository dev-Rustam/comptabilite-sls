import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Appli, type Visiteur } from './appli';

describe('ventilation, suivi et historique des documents', () => {
  let appli: Appli;
  let admin: Visiteur;
  let a = '';
  let b = '';
  let base = '';

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    a = (await admin.post('/societes', { nom: 'Atelier Ventilé' }).expect(200)).body.id as string;
    b = (await admin.post('/societes', { nom: 'Autre Atelier' }).expect(200)).body.id as string;
    base = `/societes/${a}/donnees`;
    await admin
      .put(`${base}/achats/a1`, {
        type: 'france',
        date: '2026-03-03',
        fournisseur: 'Fournitures Exemple',
        ht: 100,
        tva: 20,
      })
      .expect(200);
    await admin
      .put(`${base}/banque/b1`, { date: '2026-03-05', libelle: 'CB ESSAI', montant: -120 })
      .expect(200);
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('range chaque ligne en décimal exact et la rend telle quelle', async () => {
    const ventilation = [
      { compte: '6063', libelle: 'Vis', ht: 33.33 },
      { compte: '6241', ht: 66.67 },
    ];
    await admin.patch(`${base}/achats/a1`, { ventilation, suivi: 'pret' }).expect(200);
    const lu = (await admin.get(`${base}/achats/a1`).expect(200)).body;
    expect(lu).toMatchObject({ ventilation, suivi: 'pret' });
    const lignes = await appli.prisma.achatVentilation.findMany({
      where: { societeId: a, achatId: 'a1' },
      orderBy: { rang: 'asc' },
    });
    expect(lignes.map((l) => [l.compte, l.ht?.toString(), l.extra])).toEqual([
      ['6063', '33.33', null],
      ['6241', '66.67', null],
    ]);
  });

  it('refuse une ventilation fausse, même envoyée directement, et n’écrit rien', async () => {
    const avant = (await admin.get(`${base}/achats/a1`)).body;
    const faux = async (chemin: string, donnees: object): Promise<string> => {
      const r = await admin.patch(`${base}/${chemin}`, donnees).expect(400);
      return r.body.error as string;
    };
    const L = (compte: string, ht: unknown, tva?: number) => ({ compte, ht, tva });
    expect(await faux('achats/a1', { ventilation: [L('6063', 50), L('6241', 49.99)] })).toBe(
      'ventilation',
    );
    expect(await faux('achats/a1', { ventilation: [L('707', 100)] })).toBe('ventilation');
    expect(await faux('achats/a1', { ventilation: [L('000', 100)] })).toBe('ventilation');
    expect(await faux('achats/a1', { ventilation: [L('6063', '100')] })).toBe('ventilation');
    expect(await faux('achats/a1', { ventilation: 'tout' })).toBe('ventilation');
    expect(await faux('banque/b1', { ventilation: [L('6063', 90, 30)] })).toBe('ventilation');
    expect(await faux('achats/a1', { suivi: 'nimporte' })).toBe('invalid_argument');
    expect(await faux('achats/a1', { remarque: 12 })).toBe('invalid_argument');
    expect((await admin.get(`${base}/achats/a1`)).body).toEqual(avant);
  });

  it('dit qui a fait quoi, du plus récent au plus ancien', async () => {
    await admin.patch(`${base}/achats/a1`, { remarque: 'à revoir' }).expect(200);
    await admin.patch(`${base}/achats/a1`, { suivi: 'archive' }).expect(200);
    // rien de changé : rien à dire
    await admin.patch(`${base}/achats/a1`, { suivi: 'archive' }).expect(200);
    // toute la TVA est gardée malgré la règle : la décision se retrouve
    await admin.patch(`${base}/achats/a1`, { tvaFacture: 20 }).expect(200);
    const H = (await admin.get(`/societes/${a}/historique/achats/a1`).expect(200)).body as {
      le: string;
      par: string;
      action: string;
    }[];
    expect(H.map((h) => h.action)).toEqual([
      'Modifié : TVA',
      'Rangé dans « Archivé »',
      'Modifié : note',
      'Rangé dans « Prêt » · Modifié : ventilation',
      'Créé',
    ]);
    expect(H.every((h) => h.par && !Number.isNaN(Date.parse(h.le)))).toBe(true);
    await admin.get(`/societes/${a}/historique/salaries/s1`).expect(400);
  });

  it('l’historique d’une société reste invisible aux autres comptes', async () => {
    expect((await admin.get(`/societes/${b}/historique/achats/a1`).expect(200)).body).toEqual([]);
    const client = await appli.compte({
      identifiant: 'client-ventile',
      role: 'client',
      societes: [b],
    });
    await client.get(`/societes/${b}/historique/achats/a1`).expect(200);
    await client.get(`/societes/${a}/historique/achats/a1`).expect(403);
    const anonyme = appli.visiteur();
    await anonyme.get(`/societes/${a}/historique/achats/a1`).expect(401);
  });
});
