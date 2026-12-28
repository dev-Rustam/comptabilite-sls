import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CLIENTS_MAX,
  type Cabinet,
  type ClientCabinet,
  type EtatClient,
  MESSAGES_CABINET,
} from '../src/cabinet/cabinet.service';
import {
  type AccueilInvitation,
  INVITATION_JOURS,
  InvitationsService,
  MESSAGES_INVITATION,
  type VueInvitation,
} from '../src/cabinet/invitations.service';
import { MESSAGES_AUTH } from '../src/auth/auth.service';
import { MESSAGES_COMPTES } from '../src/comptes/comptes.service';
import { Configuration } from '../src/config/configuration';
import { empreinte } from '../src/securite/secrets';
import { Appli, type Visiteur } from './appli';

// personnes, cabinets et sociétés inventés
const MOT_DE_PASSE = 'une-phrase-inventee-77';
const JOUR = 24 * 3600e3;
type Lien = VueInvitation & { jeton: string };

describe('le comptable et ses clients', () => {
  let appli: Appli;
  let admin: Visiteur;
  let martin: Visiteur;
  let durand: Visiteur;
  let n = 0;
  /** Quelqu'un sans compte, à une adresse neuve : les limites d'un test ne gênent pas l'autre. */
  let visiteur: Visiteur;

  const nouveau = (): Visiteur => appli.visiteur(`198.51.100.${++n}`);
  const mail = (nom: string): string => `${nom}-${n}@exemple.test`;
  const cabinet = async (v = martin): Promise<Cabinet> =>
    (await v.get('/cabinet').expect(200)).body as Cabinet;
  const client = async (id: string, v = martin): Promise<ClientCabinet> => {
    const c = (await cabinet(v)).clients.find((x) => x.id === id);
    if (!c) throw new Error('client absent de la liste');
    return c;
  };
  const dossier = async (nom: string, v = martin): Promise<string> =>
    ((await v.post('/cabinet/clients', { nom }).expect(200)).body as { id: string }).id;
  const inviter = async (societeId: string | null, v = martin, nom = ''): Promise<Lien> =>
    (await v.post('/cabinet/invitations', { societeId, nom }).expect(200)).body as Lien;
  const ouvrir = (jeton: string, v = visiteur): request.Test =>
    v.get('/invitation').set('X-Invitation', jeton);
  const creerCompte = (jeton: string, corps: object, v = visiteur): request.Test =>
    v
      .requete('post', '/invitation/compte')
      .set('X-Invitation', jeton)
      .send({ motDePasse: MOT_DE_PASSE, motDePasse2: MOT_DE_PASSE, ...corps });
  const accepter = (jeton: string, v: Visiteur, societeId?: string): request.Test =>
    v
      .requete('post', '/invitation/accepter')
      .set('X-Invitation', jeton)
      .send(societeId ? { societeId } : {});
  const idDe = async (identifiant: string): Promise<string> =>
    (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant } })).id;
  const comptableDe = async (societeId: string): Promise<string | undefined> =>
    (
      await appli.prisma.rattachement.findUnique({
        where: { societeId },
        select: { acces: { select: { utilisateur: { select: { identifiant: true } } } } },
      })
    )?.acces.utilisateur.identifiant;
  /** Une entreprise inscrite seule, sans comptable. */
  const inscrite = async (nom: string): Promise<{ v: Visiteur; societe: string }> => {
    const v = nouveau();
    const r = await v
      .post('/auth/inscription', {
        nom: 'Camille Essai',
        email: mail(nom),
        societe: nom,
        motDePasse: MOT_DE_PASSE,
        motDePasse2: MOT_DE_PASSE,
      })
      .expect(200);
    v.jeton = (r.body as { jeton: string }).jeton;
    return { v, societe: (r.body as { societe: string }).societe };
  };

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    martin = await appli.compte({ identifiant: 'martin@cabinet.test', role: 'comptable' });
    durand = await appli.compte({ identifiant: 'durand@cabinet.test', role: 'comptable' });
  }, 60_000);
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(() => {
    appli.horloge.fixe = null;
    visiteur = nouveau();
  });

  it('un comptable crée un dossier, invite son client, qui choisit son mot de passe et l’ouvre', async () => {
    const id = await dossier('Boulangerie Essai');
    expect(await client(id)).toMatchObject({
      nom: 'Boulangerie Essai',
      titulaire: true,
      comptes: [],
      invitations: [],
    });
    expect(await comptableDe(id)).toBe('martin@cabinet.test');

    const lien = await inviter(id, martin, 'Camille Essai');
    expect(lien.jeton).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(lien.expireLe) - Date.parse(lien.creeLe)).toBe(INVITATION_JOURS * JOUR);
    // la liste montre l'invitation, jamais le jeton ; la base n'en garde que l'empreinte
    const vue = await client(id);
    expect(vue.invitations).toHaveLength(1);
    expect(JSON.stringify(vue)).not.toContain(lien.jeton);
    const enBase = await appli.prisma.invitation.findUniqueOrThrow({ where: { id: lien.id } });
    expect(enBase.empreinte).toBe(empreinte(lien.jeton));
    expect(JSON.stringify(enBase)).not.toContain(lien.jeton);

    expect((await ouvrir(lien.jeton).expect(200)).body as AccueilInvitation).toEqual({
      role: 'client',
      nom: 'Camille Essai',
      comptable: 'martin@cabinet.test',
      sousCompte: false,
      societe: 'Boulangerie Essai',
      expireLe: lien.expireLe,
    });
    const email = mail('camille');
    const r = await creerCompte(lien.jeton, { nom: 'Camille Essai', email }).expect(200);
    expect(r.body).toMatchObject({ societe: id });
    visiteur.jeton = (r.body as { jeton: string }).jeton;
    expect((await visiteur.get('/moi').expect(200)).body).toMatchObject({
      login: email,
      role: 'client',
      lecture: false,
      societes: [{ id, nom: 'Boulangerie Essai', comptable: 'martin@cabinet.test' }],
    });
    await visiteur.get(`/societes/${id}/dossier`).expect(200);
    // il se reconnecte avec le mot de passe qu'il a choisi
    await nouveau().connecter(email, MOT_DE_PASSE);

    // le comptable voit le compte, et l'invitation a disparu : elle a servi
    const apres = await client(id);
    expect(apres.comptes.map((c) => c.login)).toEqual([email]);
    expect(apres.invitations).toEqual([]);
    const refus = await ouvrir(lien.jeton, nouveau()).expect(410);
    expect(refus.body).toEqual({ error: 'lien', message: MESSAGES_INVITATION.finie });
    await creerCompte(lien.jeton, { nom: 'Un Autre', email: mail('autre') }, nouveau()).expect(410);
  });

  it('un compte refusé (mot de passe trop court) ne perd pas l’invitation', async () => {
    const lien = await inviter(await dossier('Atelier Essai'));
    const r = await creerCompte(lien.jeton, {
      nom: 'Camille',
      email: mail('atelier'),
      motDePasse: 'court',
      motDePasse2: 'court',
    }).expect(400);
    expect((r.body as { message: string }).message).toMatch(/10 caractères/);
    expect(
      (
        (await creerCompte(lien.jeton, { nom: '', email: mail('atelier') })).body as {
          message: string;
        }
      ).message,
    ).toBe(MESSAGES_AUTH.nom);
    await ouvrir(lien.jeton).expect(200);
    await creerCompte(lien.jeton, { nom: 'Camille', email: mail('atelier') }).expect(200);
  });

  it('deux créations en même temps avec le même lien : un seul compte', async () => {
    const id = await dossier('Garage Essai');
    const lien = await inviter(id);
    const R = await Promise.all(
      ['un', 'deux', 'trois'].map((x) =>
        creerCompte(lien.jeton, { nom: x, email: mail(x) }, nouveau()),
      ),
    );
    expect(R.map((r) => r.status).sort()).toEqual([200, 410, 410]);
    expect((await client(id)).comptes).toHaveLength(1);
  });

  it('un lien expiré, arrêté ou inventé répond pareil, et l’adresse qui insiste est bloquée', async () => {
    const id = await dossier('Fleuriste Essai');
    const expire = await inviter(id);
    const arrete = await inviter(id);
    await martin.delete(`/cabinet/invitations/${arrete.id}`).expect(200);
    expect((await client(id)).invitations.map((i) => i.id)).toEqual([expire.id]);
    const fini = { error: 'lien', message: MESSAGES_INVITATION.finie };
    expect((await ouvrir(arrete.jeton).expect(410)).body).toEqual(fini);
    appli.horloge.fixe = new Date(Date.parse(expire.expireLe) - 1000);
    await ouvrir(expire.jeton).expect(200);
    appli.horloge.fixe = new Date(Date.parse(expire.expireLe));
    expect((await ouvrir(expire.jeton).expect(410)).body).toEqual(fini);
    appli.horloge.fixe = null;
    const curieux = nouveau();
    for (let i = 0; i < 20; i++) await ouvrir('A'.repeat(43), curieux).expect(410);
    const bloque = await ouvrir(expire.jeton, curieux);
    expect(bloque.status).toBe(429);
    expect(bloque.headers['retry-after']).toBe('900');
    // quelqu'un d'autre n'est pas gêné
    await ouvrir(expire.jeton, nouveau()).expect(200);
  });

  it('une entreprise déjà inscrite confie son dossier à un comptable, une seule fois', async () => {
    const { v, societe } = await inscrite('Menuiserie');
    const autre = await inscrite('Imprimerie');
    const lien = await inviter(null, martin, 'Menuiserie');
    expect((await cabinet()).invitations.map((i) => i.id)).toContain(lien.id);
    expect((await ouvrir(lien.jeton).expect(200)).body).toMatchObject({
      societe: '',
      comptable: 'martin@cabinet.test',
    });
    // sans choisir, ou avec la société d'un autre : refusé, et le lien marche encore
    for (const choix of [undefined, autre.societe]) {
      const r = await accepter(lien.jeton, v, choix).expect(400);
      expect((r.body as { message: string }).message).toBe(MESSAGES_INVITATION.choisir);
    }
    expect(await comptableDe(autre.societe)).toBeUndefined();
    await accepter(lien.jeton, v, societe).expect(200, { societe });
    expect(await comptableDe(societe)).toBe('martin@cabinet.test');
    await martin.get(`/societes/${societe}/dossier`).expect(200);
    // le client garde son dossier
    await v.get(`/societes/${societe}/dossier`).expect(200);
    await accepter(lien.jeton, v, societe).expect(410);

    // un autre comptable ne prend pas la place : seul le super administrateur en change
    const deDurand = await inviter(null, durand);
    const r = await accepter(deDurand.jeton, v, societe).expect(400);
    expect(r.body).toEqual({
      error: 'comptable',
      message: MESSAGES_INVITATION.dejaSuivie('Menuiserie', 'martin@cabinet.test'),
    });
    await durand.get(`/societes/${societe}/dossier`).expect(403);
    // refusée, l'invitation n'a pas servi
    await ouvrir(deDurand.jeton).expect(200);
  });

  it('une invitation sans dossier crée aussi la société, reliée au comptable', async () => {
    const lien = await inviter(null);
    const sansSociete = await creerCompte(lien.jeton, { nom: 'Camille', email: mail('neuve') });
    expect(sansSociete.status).toBe(400);
    expect((sansSociete.body as { message: string }).message).toBe(MESSAGES_AUTH.noms);
    const r = await creerCompte(lien.jeton, {
      nom: 'Camille',
      email: mail('neuve'),
      societe: 'Épicerie Neuve',
      siret: '000 000 000 00018',
    }).expect(200);
    const { societe } = r.body as { societe: string };
    expect(await client(societe)).toMatchObject({
      nom: 'Épicerie Neuve',
      siret: '00000000000018',
      titulaire: true,
    });
  });

  it('un client déjà inscrit ouvre un second dossier avec le même compte', async () => {
    const { v, societe } = await inscrite('Taxi');
    const id = await dossier('Taxi Bis');
    const lien = await inviter(id);
    await accepter(lien.jeton, v).expect(200, { societe: id });
    const moi = (await v.get('/moi').expect(200)).body as { societes: { id: string }[] };
    expect(moi.societes.map((s) => s.id).sort()).toEqual([societe, id].sort());
  });

  it('une invitation de client ne donne rien à un comptable, ni celle d’un comptable à un client', async () => {
    const lien = await inviter(await dossier('Librairie Essai'));
    for (const v of [durand, admin]) {
      const r = await accepter(lien.jeton, v).expect(400);
      expect((r.body as { message: string }).message).toBe(MESSAGES_INVITATION.pourClient);
    }
    const { v } = await inscrite('Papeterie');
    const comptable = (
      await admin.post('/administration/invitations', { nom: 'Cabinet Neuf' }).expect(200)
    ).body as Lien;
    const r = await accepter(comptable.jeton, v).expect(400);
    expect((r.body as { message: string }).message).toBe(MESSAGES_INVITATION.pourComptable);
    // le compte n'a pas changé de rôle, et les deux liens marchent encore
    expect(((await v.get('/moi').expect(200)).body as { role: string }).role).toBe('client');
    await ouvrir(lien.jeton).expect(200);
    await ouvrir(comptable.jeton).expect(200);
  });

  it('le super administrateur invite un comptable, qui commence sans aucun client', async () => {
    const lien = (
      await admin.post('/administration/invitations', { nom: 'Cabinet Blanc' }).expect(200)
    ).body as Lien;
    const attente = async (): Promise<string[]> =>
      ((await admin.get('/administration/invitations').expect(200)).body as VueInvitation[]).map(
        (i) => i.id,
      );
    expect(await attente()).toContain(lien.id);
    expect((await ouvrir(lien.jeton).expect(200)).body).toMatchObject({
      role: 'comptable',
      nom: 'Cabinet Blanc',
      comptable: '',
      societe: '',
    });
    const r = await creerCompte(lien.jeton, { nom: 'Cabinet Blanc', email: mail('blanc') }).expect(
      200,
    );
    visiteur.jeton = (r.body as { jeton: string }).jeton;
    expect((await visiteur.get('/moi').expect(200)).body).toMatchObject({
      role: 'comptable',
      societes: [],
    });
    expect(await cabinet(visiteur)).toEqual({ clients: [], invitations: [] });
    expect(await attente()).not.toContain(lien.id);

    const arretee = (await admin.post('/administration/invitations', {}).expect(200)).body as Lien;
    await admin.delete(`/administration/invitations/${arretee.id}`).expect(200);
    await ouvrir(arretee.jeton).expect(410);
    // un comptable n'arrête pas l'invitation d'un autre, et le super administrateur pas celle d'un client
    const deMartin = await inviter(null);
    await durand.delete(`/cabinet/invitations/${deMartin.id}`).expect(404);
    await admin.delete(`/administration/invitations/${deMartin.id}`).expect(404);
    await ouvrir(deMartin.jeton).expect(200);
  });

  it('changer de comptable : l’ancien n’ouvre plus le dossier, ses invitations s’éteignent, le client reste', async () => {
    const id = await dossier('Restaurant Essai');
    const lien = await inviter(id);
    const email = mail('resto');
    await creerCompte(lien.jeton, { nom: 'Camille', email }).expect(200);
    const clientResto = await nouveau().connecter(email, MOT_DE_PASSE);
    const enCours = await inviter(id);
    const changer = (compte: string | null): request.Test =>
      admin.put(`/administration/societes/${id}/comptable`, { compte });

    const profil = (await admin.get(`/administration/societes/${id}`).expect(200)).body as {
      comptable: { id: string };
      comptables: { login: string }[];
    };
    expect(profil.comptable).toEqual({
      id: await idDe('martin@cabinet.test'),
      nom: 'martin@cabinet.test',
    });
    expect(profil.comptables.map((c) => c.login)).toContain('durand@cabinet.test');

    await changer(await idDe('durand@cabinet.test')).expect(200, { ok: true });
    expect(await comptableDe(id)).toBe('durand@cabinet.test');
    await martin.get(`/societes/${id}/dossier`).expect(403);
    await durand.get(`/societes/${id}/dossier`).expect(200);
    await clientResto.get(`/societes/${id}/dossier`).expect(200);
    await ouvrir(enCours.jeton).expect(410);
    await martin.post('/cabinet/invitations', { societeId: id }).expect(403);
    expect((await client(id, durand)).comptes).toHaveLength(1);

    // un compte client ne devient pas comptable de la société
    const r = await changer(await idDe('admin')).expect(400);
    expect((r.body as { message: string }).message).toBe('Choisis un compte comptable.');
    expect(await comptableDe(id)).toBe('durand@cabinet.test');
    // aucun comptable : la société tient sa comptabilité elle-même
    await changer(null).expect(200);
    expect(await comptableDe(id)).toBeUndefined();
    await durand.get(`/societes/${id}/dossier`).expect(403);
    await clientResto.get(`/societes/${id}/dossier`).expect(200);
    await admin
      .put('/administration/societes/aaaaaaaaaaaa/comptable', { compte: null })
      .expect(404);

    const motifs = (
      await appli.prisma.journalSecurite.findMany({
        where: { type: 'societe', societeId: id },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
      })
    ).map((l) => l.motif);
    expect(motifs).toEqual([
      'dossier client créé par son comptable',
      'comptable : martin@cabinet.test → durand@cabinet.test',
      'comptable : durand@cabinet.test → aucun',
    ]);
  });

  it('donner une société à un compte comptable le rattache, sauf si elle en a déjà un', async () => {
    const libre = (await admin.post('/societes', { nom: 'Pressing Libre' }).expect(200)).body as {
      id: string;
    };
    const prise = await dossier('Pressing Pris');
    const login = `renard-${n}@cabinet.test`;
    const enregistrer = (role: string, societes: string[], password = ''): request.Test =>
      admin.post('/comptes', { login, nom: 'Cabinet Renard', role, societes, password });
    const refus = await enregistrer('comptable', [libre.id, prise], MOT_DE_PASSE).expect(400);
    expect(refus.body).toEqual({
      error: 'comptable',
      message: MESSAGES_COMPTES.comptable('Pressing Pris', 'martin@cabinet.test'),
    });
    expect(await appli.prisma.utilisateur.count({ where: { identifiant: login } })).toBe(0);
    await enregistrer('comptable', [libre.id], MOT_DE_PASSE).expect(200);
    expect(await comptableDe(libre.id)).toBe(login);
    // réenregistrer le même compte ne change rien
    await enregistrer('comptable', [libre.id]).expect(200);
    expect(await comptableDe(libre.id)).toBe(login);
    // il n'est plus comptable : la société n'en a plus, mais il garde son accès
    await enregistrer('client', [libre.id]).expect(200);
    expect(await comptableDe(libre.id)).toBeUndefined();
    // redevenu comptable, puis privé de la société : le lien tombe avec l'accès
    await enregistrer('comptable', [libre.id]).expect(200);
    expect(await comptableDe(libre.id)).toBe(login);
    await enregistrer('comptable', []).expect(200);
    expect(await comptableDe(libre.id)).toBeUndefined();
    // compte supprimé : le dossier reste
    await enregistrer('comptable', [libre.id]).expect(200);
    await admin.delete(`/comptes/${login}`).expect(200);
    expect(await appli.prisma.societe.count({ where: { id: libre.id } })).toBe(1);
    expect(await comptableDe(libre.id)).toBeUndefined();
  });

  it('le comptable bloque l’accès d’un compte client, jamais celui d’un autre comptable', async () => {
    const id = await dossier('Coiffure Essai');
    const lien = await inviter(id);
    const r = await creerCompte(lien.jeton, { nom: 'Camille', email: mail('coiffure') }).expect(
      200,
    );
    visiteur.jeton = (r.body as { jeton: string }).jeton;
    const [compte] = (await client(id)).comptes;
    const bloquer = (bloque: boolean, compteId = compte?.id ?? '', v = martin): request.Test =>
      v.put(`/cabinet/clients/${id}/acces/${compteId}`, { bloque });
    await bloquer(true, compte?.id, durand).expect(403);
    await bloquer(true, await idDe('martin@cabinet.test')).expect(404);
    await bloquer(true).expect(200);
    // tout de suite, sur l'appareil déjà connecté ; rien n'est effacé
    await visiteur.get(`/societes/${id}/dossier`).expect(403);
    expect((await visiteur.get('/societes').expect(200)).body).toEqual([]);
    expect((await client(id)).comptes).toMatchObject([
      { id: compte?.id, bloque: true, droits: compte?.droits },
    ]);
    await bloquer(false).expect(200);
    await visiteur.get(`/societes/${id}/dossier`).expect(200);
    expect(
      (
        await appli.prisma.journalSecurite.findMany({
          where: { utilisateurId: compte?.id ?? '', motif: { startsWith: 'accès à la société' } },
          orderBy: { date: 'asc' },
        })
      ).map((x) => x.motif),
    ).toEqual(['accès à la société bloqué', 'accès à la société débloqué']);
  });

  it('un comptable de la v1 qui partage une société ne peut pas inviter tant qu’il n’est pas désigné', async () => {
    const { societe } = await inscrite('Partage');
    await appli.prisma.accesSociete.createMany({
      data: [
        { utilisateurId: await idDe('martin@cabinet.test'), societeId: societe },
        { utilisateurId: await idDe('durand@cabinet.test'), societeId: societe },
      ],
    });
    expect((await client(societe)).titulaire).toBe(false);
    const r = await martin.post('/cabinet/invitations', { societeId: societe }).expect(403);
    expect((r.body as { message: string }).message).toBe(MESSAGES_CABINET.titulaire);
    await admin
      .put(`/administration/societes/${societe}/comptable`, {
        compte: await idDe('martin@cabinet.test'),
      })
      .expect(200);
    expect((await client(societe)).titulaire).toBe(true);
    await durand.get(`/societes/${societe}/dossier`).expect(403);
  });

  it('nouveau client : nom obligatoire, SIRET de 14 chiffres, jamais deux fois le même', async () => {
    const refus = async (corps: object, message: string): Promise<void> => {
      const r = await martin.post('/cabinet/clients', corps).expect(400);
      expect((r.body as { message: string }).message).toBe(message);
    };
    await refus({ nom: '  ' }, MESSAGES_CABINET.nom);
    await refus({ nom: 'Traiteur', siret: '123' }, MESSAGES_CABINET.siret);
    await martin.post('/cabinet/clients', { nom: 'Traiteur', siret: '00000000000026' }).expect(200);
    await refus(
      { nom: 'Traiteur 2', siret: '000 000 000 00026' },
      MESSAGES_CABINET.deja('Traiteur'),
    );
    // un autre comptable ne sait pas que ce SIRET existe ailleurs
    await durand.post('/cabinet/clients', { nom: 'Traiteur', siret: '00000000000026' }).expect(200);
    expect(CLIENTS_MAX).toBe(200);
  });

  it('ce qui manque chez un client suit son dossier', async () => {
    const id = await dossier('Bricolage Essai');
    appli.horloge.fixe = new Date('2026-05-20T10:00:00Z');
    const etat = async (): Promise<EtatClient> =>
      (await martin.get(`/cabinet/clients/${id}/etat`).expect(200)).body as EtatClient;
    expect(await etat()).toMatchObject({ annee: 2026, points: [] });
    await martin
      .put(`/societes/${id}/donnees/banque/b-1`, {
        date: '2026-04-02',
        libelle: 'CB OUTILLAGE',
        montant: -120,
      })
      .expect(200);
    const apres = await etat();
    expect(apres.points[0]).toMatchObject({ lvl: 'bad', go: 'pieces', n: 1 });
    expect(apres.points[0]?.txt).toMatch(/^1 dépense sans facture en 2026/);
    // le même calcul que les contrôles du dossier
    const controles = (await martin.get(`/societes/${id}/calculs/controles?annee=2026`).expect(200))
      .body as { resultat: { C: { txt: string }[] } };
    expect(apres.points.map((p) => p.txt).sort()).toEqual(
      controles.resultat.C.map((c) => c.txt).sort(),
    );
  });

  it('le ménage efface les invitations finies depuis un mois', async () => {
    const lien = await inviter(null);
    const service = appli.app.get(InvitationsService);
    const fin = Date.parse(lien.expireLe);
    await service.purger(new Date(fin + 29 * JOUR));
    expect(await appli.prisma.invitation.count({ where: { id: lien.id } })).toBe(1);
    await service.purger(new Date(fin + 31 * JOUR));
    expect(await appli.prisma.invitation.count({ where: { id: lien.id } })).toBe(0);
  });

  it('création de compte fermée au public : une invitation marche quand même', async () => {
    const lien = await inviter(await dossier('Cordonnerie Essai'));
    const reglages = appli.app.get(Configuration);
    const avant = Object.getOwnPropertyDescriptor(reglages, 'inscriptionOuverte');
    Object.defineProperty(reglages, 'inscriptionOuverte', { value: false, configurable: true });
    try {
      await visiteur.post('/auth/inscription', { nom: 'X' }).expect(403);
      await creerCompte(lien.jeton, { nom: 'Camille', email: mail('cordonnerie') }).expect(200);
    } finally {
      if (avant) Object.defineProperty(reglages, 'inscriptionOuverte', avant);
      else delete (reglages as { inscriptionOuverte?: boolean }).inscriptionOuverte;
    }
  });
});
