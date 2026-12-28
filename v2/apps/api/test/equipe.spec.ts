import {
  type Droits,
  type Dossier,
  PROFILS_CABINET,
  PROFILS_CLIENT,
  REFUS_DROITS,
  lireDroits,
  plafonner,
  profilsSousCompte,
} from '@compta/engine';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MESSAGES_ADMINISTRATION } from '../src/administration/administration.service';
import { MESSAGES_AUTH } from '../src/auth/auth.service';
import { MESSAGES_AUTORISATIONS } from '../src/cabinet/autorisations.service';
import type { Cabinet, EtatClient } from '../src/cabinet/cabinet.service';
import { type Equipe, MESSAGES_EQUIPE } from '../src/cabinet/equipe.service';
import { MESSAGES_INVITATION } from '../src/cabinet/invitations.service';
import { MESSAGES_SOUS_COMPTES, type SousComptes } from '../src/cabinet/sous-comptes.service';
import { Appli, MOT_DE_PASSE_COMPTE, type Visiteur } from './appli';
import { ecrireDossier, jeuComplet } from './jeux';

// personnes, cabinets et sociétés inventés
const { essentiel, suivi } = PROFILS_CLIENT;
const MOT_DE_PASSE = 'une-phrase-inventee-77';
const RIEN = lireDroits({});
interface Societe {
  id: string;
  droits?: Droits;
  donnePar?: string;
}

describe('les équipes : collaborateurs du cabinet, sous-comptes d’un client', () => {
  let appli: Appli;
  let admin: Visiteur;
  let martin: Visiteur;
  let durand: Visiteur;
  let n = 0;
  /** Un dossier suivi par Martin, et son client. */
  let s = '';
  let camille: Visiteur;
  let ip = 0;

  const idDe = async (identifiant: string): Promise<string> =>
    (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant } })).id;
  const mail = (nom: string): string => `${nom}-${n}@exemple.test`;
  const dossier = async (nom: string, v = martin): Promise<string> =>
    ((await v.post('/cabinet/clients', { nom }).expect(200)).body as { id: string }).id;
  const visiteur = (): Visiteur => appli.visiteur(`198.51.100.${++ip}`);
  const invitation = (v: Visiteur, jeton: string, chemin: string, corps: object): request.Test =>
    v.requete('post', `/invitation/${chemin}`).set('X-Invitation', jeton).send(corps);
  /** Crée le compte d'une personne invitée, et la rend connectée. */
  const creer = async (jeton: string, nom: string): Promise<{ v: Visiteur; id: string }> => {
    const v = visiteur();
    const r = await invitation(v, jeton, 'compte', {
      nom,
      email: mail(nom.toLowerCase()),
      motDePasse: MOT_DE_PASSE,
      motDePasse2: MOT_DE_PASSE,
    }).expect(200);
    v.jeton = (r.body as { jeton: string }).jeton;
    return { v, id: await idDe(mail(nom.toLowerCase())) };
  };
  const jetonDe = async (r: request.Test): Promise<string> =>
    ((await r.expect(200)).body as { jeton: string }).jeton;
  const collaborateur = async (nom: string, droits: Droits, clients = [s]) => {
    const c = await creer(
      await jetonDe(martin.post('/cabinet/equipe/invitations', { nom, droits })),
      nom,
    );
    if (clients.length) await martin.put(`/cabinet/equipe/${c.id}`, { clients }).expect(200);
    return c;
  };
  const inviterSousCompte = (droits: unknown, v = camille, nom = ''): request.Test =>
    v.post(`/societes/${s}/sous-comptes/invitations`, { nom, droits });
  const sousCompte = async (nom: string, droits: Droits) =>
    creer(await jetonDe(inviterSousCompte(droits)), nom);
  const societes = async (v: Visiteur): Promise<Societe[]> =>
    ((await v.get('/moi').expect(200)).body as { societes: Societe[] }).societes;
  const droitsDe = async (v: Visiteur): Promise<Droits | undefined> =>
    (await societes(v)).find((x) => x.id === s)?.droits;
  const autoriser = (droits: Droits): request.Test =>
    martin.put(`/cabinet/clients/${s}/acces/${camilleId}`, { droits });
  let camilleId = '';
  const refus = async (r: PromiseLike<{ status: number; body: unknown }>): Promise<unknown> => {
    const { status, body } = await r;
    return { statut: status, ...(body as { error: string; message: string }) };
  };
  const motifs = async (utilisateurId: string): Promise<(string | null)[]> =>
    (
      await appli.prisma.journalSecurite.findMany({
        where: { utilisateurId, type: 'compte' },
        orderBy: { date: 'asc' },
      })
    ).map((x) => x.motif);

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    martin = await appli.compte({ identifiant: 'martin@cabinet.test', role: 'comptable' });
    durand = await appli.compte({ identifiant: 'durand@cabinet.test', role: 'comptable' });
  }, 60_000);
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    n++;
    s = await dossier(`Client ${n}`);
    const c = await creer(
      await jetonDe(martin.post('/cabinet/invitations', { societeId: s })),
      'Camille',
    );
    camille = c.v;
    camilleId = c.id;
  });

  describe('les collaborateurs du cabinet', () => {
    it('un nouveau ne voit aucun client ; le comptable les lui confie un par un', async () => {
      const autre = await dossier(`Autre client ${n}`);
      const { v, id } = await collaborateur('Sacha', PROFILS_CABINET.saisie.droits, []);
      expect(await societes(v)).toEqual([]);
      expect(((await v.get('/cabinet').expect(200)).body as Cabinet).clients).toEqual([]);
      await v.get(`/societes/${s}/dossier`).expect(403);

      await martin.put(`/cabinet/equipe/${id}`, { clients: [s] }).expect(200);
      expect(await societes(v)).toMatchObject([
        { id: s, droits: PROFILS_CABINET.saisie.droits, donnePar: 'martin@cabinet.test' },
      ]);
      const cabinet = (await v.get('/cabinet').expect(200)).body as Cabinet;
      // il voit le client, pas ses comptes ni ses invitations
      expect(cabinet).toMatchObject({ clients: [{ id: s, comptes: [], invitations: [] }] });
      expect(JSON.stringify(cabinet)).not.toContain(mail('camille'));
      await v.get(`/societes/${autre}/dossier`).expect(403);

      await martin.put(`/cabinet/equipe/${id}`, { clients: [autre] }).expect(200);
      await v.get(`/societes/${s}/dossier`).expect(403);
      await v.get(`/societes/${autre}/dossier`).expect(200);
      expect(await motifs(id)).toEqual([
        'client confié au collaborateur',
        'client confié au collaborateur',
        'client repris au collaborateur',
      ]);
    });

    it('la saisie écrit les achats et la banque, jamais les bulletins', async () => {
      await ecrireDossier(admin, s, jeuComplet(7));
      const { v } = await collaborateur('Sacha', PROFILS_CABINET.saisie.droits);
      await v
        .post(`/societes/${s}/donnees/achats`, {
          id: 'a-saisi',
          date: '2026-03-02',
          fournisseur: 'Papeterie inventée',
          ht: 10,
          tva: 2,
          ttc: 12,
        })
        .expect(200);
      const vu = (await v.get(`/societes/${s}/dossier`).expect(200)).body as Dossier;
      expect(vu.achats.map((a) => a.id)).toContain('a-saisi');
      expect(vu.paie).toEqual([]);
      expect(vu.salaries).toEqual([]);
      const etat = (await v.get(`/cabinet/clients/${s}/etat`).expect(200)).body as EtatClient;
      expect(etat.tva).not.toBeNull();
      expect(etat.points.map((p) => p.go)).not.toContain('paie');
      expect(await refus(v.post(`/societes/${s}/calculs/bulletin`, {}))).toMatchObject({
        statut: 403,
        error: 'droits',
      });
    });

    it('la paie prépare les bulletins et les notes de frais, sans les achats ni la banque', async () => {
      const d = jeuComplet(7);
      d.achats.push({
        id: 'a-fournisseur',
        date: '2026-03-02',
        fournisseur: 'Fournisseur caché',
        ht: 10,
        tva: 2,
        ttc: 12,
      } as Dossier['achats'][number]);
      await ecrireDossier(admin, s, d);
      const { v } = await collaborateur('Alix', PROFILS_CABINET.paie.droits);
      const vu = (await v.get(`/societes/${s}/dossier`).expect(200)).body as Dossier;
      expect(vu.paie).toHaveLength(d.paie.length);
      expect(vu.salaries).toHaveLength(d.salaries.length);
      expect(vu.factures).toEqual([]);
      expect(JSON.stringify(vu)).not.toContain('Fournisseur caché');
      // dans la liste de ses clients : ni la TVA, ni les points des autres onglets
      const etat = (await v.get(`/cabinet/clients/${s}/etat`).expect(200)).body as EtatClient;
      expect(etat.tva).toBeNull();
      expect(etat.points.filter((p) => p.go !== 'paie')).toEqual([]);
      // la garde laisse passer le calcul du bulletin (un formulaire vide est refusé ensuite)
      expect((await v.post(`/societes/${s}/calculs/bulletin`, {})).status).toBe(400);

      const note = {
        date: '2026-03-03',
        fournisseur: 'Hôtel inventé',
        ht: 50,
        tva: 5,
        ttc: 55,
        avance: { genre: 'salarie', id: d.salaries[0]?.id ?? '', nom: 'Salarié inventé' },
      };
      const achats = `/societes/${s}/donnees/achats`;
      const { avance: _, ...simple } = note;
      const ferme = { statut: 403, message: REFUS_DROITS.rien('achats') };
      await v.post(achats, { id: 'a-note', ...note }).expect(200);
      expect(await refus(v.post(achats, { id: 'a-achat', ...simple }))).toMatchObject(ferme);
      // un achat déjà là ne devient pas une note de frais, et ne s'efface pas
      expect(await refus(v.put(`${achats}/a-fournisseur`, note))).toMatchObject(ferme);
      expect(await refus(v.delete(`${achats}/a-fournisseur`))).toMatchObject(ferme);
      expect(await appli.prisma.achat.count({ where: { societeId: s, id: 'a-fournisseur' } })).toBe(
        1,
      );
      await v.delete(`${achats}/a-note`).expect(200);
    });

    it('la révision voit tout et corrige, sans créer de compte ni inviter', async () => {
      const { v } = await collaborateur('Charlie', PROFILS_CABINET.revision.droits);
      await v.get(`/societes/${s}/calculs/resultat`).expect(200);
      await v
        .post(`/societes/${s}/donnees/clients`, { id: 'c-1', nom: 'Client saisi' })
        .expect(200);
      for (const r of [
        v.post('/cabinet/clients', { nom: 'Dossier' }),
        v.post('/cabinet/invitations', { societeId: s }),
        v.post('/cabinet/equipe/invitations', { droits: RIEN }),
        v.put(`/cabinet/clients/${s}/acces/${camilleId}`, { bloque: true }),
        v.get('/cabinet/equipe'),
        v.get(`/societes/${s}/sous-comptes`),
        v.post('/societes', { nom: 'Société' }),
      ])
        expect((await r).status).toBe(403);
    });

    it('changer ses droits ou le bloquer vaut tout de suite, sur l’appareil déjà connecté', async () => {
      const { v, id } = await collaborateur('Sacha', PROFILS_CABINET.revision.droits);
      const changer = (corps: object, par = martin): request.Test =>
        par.put(`/cabinet/equipe/${id}`, corps);
      await changer({ droits: PROFILS_CABINET.paie.droits }).expect(200);
      await v.get(`/societes/${s}/calculs/resultat`).expect(403);

      await changer({ bloque: true }).expect(200);
      await v.get('/moi').expect(401);
      const connexion = (motDePasse: string): request.Test =>
        visiteur().post('/auth/connexion', { identifiant: mail('sacha'), motDePasse });
      // le blocage ne se dit qu'à qui connaît le mot de passe
      expect(await refus(connexion('mauvais-mot-de-passe'))).toMatchObject({
        statut: 401,
        message: MESSAGES_AUTH.refus,
      });
      expect(await refus(connexion(MOT_DE_PASSE))).toMatchObject({
        statut: 403,
        message: MESSAGES_AUTH.compteBloque,
      });
      const { membres } = (await martin.get('/cabinet/equipe').expect(200)).body as Equipe;
      expect(membres.find((m) => m.id === id)).toMatchObject({
        nom: 'Sacha',
        bloque: true,
        clients: [s],
        droits: PROFILS_CABINET.paie.droits,
      });
      await changer({ bloque: false }).expect(200);
      await connexion(MOT_DE_PASSE).expect(200);

      // l'équipe d'un comptable n'est qu'à lui, et il n'y confie que ses clients
      expect(((await durand.get('/cabinet/equipe').expect(200)).body as Equipe).membres).toEqual(
        [],
      );
      expect(await refus(changer({ bloque: true }, durand))).toMatchObject({
        statut: 404,
        message: MESSAGES_EQUIPE.membre,
      });
      const ailleurs = await dossier(`Chez Durand ${n}`, durand);
      expect(await refus(changer({ clients: [ailleurs] }))).toMatchObject({
        statut: 400,
        message: MESSAGES_EQUIPE.client,
      });
      await changer({ droits: { ...RIEN, bulletins: 'trop' } }).expect(400);
    });

    it('quand le comptable perd le client, ou est bloqué, son collaborateur ne l’ouvre plus', async () => {
      const { v } = await collaborateur('Sacha', PROFILS_CABINET.revision.droits);
      const bloquer = (bloque: boolean) =>
        admin.put(`/administration/comptes/${martinId}/blocage`, { bloque }).expect(200);
      const martinId = await idDe('martin@cabinet.test');
      await bloquer(true);
      await v.get(`/societes/${s}/dossier`).expect(403);
      await bloquer(false);
      // ses propres appareils ont été déconnectés
      martin = await appli.visiteur().connecter('martin@cabinet.test', MOT_DE_PASSE_COMPTE);
      await v.get(`/societes/${s}/dossier`).expect(200);

      await admin
        .put(`/administration/societes/${s}/comptable`, {
          compte: await idDe('durand@cabinet.test'),
        })
        .expect(200);
      await v.get(`/societes/${s}/dossier`).expect(403);
      expect(await societes(v)).toEqual([]);
    });

    it('l’invitation crée un compte : un compte déjà là ne peut pas s’en servir', async () => {
      const jeton = await jetonDe(
        martin.post('/cabinet/equipe/invitations', {
          nom: 'Sacha',
          droits: PROFILS_CABINET.paie.droits,
        }),
      );
      const attente = (await martin.get('/cabinet/equipe').expect(200)).body as Equipe;
      expect(attente.invitations).toMatchObject([
        { nom: 'Sacha', droits: PROFILS_CABINET.paie.droits },
      ]);
      expect(await refus(invitation(camille, jeton, 'accepter', {}))).toMatchObject({
        message: MESSAGES_INVITATION.pourCollaborateur,
      });
      await martin.delete(`/cabinet/invitations/${attente.invitations[0]?.id}`).expect(200);
      await visiteur().get('/invitation').set('X-Invitation', jeton).expect(410);
    });

    it('le super administrateur ne change ni son rôle ni ses clients', async () => {
      const { v, id } = await collaborateur('Sacha', PROFILS_CABINET.paie.droits);
      const autre = await dossier(`Autre client ${n}`);
      await admin
        .post('/comptes', {
          login: mail('sacha'),
          nom: 'Sacha Renommé',
          role: 'superadmin',
          societes: [autre],
        })
        .expect(200);
      expect(await appli.prisma.utilisateur.findUnique({ where: { id } })).toMatchObject({
        nom: 'Sacha Renommé',
        role: 'COLLABORATEUR',
      });
      expect((await societes(v)).map((x) => x.id)).toEqual([s]);
    });
  });

  describe('les sous-comptes d’un client', () => {
    it('le client donne au plus ce qu’il ouvre, et ses sous-comptes suivent ses propres droits', async () => {
      await autoriser(suivi.droits).expect(200);
      const profils = profilsSousCompte(suivi.droits);
      const { v } = await sousCompte('Associe', profils.associe.droits);
      expect(await societes(v)).toMatchObject([
        { id: s, droits: profils.associe.droits, donnePar: 'Camille' },
      ]);
      await v.get(`/societes/${s}/calculs/resultat`).expect(200);
      expect((await v.post(`/societes/${s}/donnees/factures`, {})).status).toBe(403);

      // il demande plus que ce qu'il a : c'est ramené à ce qu'il a
      const { v: large } = await sousCompte('Large', {
        ...PROFILS_CLIENT.autonome.droits,
        bulletins: 'voir',
      });
      expect(await droitsDe(large)).toEqual(
        plafonner(PROFILS_CLIENT.autonome.droits, suivi.droits),
      );
      // jamais la paie « à faire »
      await inviterSousCompte({ ...RIEN, bulletins: 'faire' }).expect(400);

      // le comptable referme un onglet au client : ses sous-comptes le perdent aussi, tout de suite
      await autoriser(essentiel.droits).expect(200);
      expect(await droitsDe(v)).toEqual(plafonner(profils.associe.droits, essentiel.droits));
      await v.get(`/societes/${s}/calculs/resultat`).expect(403);
      // et le retrouvent quand il le rouvre
      await autoriser(suivi.droits).expect(200);
      await v.get(`/societes/${s}/calculs/resultat`).expect(200);
    });

    it('un sous-compte ne gère pas l’équipe, ne choisit pas le comptable', async () => {
      const { v, id } = await sousCompte('Vendeur', profilsSousCompte(null).vendeur.droits);
      const principal = { statut: 403, message: MESSAGES_SOUS_COMPTES.principal };
      expect(await refus(v.get(`/societes/${s}/sous-comptes`))).toMatchObject(principal);
      expect(await refus(inviterSousCompte(RIEN, v))).toMatchObject(principal);
      expect(await refus(inviterSousCompte(RIEN, martin))).toMatchObject(principal);
      expect(
        await refus(v.put(`/societes/${s}/sous-comptes/${id}`, { bloque: false })),
      ).toMatchObject(principal);
      const jeton = await jetonDe(durand.post('/cabinet/invitations', { societeId: null }));
      expect(await refus(invitation(v, jeton, 'accepter', { societeId: s }))).toMatchObject({
        statut: 403,
        message: MESSAGES_INVITATION.sousCompte,
      });
    });

    it('le client change, bloque et débloque ; son comptable voit les sous-comptes et peut bloquer', async () => {
      const { vendeur, assistante } = profilsSousCompte(null);
      const { v, id } = await sousCompte('Vendeur', vendeur.droits);
      const changer = (corps: object): request.Test =>
        camille.put(`/societes/${s}/sous-comptes/${id}`, corps);
      await changer({ droits: assistante.droits }).expect(200);
      expect(await droitsDe(v)).toEqual(plafonner(assistante.droits, essentiel.droits));

      const { clients } = (await martin.get('/cabinet').expect(200)).body as Cabinet;
      expect(clients.find((c) => c.id === s)?.comptes).toMatchObject([
        { id: camilleId, bloque: false },
        { id, donnePar: 'Camille', bloque: false },
      ]);
      const regler = (corps: object): request.Test =>
        martin.put(`/cabinet/clients/${s}/acces/${id}`, corps);
      expect(await refus(regler({ droits: vendeur.droits }))).toMatchObject({
        statut: 400,
        message: MESSAGES_AUTORISATIONS.sousCompte('Camille'),
      });
      await regler({ bloque: true }).expect(200);
      await v.get(`/societes/${s}/dossier`).expect(403);
      await changer({ bloque: false }).expect(200);
      await v.get(`/societes/${s}/dossier`).expect(200);

      const liste = (await camille.get(`/societes/${s}/sous-comptes`).expect(200))
        .body as SousComptes;
      expect(liste).toMatchObject({
        comptes: [{ id, nom: 'Vendeur', bloque: false }],
        invitations: [],
        plafond: essentiel.droits,
      });
      expect(await motifs(id)).toEqual([
        expect.stringContaining('autorisations du sous-compte'),
        'accès à la société bloqué',
        'accès à la société débloqué',
      ]);
      // le compte de quelqu'un d'autre n'est pas dans l'équipe
      expect(
        await refus(camille.put(`/societes/${s}/sous-comptes/${camilleId}`, { bloque: true })),
      ).toMatchObject({ statut: 404, message: MESSAGES_SOUS_COMPTES.compte });
    });

    it('le client bloqué : ses sous-comptes et ses invitations en attente s’arrêtent avec lui', async () => {
      const { v } = await sousCompte('Vendeur', profilsSousCompte(null).vendeur.droits);
      const jeton = await jetonDe(inviterSousCompte(RIEN));
      const bloquer = (bloque: boolean): request.Test =>
        martin.put(`/cabinet/clients/${s}/acces/${camilleId}`, { bloque });
      await bloquer(true).expect(200);
      await v.get(`/societes/${s}/dossier`).expect(403);
      await visiteur().get('/invitation').set('X-Invitation', jeton).expect(410);
      await bloquer(false).expect(200);
      await v.get(`/societes/${s}/dossier`).expect(200);
      expect(
        (await visiteur().get('/invitation').set('X-Invitation', jeton).expect(200)).body,
      ).toMatchObject({ comptable: 'Camille', sousCompte: true });
    });

    it('sans comptable, le client ouvre tout ; ses sous-comptes gardent leurs limites', async () => {
      const { vendeur } = profilsSousCompte(null);
      const { v } = await sousCompte('Vendeur', vendeur.droits);
      await admin.put(`/administration/societes/${s}/comptable`, { compte: null }).expect(200);
      expect(await droitsDe(camille)).toBeUndefined();
      expect(await droitsDe(v)).toEqual(vendeur.droits);
      await v.get(`/societes/${s}/calculs/resultat`).expect(403);
    });

    it('un compte déjà là accepte l’invitation ; invité par le comptable, il devient principal', async () => {
      const ailleurs = await dossier(`Ailleurs ${n}`);
      const autre = (
        await creer(
          await jetonDe(martin.post('/cabinet/invitations', { societeId: ailleurs })),
          'Dominique',
        )
      ).v;
      const { vendeur } = profilsSousCompte(null);
      await invitation(
        autre,
        await jetonDe(inviterSousCompte(vendeur.droits)),
        'accepter',
        {},
      ).expect(200);
      expect(await droitsDe(autre)).toEqual(vendeur.droits);
      expect((await societes(autre)).map((x) => x.id).sort()).toEqual([ailleurs, s].sort());
      // déjà dans la société : une deuxième invitation ne change rien
      expect(
        await refus(invitation(autre, await jetonDe(inviterSousCompte(RIEN)), 'accepter', {})),
      ).toMatchObject({ message: MESSAGES_INVITATION.dejaOuverte });
      expect(await droitsDe(autre)).toEqual(vendeur.droits);

      await invitation(
        autre,
        await jetonDe(martin.post('/cabinet/invitations', { societeId: s })),
        'accepter',
        {},
      ).expect(200);
      expect((await societes(autre)).find((x) => x.id === s)).not.toHaveProperty('donnePar');
      await autre.get(`/societes/${s}/sous-comptes`).expect(200);
    });

    it('un accès bloqué ne se rouvre pas avec une autre invitation', async () => {
      const jeton = await jetonDe(martin.post('/cabinet/invitations', { societeId: s }));
      const { v, id } = await sousCompte('Vendeur', profilsSousCompte(null).vendeur.droits);
      await camille.put(`/societes/${s}/sous-comptes/${id}`, { bloque: true }).expect(200);
      expect(await refus(invitation(v, jeton, 'accepter', {}))).toMatchObject({
        statut: 403,
        message: MESSAGES_INVITATION.bloque,
      });
      await v.get(`/societes/${s}/dossier`).expect(403);
      // l'invitation peut encore servir à la bonne personne
      await visiteur().get('/invitation').set('X-Invitation', jeton).expect(200);
    });

    it('devenu comptable, il ne dépend plus du client qui l’avait invité', async () => {
      const { id } = await sousCompte('Vendeur', profilsSousCompte(null).vendeur.droits);
      // une société n'a qu'un comptable à la fois : Martin la laisse d'abord
      await admin.put(`/administration/societes/${s}/comptable`, { compte: null }).expect(200);
      await admin
        .post('/comptes', { login: mail('vendeur'), role: 'comptable', societes: [s] })
        .expect(200);
      const v = await visiteur().connecter(mail('vendeur'), MOT_DE_PASSE);
      const [ouverte] = await societes(v);
      expect(ouverte).toMatchObject({ id: s });
      expect(ouverte).not.toHaveProperty('droits');
      expect(ouverte).not.toHaveProperty('donnePar');
      const { comptes } = (await camille.get(`/societes/${s}/sous-comptes`).expect(200))
        .body as SousComptes;
      expect(comptes.map((c) => c.id)).not.toContain(id);
    });
  });

  it('le super administrateur bloque un compte, jamais le sien ni le principal', async () => {
    const bloquer = (id: string, bloque = true, par = admin): request.Test =>
      par.put(`/administration/comptes/${id}/blocage`, { bloque });
    const principal = await appli.prisma.utilisateur.findFirstOrThrow({
      where: { principal: true },
    });
    expect(await refus(bloquer(principal.id))).toMatchObject({
      message: MESSAGES_ADMINISTRATION.soiMeme,
    });
    const second = await appli.compte({ identifiant: mail('second'), role: 'superadmin' });
    expect(await refus(bloquer(principal.id, true, second))).toMatchObject({
      message: MESSAGES_ADMINISTRATION.principal,
    });
    await bloquer('inconnu').expect(404);
    await bloquer(camilleId, true, martin).expect(403);

    await bloquer(camilleId).expect(200);
    await camille.get('/moi').expect(401);
    const fiche = (await admin.get(`/administration/comptes/${camilleId}`).expect(200)).body;
    expect(fiche).toMatchObject({ bloque: true });
    await bloquer(camilleId, false).expect(200);
    expect(await motifs(camilleId)).toEqual(['compte bloqué', 'compte débloqué']);
  });
});
