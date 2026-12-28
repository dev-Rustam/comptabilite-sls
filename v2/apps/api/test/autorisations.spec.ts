import { type Droits, PROFILS_CLIENT, REFUS_DROITS, lireDroits } from '@compta/engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ubl } from '../../../packages/engine/test/v1/factures-xml';
import { MESSAGES_AUTORISATIONS } from '../src/cabinet/autorisations.service';
import type { Cabinet } from '../src/cabinet/cabinet.service';
import { MESSAGES_CABINET } from '../src/cabinet/cabinet.service';
import { Appli, MOT_DE_PASSE_COMPTE, type Visiteur } from './appli';
import { ecrireDossier, jeuComplet } from './jeux';

// personnes, cabinets et sociétés inventés
const { essentiel, suivi, autonome } = PROFILS_CLIENT;
const MOT_DE_PASSE = 'une-phrase-inventee-77';
interface Refus {
  error: string;
  message: string;
}

describe('ce qu’un client peut ouvrir', () => {
  let appli: Appli;
  let admin: Visiteur;
  let martin: Visiteur;
  let durand: Visiteur;
  let n = 0;
  /** Un dossier suivi par Martin, et son client. */
  let s = '';
  let camille: Visiteur;
  let compte = '';

  const autoriser = (droits: unknown, par = martin, societe = s, qui = compte) =>
    par.put(`/cabinet/clients/${societe}/acces/${qui}`, { droits });
  const droitsDe = async (societe = s, v = camille): Promise<Droits | undefined> =>
    (
      (await v.get('/moi').expect(200)).body as { societes: { id: string; droits?: Droits }[] }
    ).societes.find((x) => x.id === societe)?.droits;
  const refus = async (r: PromiseLike<{ status: number; body: unknown }>): Promise<unknown> => {
    const { status, body } = await r;
    return { statut: status, ...(body as Refus) };
  };
  const ferme = (message: string): unknown => ({ statut: 403, error: 'droits', message });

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
    s = (
      (await martin.post('/cabinet/clients', { nom: `Client ${n}` }).expect(200)).body as {
        id: string;
      }
    ).id;
    const { jeton } = (await martin.post('/cabinet/invitations', { societeId: s }).expect(200))
      .body as { jeton: string };
    camille = appli.visiteur(`198.51.100.${n}`);
    const email = `camille-${n}@exemple.test`;
    const r = await camille
      .requete('post', '/invitation/compte')
      .set('X-Invitation', jeton)
      .send({ nom: 'Camille Essai', email, motDePasse: MOT_DE_PASSE, motDePasse2: MOT_DE_PASSE })
      .expect(200);
    camille.jeton = (r.body as { jeton: string }).jeton;
    compte = (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant: email } }))
      .id;
  });

  it('un client invité commence avec « Essentiel », et son comptable lui ouvre la suite', async () => {
    expect(await droitsDe()).toEqual(essentiel.droits);
    expect(await refus(camille.get(`/societes/${s}/calculs/resultat`))).toEqual(
      ferme(REFUS_DROITS.rien('resultat')),
    );

    await autoriser(suivi.droits).expect(200);
    // tout de suite, sans se reconnecter
    expect(await droitsDe()).toEqual(suivi.droits);
    await camille.get(`/societes/${s}/calculs/resultat`).expect(200);
    expect(await refus(camille.post(`/societes/${s}/rapprocher`))).toEqual(
      ferme(REFUS_DROITS.voir('banque')),
    );

    const { clients } = (await martin.get('/cabinet').expect(200)).body as Cabinet;
    expect(clients.find((c) => c.id === s)?.comptes).toMatchObject([
      { id: compte, droits: suivi.droits },
    ]);
    const note = await appli.prisma.journalSecurite.findFirst({
      where: { utilisateurId: compte, motif: { startsWith: 'autorisations' } },
    });
    expect(note).toMatchObject({ motif: 'autorisations : Essentiel → Suivi', societeId: s });
  });

  it('jamais « faire » sur les bulletins, et seul le comptable de la société choisit', async () => {
    for (const droits of [
      { ...essentiel.droits, bulletins: 'faire' },
      { ...essentiel.droits, accueil: 'faire' },
      { ...essentiel.droits, paie: 'faire' },
      { ventes: 'faire' },
      null,
    ])
      await autoriser(droits).expect(400);
    expect(await refus(autoriser(suivi.droits, durand))).toMatchObject({ statut: 403 });
    expect((await autoriser(suivi.droits, camille)).status).toBe(403);
    expect(await droitsDe()).toEqual(essentiel.droits);
    // un compte qui n'est pas client de la société : son comptable lui-même, ou un inconnu
    const { id: moi } = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'martin@cabinet.test' },
    });
    for (const qui of [moi, 'inconnu'])
      expect(await refus(autoriser(suivi.droits, martin, s, qui))).toMatchObject({
        statut: 404,
        message: MESSAGES_AUTORISATIONS.acces,
      });
    // un comptable qui ouvre le dossier sans en être le titulaire
    await appli.prisma.accesSociete.create({
      data: { societeId: s, utilisateurId: await idDe('durand@cabinet.test') },
    });
    expect(await refus(autoriser(suivi.droits, durand))).toMatchObject({
      message: MESSAGES_CABINET.titulaire,
    });
  });
  const idDe = async (identifiant: string): Promise<string> =>
    (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant } })).id;

  it('la paie : voir et télécharger, jamais créer, même avec le profil le plus large', async () => {
    const d = jeuComplet(7);
    await ecrireDossier(admin, s, d);
    const bulletin = d.paie.find((p) => p.detail && p.variables)?.id ?? '';
    await autoriser(autonome.droits).expect(200);

    await camille.get(`/societes/${s}/bulletins/${bulletin}/pdf`).expect(200);
    expect(
      await appli.prisma.journalSecurite.count({
        where: { type: 'bulletin', utilisateurId: compte, societeId: s },
      }),
    ).toBe(1);
    const espace = (await camille.get(`/societes/${s}/espace?annee=2026`).expect(200)).body as {
      bulletins: { id: string }[];
    };
    expect(espace.bulletins.map((b) => b.id)).toContain(bulletin);

    const refusee = ferme(REFUS_DROITS.paie);
    const paie = { mois: '2026-05', salarie: 'Essai', brut: 2000, net: 1500 };
    for (const r of [
      camille.post(`/societes/${s}/donnees/paie`, paie),
      camille.put(`/societes/${s}/donnees/paie/${bulletin}`, paie),
      camille.delete(`/societes/${s}/donnees/paie/${bulletin}`),
      camille.post(`/societes/${s}/donnees/salaries`, { nom: 'Essai' }),
      camille.put(`/societes/${s}/reglages/taux`, {}),
      camille.post(`/societes/${s}/calculs/bulletin`, { salarie: {} }),
      camille.get(`/societes/${s}/calculs/paie`),
      camille.get(`/societes/${s}/exports/paie`),
      camille.get(`/societes/${s}/exports/registre`),
    ])
      expect(await refus(r)).toEqual(refusee);
    // et dans son dossier : ni fiche de salarié, ni détail de bulletin
    const lu = JSON.stringify((await camille.get(`/societes/${s}/dossier`).expect(200)).body);
    for (const x of d.salaries) if (x.secu) expect(lu).not.toContain(x.secu);

    await autoriser({ ...autonome.droits, bulletins: 'rien' }).expect(200);
    expect(await refus(camille.get(`/societes/${s}/bulletins/${bulletin}/pdf`))).toEqual(
      ferme(REFUS_DROITS.rien('bulletins')),
    );
  });

  it('un lot dont une seule modification est interdite n’enregistre rien', async () => {
    const lot = (modifications: object[]) =>
      camille.post(`/societes/${s}/modifications`, { modifications });
    const facture = {
      op: 'ajouter',
      collection: 'factures',
      donnees: { numero: 'F-1', client: 'Essai', date: '2026-05-04', lignes: [] },
    };
    expect(
      await refus(
        lot([facture, { op: 'ajouter', collection: 'banque', donnees: { montant: 100 } }]),
      ),
    ).toEqual(ferme(REFUS_DROITS.rien('banque')));
    expect((await camille.get(`/societes/${s}/donnees/factures`)).body).toEqual([]);

    // une facture avance le compteur ; le reste de la fiche ne bouge pas, même s'il est envoyé
    await admin
      .put(`/societes/${s}/reglages/societe`, {
        nom: 'Vrai nom',
        iban: 'FR7600000000000000000000000',
        next: 1,
        soldeBanque: 1234.5,
      })
      .expect(200);
    await lot([
      facture,
      { op: 'regler', reglage: 'societe', donnees: { nom: 'Autre', iban: 'FR00', next: 2 } },
    ]).expect(200);
    const { cfg } = (await admin.get(`/societes/${s}/dossier`).expect(200)).body as { cfg: object };
    expect(cfg).toMatchObject({
      nom: 'Vrai nom',
      iban: 'FR7600000000000000000000000',
      next: 2,
      soldeBanque: 1234.5,
    });
    const vu = (await camille.get(`/societes/${s}/dossier`).expect(200)).body as { cfg: object };
    expect(vu.cfg).toMatchObject({ nom: 'Vrai nom', next: 2 });
    expect(vu.cfg).not.toHaveProperty('soldeBanque');
  });

  it('un ticket : déposé sur un paiement qui en manque, retiré tant qu’il n’est pas rangé', async () => {
    for (const [id, justif] of [
      ['b-manque', null],
      ['b-complet', { id: '', name: 'deja.pdf' }],
    ] as const)
      await admin
        .put(`/societes/${s}/donnees/banque/${id}`, {
          date: '2026-05-04',
          libelle: 'STATION ESSAI',
          montant: -48.9,
          justif,
        })
        .expect(200);
    const facture = (numero: string, ttc: string): string =>
      ubl({
        numero,
        type: '380',
        date: '2026-05-04',
        echeance: '2026-05-04',
        vendeur: 'Station Essai',
        vendeurId: '000000018',
        acheteur: 'Client',
        acheteurId: '000000026',
        ht: ttc,
        tva: '0.00',
        ttc,
        devise: 'EUR',
      });
    const envoyer = async (v: Visiteur, numero: string, ttc: string): Promise<string> =>
      (
        (await v.deposer(s, 'ticket.xml', facture(numero, ttc), 'text/xml').expect(200)).body as {
          id: string;
        }
      ).id;
    const ranger = (id: string, bankId?: string) =>
      camille.post(`/societes/${s}/justificatifs`, {
        fichier: { id, nom: 'ticket.xml', type: 'text/xml' },
        ...(bankId ? { bankId } : {}),
      });
    const espace = async () =>
      (await camille.get(`/societes/${s}/espace?annee=2026`).expect(200)).body as {
        tickets: { manquants: { id: string }[]; deposes: { id: string; etat: string }[] };
      };
    expect((await espace()).tickets.manquants.map((t) => t.id)).toEqual(['b-manque']);

    const mien = await envoyer(camille, 'T-1', '48.90');
    expect(await refus(ranger(mien, 'b-complet'))).toMatchObject({
      statut: 400,
      error: 'paiement',
    });
    // le fichier d'un autre, que ses écrans ne montrent pas : introuvable
    const autre = await envoyer(martin, 'T-2', '10.00');
    expect(await refus(ranger(autre))).toMatchObject({ statut: 404 });
    await camille.get(`/fichiers/${autre}`).expect(404);

    const { id } = (await ranger(mien, 'b-manque').expect(200)).body as { id: string };
    const { tickets } = await espace();
    expect(tickets.manquants).toEqual([]);
    expect(tickets.deposes).toMatchObject([{ id, etat: 'range' }]);
    // rangé sur son paiement : le client ne peut plus l'enlever ni le réécrire
    const chemin = `/societes/${s}/donnees/pieces/${id}`;
    expect(await refus(camille.delete(chemin))).toEqual(ferme(REFUS_DROITS.range));
    expect(await refus(camille.patch(chemin, { ttc: 1 }))).toEqual(
      ferme(REFUS_DROITS.rien('achats')),
    );

    // envoyé par erreur, pas encore rangé : il s'enlève
    const erreur = (await ranger(await envoyer(camille, 'T-3', '777.00')).expect(200)).body as {
      id: string;
    };
    await camille.delete(`/societes/${s}/donnees/pieces/${erreur.id}`).expect(200);
    expect((await espace()).tickets.deposes).toHaveLength(1);
  });

  it('joindre à sa facture un fichier qu’on n’a pas le droit d’ouvrir : refusé', async () => {
    const xml = Buffer.from('<?xml version="1.0"?><document>contenu inventé</document>');
    const envoyer = async (v: Visiteur): Promise<string> =>
      ((await v.deposer(s, 'piece.xml', xml, 'text/xml').expect(200)).body as { id: string }).id;
    const facture = (id: string) => ({
      numero: 'F-9',
      client: 'Essai',
      date: '2026-05-04',
      lignes: [],
      fichier: { id, name: 'piece.xml', type: 'text/xml' },
    });
    const cache = await envoyer(martin);
    const introuvable = { statut: 404, message: 'Fichier introuvable' };
    expect(
      await refus(camille.post(`/societes/${s}/donnees/factures`, facture(cache))),
    ).toMatchObject(introuvable);
    const modele = { versions: [{ id: 'm', nom: 'Essai', logo: { id: cache, l: 1, h: 1 } }] };
    expect(await refus(camille.put(`/societes/${s}/reglages/modeles`, modele))).toMatchObject(
      introuvable,
    );
    await camille.get(`/fichiers/${cache}`).expect(404);

    // le sien, ou celui d'une facture qu'il voit déjà
    const sien = await envoyer(camille);
    await camille.post(`/societes/${s}/donnees/factures`, facture(sien)).expect(200);
    await martin.put(`/societes/${s}/donnees/factures/f-martin`, facture(cache)).expect(200);
    await camille
      .put(`/societes/${s}/donnees/factures/f-martin`, { ...facture(cache), client: 'Autre' })
      .expect(200);
    await camille.get(`/fichiers/${cache}`).expect(200);
  });

  it('sans comptable, une société ouvre tous les onglets ; le super administrateur peut aussi choisir', async () => {
    const parAdmin = (droits: unknown) =>
      admin.put(`/administration/societes/${s}/acces/${compte}`, { droits });
    await parAdmin(suivi.droits).expect(200);
    expect(await droitsDe()).toEqual(suivi.droits);
    await parAdmin(null).expect(200);
    expect(await droitsDe()).toBeUndefined();
    await parAdmin(essentiel.droits).expect(200);

    // un autre comptable : le client garde ses autorisations
    await admin
      .put(`/administration/societes/${s}/comptable`, { compte: await idDe('durand@cabinet.test') })
      .expect(200);
    expect(await droitsDe()).toEqual(essentiel.droits);
    // plus de comptable : la société se débrouille seule, elle retrouve tout
    await admin.put(`/administration/societes/${s}/comptable`, { compte: null }).expect(200);
    expect(await droitsDe()).toBeUndefined();
    await camille.get(`/societes/${s}/calculs/resultat`).expect(200);
    expect(await refus(parAdmin(suivi.droits))).toMatchObject({
      statut: 400,
      message: MESSAGES_AUTORISATIONS.seule,
    });
  });

  it('le compte du comptable supprimé : ses clients retrouvent tous leurs onglets', async () => {
    const parti = 'parti@cabinet.test';
    await appli.compte({ identifiant: parti, role: 'comptable' });
    await admin
      .put(`/administration/societes/${s}/comptable`, { compte: await idDe(parti) })
      .expect(200);
    expect(await droitsDe()).toEqual(essentiel.droits);
    await admin.delete(`/comptes/${parti}`).expect(200);
    expect(await droitsDe()).toBeUndefined();
  });

  it('un compte créé par l’administrateur sur une société suivie commence aussi avec « Essentiel »', async () => {
    const identifiant = `sacha-${n}@exemple.test`;
    const sacha = await appli.compte({ identifiant, role: 'client', societes: [s, 'main'] });
    expect(await droitsDe(s, sacha)).toEqual(essentiel.droits);
    expect(await droitsDe('main', sacha)).toBeUndefined();
    // le modifier ne remet pas ses autorisations au départ
    await autoriser(suivi.droits, martin, s, await idDe(identifiant)).expect(200);
    await admin
      .post('/comptes', { login: identifiant, nom: 'Sacha', role: 'client', societes: [s, 'main'] })
      .expect(200);
    const retour = await appli
      .visiteur(`198.51.101.${n}`)
      .connecter(identifiant, MOT_DE_PASSE_COMPTE);
    expect(await droitsDe(s, retour)).toEqual(suivi.droits);
  });

  it('des autorisations illisibles dans la base ferment tout, sans rien casser', async () => {
    await appli.prisma.accesSociete.updateMany({
      where: { societeId: s, utilisateurId: compte },
      data: { droits: 'n’importe quoi' },
    });
    expect(await droitsDe()).toEqual(lireDroits({}));
    expect((await camille.get(`/societes/${s}/espace`).expect(200)).body).not.toHaveProperty('tva');
    expect(await refus(camille.post(`/societes/${s}/donnees/factures`, {}))).toEqual(
      ferme(REFUS_DROITS.rien('ventes')),
    );
  });
});
