import type { IncomingMessage } from 'node:http';
import {
  type Dossier,
  type Droits,
  GESTES_AIDE,
  PROFILS_CABINET,
  REFUS_DROITS,
  REFUS_SITUATION_SEULE,
  type Rubrique,
  lireDroits,
} from '@compta/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MESSAGES } from '../src/commun/erreurs';
import { hacher } from '../src/securite/mots-de-passe';
import { ubl } from '../../../packages/engine/test/v1/factures-xml';
import { Appli, MOT_DE_PASSE_COMPTE, type Visiteur } from './appli';
import { ecrireDossier, jeuComplet } from './jeux';

/**
 * Le contrôle d'accès, vérifié sur TOUTES les routes de l'API : la liste est
 * lue dans le serveur lui-même, pas recopiée à la main. Une route ajoutée sans
 * être rangée ci-dessous fait échouer ces tests.
 */

/** Ce mot est écrit partout dans la société A : il ne doit jamais sortir pour quelqu'un d'autre. */
const MARQUE = 'CONFIDENTIEL-SOCIETE-A-4f7c1e';

/** Les montants de la facture secrète : tous ont des centimes, pour pouvoir être cherchés sans erreur (voir `SECRETS`). */
const MONTANTS = { ht: 4321.5, tva: 864.3, ttc: 5185.8 };

/**
 * Le fichier secret de la société A : une vraie facture électronique, que la
 * lecture des justificatifs sait lire en entier (fournisseur, numéro, montants).
 */
const FACTURE_SECRETE = ubl({
  numero: `FE-${MARQUE}`,
  type: '380',
  date: '2026-03-12',
  echeance: '2026-04-11',
  vendeur: `Fournisseur ${MARQUE}`,
  vendeurId: '000000018',
  acheteur: 'Société A',
  acheteurId: '000000026',
  ht: MONTANTS.ht.toFixed(2),
  tva: MONTANTS.tva.toFixed(2),
  ttc: MONTANTS.ttc.toFixed(2),
  devise: 'EUR',
});

/**
 * Ce qui trahirait la facture secrète dans une réponse : la marque (fournisseur,
 * numéro) et les montants, écrits « 5185.8 », « 5185,80 » ou « 5 185,80 ».
 *
 * Un montant est toujours cherché avec son point ou sa virgule. Des chiffres seuls
 * (« 5185 ») peuvent se trouver par hasard dans un identifiant tiré au sort
 * (chiffres et lettres de a à f) : le test échouerait sans aucune fuite.
 */
const SECRETS = [MARQUE, /4\s?321[.,]5/, /864[.,]3/, /5\s?185[.,]8/];

// ───────────── le rangement de chaque route ─────────────

/** Ouvertes sans connexion. */
const PUBLIQUES = [
  'GET /health',
  'GET /auth/reglages',
  'POST /auth/connexion',
  'POST /auth/code',
  'POST /auth/inscription',
  // le jeton d'un lien temporaire donne le seul droit de déposer : vérifié dans `depots.spec.ts`
  'GET /depot',
  'POST /depot',
  // le jeton d'une invitation donne le seul droit de créer un compte : vérifié dans `cabinet.spec.ts`
  'GET /invitation',
  'POST /invitation/compte',
];
/** Réservées aux super administrateurs. */
const SUPER_ADMIN = [
  'GET /securite/journal',
  'POST /auth/voir-comme',
  'GET /comptes',
  'POST /comptes',
  'DELETE /comptes/:identifiant',
  'GET /administration',
  'POST /administration/recherche',
  'GET /administration/comptes/:id',
  'GET /administration/societes/:id',
  'PUT /administration/societes/:id/comptable',
  'PUT /administration/societes/:id/acces/:compteId',
  'PUT /administration/comptes/:id/blocage',
  'PUT /administration/comptes/:id/situation',
  'DELETE /administration/comptes/:id/code',
  'GET /administration/equipe',
  'PUT /administration/equipe/:id',
  'POST /administration/equipe/invitations',
  'DELETE /administration/equipe/invitations/:id',
  'GET /administration/invitations',
  'POST /administration/invitations',
  'DELETE /administration/invitations/:id',
  'GET /administration/support',
  'GET /administration/support/nouveau',
  'GET /administration/support/direct',
  'GET /administration/support/reglages',
  'PUT /administration/support/reglages',
  'POST /administration/support/reglages/essai',
  'GET /administration/support/:id',
  'POST /administration/support/:id/messages',
  'PUT /administration/support/:id',
  'POST /administration/support/:id/lu',
];
/** Parmi elles, celles qu'une personne de son équipe ouvre quand tous les gestes lui sont confiés. */
const EQUIPE_DU_SUPER = [
  'GET /securite/journal',
  'POST /auth/voir-comme',
  'GET /administration',
  'POST /administration/recherche',
  'GET /administration/comptes/:id',
  'GET /administration/societes/:id',
  'PUT /administration/comptes/:id/blocage',
  'GET /administration/invitations',
  'POST /administration/invitations',
  'DELETE /administration/invitations/:id',
  'GET /administration/support',
  'GET /administration/support/nouveau',
  'GET /administration/support/direct',
  'GET /administration/support/:id',
  'POST /administration/support/:id/messages',
  'PUT /administration/support/:id',
  'POST /administration/support/:id/lu',
];
/** Envoyées en POST mais sans rien enregistrer, et la sortie : seules permises pendant « Voir comme ». */
const PERMISES_EN_REGARDANT = [
  'POST /auth/deconnexion',
  'POST /administration/recherche',
  'POST /societes/:societeId/calculs/bulletin',
];
/** Ouvertes aussi à l'administrateur test. */
const ADMINISTRATEUR = ['POST /societes'];
/** L'espace du comptable, ouvert aussi à ses collaborateurs : ils y lisent les clients confiés. */
const CABINET_LECTURE = ['GET /cabinet', 'GET /cabinet/clients/:societeId/etat'];
/** Réservées aux comptables : leurs clients, leurs invitations, leur équipe. */
const CABINET = [
  ...CABINET_LECTURE,
  'POST /cabinet/clients',
  'PUT /cabinet/clients/:societeId/acces/:compteId',
  'POST /cabinet/invitations',
  'DELETE /cabinet/invitations/:id',
  'GET /cabinet/equipe',
  'POST /cabinet/equipe/invitations',
  'PUT /cabinet/equipe/:compteId',
];
/** Réservées au compte principal d'un client : les gens de son entreprise. */
const SOUS_COMPTES = [
  'GET /societes/:societeId/sous-comptes',
  'POST /societes/:societeId/sous-comptes/invitations',
  'DELETE /societes/:societeId/sous-comptes/invitations/:id',
  'PUT /societes/:societeId/sous-comptes/:compteId',
];
/** Son propre compte, et ce qui ne dépend d'aucune société en particulier. */
const CONNECTE = [
  'POST /auth/deconnexion',
  'GET /moi',
  'GET /securite',
  'POST /securite/totp/debut',
  'POST /securite/totp/confirmer',
  'POST /securite/totp/desactiver',
  'POST /securite/deconnexion',
  'POST /securite/mot-de-passe',
  'GET /societes',
  'GET /entreprise',
  // chaque fichier appartient à une société : vérifié à part, plus bas
  'GET /fichiers/:id',
  'GET /fichiers/:id/lisible',
  // se servir d'une invitation avec son compte : vérifié dans `cabinet.spec.ts`
  'POST /invitation/accepter',
  // une question au support n'appartient qu'à son auteur : vérifié dans `support.spec.ts`
  'GET /support',
  'GET /support/nouveau',
  'GET /support/direct',
  'POST /support/conversations',
  'GET /support/conversations/:id',
  'POST /support/conversations/:id/messages',
  'POST /support/conversations/:id/lu',
  'POST /support/fichiers',
  'GET /support/fichiers/:id',
];
/** Lecture d'une société (un calcul envoyé en POST n'enregistre rien). */
const LECTURE = [
  'GET /societes/:societeId/dossier',
  'GET /societes/:societeId/version',
  'GET /societes/:societeId/donnees/:collection',
  'GET /societes/:societeId/donnees/:collection/:id',
  'GET /societes/:societeId/espace',
  'GET /societes/:societeId/calculs',
  'GET /societes/:societeId/calculs/:nom',
  'POST /societes/:societeId/calculs/bulletin',
  'GET /societes/:societeId/exports',
  'GET /societes/:societeId/exports/:document',
  'GET /societes/:societeId/factures/:id/pdf',
  'GET /societes/:societeId/historique/:collection/:id',
  'GET /societes/:societeId/devis/:id/pdf',
  'GET /societes/:societeId/bulletins/:id/pdf',
  'GET /societes/:societeId/documents/archive',
  'GET /societes/:societeId/ia',
  'GET /societes/:societeId/ocr/:fileId',
  'GET /societes/:societeId/qonto',
  'GET /societes/:societeId/liens-depot',
];
/** L'onglet Situation : aux seuls comptables à qui le super administrateur l'a ouvert, et à lui. */
const SITUATION = [
  'GET /societes/:societeId/situation/exports/:document',
  'GET /societes/:societeId/situation/liste',
  'POST /societes/:societeId/situation/reprise',
];
/** Tout ce qu'un comptable en « Situation seule » ouvre dans ses dossiers. */
const SITUATION_SEULE = [
  ...SITUATION,
  'GET /societes/:societeId/dossier',
  'GET /societes/:societeId/version',
  'GET /societes/:societeId/donnees/:collection',
  'GET /societes/:societeId/donnees/:collection/:id',
  'POST /societes/:societeId/modifications',
  'PUT /societes/:societeId/reglages/:reglage',
  'POST /societes/:societeId/donnees/:collection',
  'PUT /societes/:societeId/donnees/:collection/:id',
  'PATCH /societes/:societeId/donnees/:collection/:id',
  'DELETE /societes/:societeId/donnees/:collection/:id',
  'POST /societes/:societeId/fichiers',
  'GET /societes/:societeId/ia',
  'POST /societes/:societeId/dossier-fiscal/lire',
  'POST /societes/:societeId/banque/releve',
  'GET /societes/:societeId/qonto',
  'PUT /societes/:societeId/qonto/cle',
  'DELETE /societes/:societeId/qonto/cle',
  'POST /societes/:societeId/qonto/tester',
  'POST /societes/:societeId/qonto/synchroniser',
];
/** Écriture dans une société : interdite à un compte en lecture seule. */
const ECRITURE = [
  'POST /societes/:societeId/modifications',
  'PUT /societes/:societeId/reglages/:reglage',
  'POST /societes/:societeId/donnees/:collection',
  'PUT /societes/:societeId/donnees/:collection/:id',
  'PATCH /societes/:societeId/donnees/:collection/:id',
  'DELETE /societes/:societeId/donnees/:collection/:id',
  'POST /societes/:societeId/fichiers',
  'POST /societes/:societeId/ia/lire',
  // lire un fichier n'enregistre rien, mais peut appeler l'IA (payante) : réservé à qui peut écrire
  'POST /societes/:societeId/lecture',
  'POST /societes/:societeId/articles/lire',
  'POST /societes/:societeId/dossier-fiscal/lire',
  'POST /societes/:societeId/justificatifs',
  'POST /societes/:societeId/justificatifs/relire-anciens',
  'POST /societes/:societeId/justificatifs/:pieceId/relire',
  'POST /societes/:societeId/banque/releve',
  'POST /societes/:societeId/rapprocher',
  'POST /societes/:societeId/qonto/synchroniser',
  // la clé Qonto d'une société : jamais relue, seulement ajoutée, testée ou retirée
  'PUT /societes/:societeId/qonto/cle',
  'DELETE /societes/:societeId/qonto/cle',
  'POST /societes/:societeId/qonto/tester',
  'POST /societes/:societeId/liens-depot',
  'DELETE /societes/:societeId/liens-depot/:id',
];

/**
 * Ce que chaque route demande à un client limité par son comptable : une de ces rubriques, à voir
 * (lecture) ou à faire (écriture). Une route absente d'ici fait échouer le test.
 */
const SANS_RUBRIQUE = 'sans rubrique';
const ROUTES_CLIENT: Record<string, Rubrique[] | typeof SANS_RUBRIQUE> = {
  // elles répondent toujours, avec les seules données ouvertes
  'GET /societes/:societeId/dossier': SANS_RUBRIQUE,
  'GET /societes/:societeId/version': SANS_RUBRIQUE,
  'GET /societes/:societeId/espace': SANS_RUBRIQUE,
  'GET /societes/:societeId/calculs': SANS_RUBRIQUE,
  'GET /societes/:societeId/exports': SANS_RUBRIQUE,
  'GET /societes/:societeId/ia': SANS_RUBRIQUE,
  'GET /societes/:societeId/donnees/:collection': SANS_RUBRIQUE,
  // introuvable quand la rubrique est fermée
  'GET /societes/:societeId/donnees/:collection/:id': ['ventes'],
  'GET /societes/:societeId/historique/:collection/:id': ['justificatifs', 'resultat'],
  'GET /societes/:societeId/ocr/:fileId': ['justificatifs', 'documents', 'societe'],
  // (un calcul et un document de la comptabilité)
  'GET /societes/:societeId/calculs/:nom': ['resultat'],
  'GET /societes/:societeId/exports/:document': ['resultat'],
  // (préparer la paie : jamais un client, seulement un collaborateur du cabinet)
  'POST /societes/:societeId/calculs/bulletin': [],
  'GET /societes/:societeId/factures/:id/pdf': ['ventes'],
  'GET /societes/:societeId/devis/:id/pdf': ['ventes'],
  'GET /societes/:societeId/bulletins/:id/pdf': ['bulletins'],
  'GET /societes/:societeId/documents/archive': ['documents'],
  'GET /societes/:societeId/qonto': ['banque', 'societe'],
  'GET /societes/:societeId/liens-depot': ['justificatifs'],
  // un corps vide est refusé avant même de regarder les autorisations (400) : vérifié dans `autorisations.spec.ts`
  'POST /societes/:societeId/modifications': SANS_RUBRIQUE,
  'PUT /societes/:societeId/reglages/:reglage': ['societe', 'ventes', 'banque', 'resultat'],
  'POST /societes/:societeId/donnees/:collection': ['ventes'],
  'PUT /societes/:societeId/donnees/:collection/:id': ['ventes'],
  'PATCH /societes/:societeId/donnees/:collection/:id': ['ventes'],
  'DELETE /societes/:societeId/donnees/:collection/:id': ['ventes'],
  'POST /societes/:societeId/fichiers': [
    'justificatifs',
    'ventes',
    'achats',
    'banque',
    'documents',
    'societe',
    'resultat',
  ],
  'POST /societes/:societeId/ia/lire': ['ventes', 'justificatifs', 'achats'],
  'POST /societes/:societeId/lecture': ['ventes', 'justificatifs', 'achats'],
  'POST /societes/:societeId/articles/lire': ['stock'],
  'POST /societes/:societeId/dossier-fiscal/lire': ['societe'],
  'POST /societes/:societeId/justificatifs': ['justificatifs'],
  // il faut plusieurs rubriques à la fois : aucune ne suffit seule
  'POST /societes/:societeId/justificatifs/relire-anciens': [],
  'POST /societes/:societeId/justificatifs/:pieceId/relire': [],
  'POST /societes/:societeId/banque/releve': ['banque'],
  'POST /societes/:societeId/rapprocher': ['banque'],
  'POST /societes/:societeId/qonto/synchroniser': ['banque'],
  'PUT /societes/:societeId/qonto/cle': ['societe'],
  'DELETE /societes/:societeId/qonto/cle': ['societe'],
  'POST /societes/:societeId/qonto/tester': ['societe'],
  'POST /societes/:societeId/liens-depot': ['justificatifs'],
  'DELETE /societes/:societeId/liens-depot/:id': ['justificatifs'],
};

const ADMIN_TEST_B = 'administrateur test de B';
const REFUS_SOCIETE = { error: 'forbidden', message: "Tu n'as pas accès à cette société" };
const PAS_COMPTABLE = { error: 'forbidden', message: 'Réservé aux comptables' };
const REFUS_LECTURE_SEULE = { error: 'read_only', message: 'Accès en lecture seule' };

type Methode = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface Route {
  nom: string;
  methode: Methode;
  chemin: string;
}

describe('contrôle d’accès sur toutes les routes', () => {
  let appli: Appli;
  let routes: Route[];
  let a = '';
  let b = '';
  let fichierA = '';
  let dossierA: Dossier;
  let admin: Visiteur;
  let anonyme: Visiteur;
  /** Client de la société A. */
  let proprietaire: Visiteur;
  /** Comptable de la société A, en lecture seule. */
  let lecteur: Visiteur;
  /** Client, comptable, client en lecture seule et administrateur test de la société B. */
  let voisins: { nom: string; visiteur: Visiteur }[];

  /** L'adresse d'une route, avec de vraies valeurs de la société visée. */
  const adresse = (route: Route, societeId: string): string =>
    route.chemin
      .replace(':societeId', societeId)
      // seuls les documents suivis ont un historique ; les clients n'en ont pas
      .replace('historique/:collection/:id', 'historique/pieces/piece-marquee')
      .replace(':collection', 'clients')
      .replace(':reglage', 'societe')
      .replace(':nom', 'tva')
      .replace(':document', 'journal')
      .replace(':fileId', fichierA)
      .replace(':pieceId', 'piece-marquee')
      .replace(':identifiant', 'client-a@exemple.test')
      .replace(':compteId', 'compte-inconnu')
      .replace(/\/factures\/:id/, `/factures/${dossierA.factures[0]?.id}`)
      .replace(/\/devis\/:id/, `/devis/${dossierA.devis[0]?.id}`)
      .replace(
        /\/bulletins\/:id/,
        `/bulletins/${dossierA.paie.find((p) => p.detail && p.variables)?.id}`,
      )
      .replace(/\/fichiers\/:id/, `/fichiers/${fichierA}`)
      .replace(':id', 'client-marque');

  /** Une requête de ce visiteur sur cette route (le corps est vide : la garde passe avant tout le reste). */
  const essai = async (
    v: Visiteur,
    route: Route,
    societeId: string,
  ): Promise<{ statut: number; corps: unknown; texte: string }> => {
    const r = await v
      .requete(route.methode, adresse(route, societeId))
      .send(route.methode === 'get' ? undefined : {})
      .buffer(true)
      .parse((reponse, fin) => {
        const morceaux: Buffer[] = [];
        // une liaison en direct ne se termine pas : ses premiers mots suffisent
        const sansFin = String(reponse.headers['content-type']).startsWith('text/event-stream');
        reponse.on('data', (m: Buffer) => {
          morceaux.push(m);
          if (!sansFin) return;
          fin(null, Buffer.concat(morceaux));
          (reponse as unknown as IncomingMessage).destroy();
        });
        reponse.on('end', () => fin(null, Buffer.concat(morceaux)));
      });
    const texte = (r.body as Buffer).toString('latin1');
    let corps: unknown = null;
    try {
      corps = JSON.parse((r.body as Buffer).toString('utf8'));
    } catch {
      // pas du JSON (un PDF, un fichier)
    }
    return { statut: r.status, corps, texte };
  };
  const de = (noms: string[]): Route[] =>
    noms.map((nom) => {
      const route = routes.find((r) => r.nom === nom);
      if (!route) throw new Error(`Route absente du serveur : ${nom}`);
      return route;
    });
  /** L'état de la société A et des comptes : aucune requête refusée ne doit le changer. */
  const etat = async (): Promise<unknown> => ({
    version: ((await admin.get(`/societes/${a}/version`).expect(200)).body as { version: number })
      .version,
    comptes: await appli.prisma.utilisateur.count(),
    societes: await appli.prisma.societe.count(),
    fichiers: await appli.prisma.fichier.count(),
    acces: await appli.prisma.accesSociete.count(),
  });

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin('203.0.113.11');
    a = (
      (await admin.post('/societes', { nom: `Société ${MARQUE}` }).expect(200)).body as {
        id: string;
      }
    ).id;
    b = ((await admin.post('/societes', { nom: 'Société B' }).expect(200)).body as { id: string })
      .id;

    // la société A : un dossier complet, marqué partout
    fichierA = (
      (await admin.deposer(a, 'secret.xml', FACTURE_SECRETE, 'text/xml').expect(200)).body as {
        id: string;
      }
    ).id;
    dossierA = jeuComplet(7);
    dossierA.cfg = { ...dossierA.cfg, nom: `Société ${MARQUE}` };
    dossierA.clients.push({ id: 'client-marque', nom: MARQUE });
    dossierA.banque.push({ id: 'b-marque', date: '2026-03-02', libelle: MARQUE, montant: -12.5 });
    dossierA.pieces.push({
      id: 'piece-marquee',
      fileId: fichierA,
      name: `${MARQUE}.xml`,
      status: 'a_saisir',
    });
    dossierA.documents.push({
      id: 'doc-marque',
      type: 'kbis',
      nom: MARQUE,
      dateDoc: '2026-01-05',
      fichier: { id: fichierA, name: 'secret.xml' },
    });
    for (const f of dossierA.factures) f.client = MARQUE;
    await ecrireDossier(admin, a, dossierA);

    const compte = async (
      identifiant: string,
      role: 'client' | 'comptable' | 'admintest',
      societes: string[],
      lecture: boolean,
      ip: string,
    ): Promise<Visiteur> => {
      await appli.compte({ identifiant, role, societes, lecture });
      return appli.visiteur(ip).connecter(identifiant, MOT_DE_PASSE_COMPTE);
    };
    anonyme = appli.visiteur('203.0.113.12');
    proprietaire = await compte('client-a@exemple.test', 'client', [a], false, '203.0.113.13');
    lecteur = await compte('lecteur-a@exemple.test', 'comptable', [a], true, '203.0.113.14');
    voisins = [
      {
        nom: 'client de B',
        visiteur: await compte('client-b@exemple.test', 'client', [b], false, '203.0.113.15'),
      },
      {
        nom: 'comptable de B',
        visiteur: await compte('comptable-b@exemple.test', 'comptable', [b], false, '203.0.113.16'),
      },
      {
        nom: 'lecteur de B',
        visiteur: await compte('lecteur-b@exemple.test', 'client', [b], true, '203.0.113.17'),
      },
      {
        nom: ADMIN_TEST_B,
        visiteur: await compte('test-b@exemple.test', 'admintest', [b], false, '203.0.113.19'),
      },
    ];

    // la liste des routes, telle que le serveur la connaît
    const express = appli.app.getHttpAdapter().getInstance() as {
      router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] };
    };
    routes = express.router.stack.flatMap((couche) =>
      couche.route
        ? Object.keys(couche.route.methods).map((methode) => ({
            nom: `${methode.toUpperCase()} ${couche.route?.path}`,
            methode: methode as Methode,
            chemin: couche.route?.path as string,
          }))
        : [],
    );
  }, 120_000);
  afterAll(async () => {
    await appli.fermer();
  });

  it('chaque route du serveur est rangée dans une des neuf familles', () => {
    const rangees = [
      ...PUBLIQUES,
      ...SUPER_ADMIN,
      ...ADMINISTRATEUR,
      ...CABINET,
      ...CONNECTE,
      ...LECTURE,
      ...ECRITURE,
      ...SOUS_COMPTES,
      ...SITUATION,
    ];
    expect(new Set(rangees).size).toBe(rangees.length);
    expect(routes.map((r) => r.nom).sort()).toEqual([...rangees].sort());
    // tout ce qui touche une société passe par `/societes/:societeId/…` : c'est là que la garde vérifie l'accès
    for (const nom of [...LECTURE, ...ECRITURE, ...SOUS_COMPTES, ...SITUATION])
      expect(nom).toContain('/societes/:societeId/');
    for (const nom of [...PUBLIQUES, ...SUPER_ADMIN, ...ADMINISTRATEUR, ...CONNECTE])
      expect(nom).not.toContain(':societeId');
    // seules des lectures et le calcul d'un bulletin sont permis en lecture seule
    expect(LECTURE.filter((nom) => !nom.startsWith('GET '))).toEqual([
      'POST /societes/:societeId/calculs/bulletin',
    ]);
    expect(ECRITURE.filter((nom) => nom.startsWith('GET '))).toEqual([]);
  });

  it('sans connexion : rien, sauf les neuf routes publiques', async () => {
    const avant = await etat();
    const fauxJeton = appli.visiteur('203.0.113.18');
    fauxJeton.jeton = 'jeton-invente-0123456789abcdefghij';
    for (const route of routes.filter((r) => !PUBLIQUES.includes(r.nom))) {
      for (const societeId of [a, b, 'inconnue']) {
        for (const v of [anonyme, fauxJeton]) {
          const r = await essai(v, route, societeId);
          expect({ route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
            route: route.nom,
            statut: 401,
            corps: { error: 'login' },
          });
        }
        if (!route.chemin.includes(':societeId')) break;
      }
    }
    // les routes publiques arrivent bien jusqu'à leur traitement (un formulaire vide y est refusé, mais pas par la garde)
    const publiques: Record<string, number> = {};
    for (const route of de(PUBLIQUES)) {
      const r = await essai(anonyme, route, a);
      publiques[route.nom] = r.statut;
      expect(r.corps, route.nom).not.toEqual({ error: 'login' });
      expect(r.texte, route.nom).not.toContain(MARQUE);
    }
    expect(publiques).toEqual({
      'GET /health': 200,
      'GET /auth/reglages': 200,
      'POST /auth/connexion': 401,
      'POST /auth/code': 401,
      'POST /auth/inscription': 400,
      'GET /depot': 410,
      'POST /depot': 400,
      'GET /invitation': 410,
      'POST /invitation/compte': 410,
    });
    expect(await etat()).toEqual(avant);
  });

  it('sans l’en-tête anti-CSRF : aucune écriture, même pour l’administrateur', async () => {
    const avant = await etat();
    const ecritures = routes.filter((r) => r.methode !== 'get');
    expect(ecritures.length).toBeGreaterThan(25);
    for (const route of ecritures) {
      for (const v of PUBLIQUES.includes(route.nom) ? [anonyme] : [admin, proprietaire]) {
        const r = await v.requete(route.methode, adresse(route, a)).unset('X-Compta').send({});
        expect({ route: route.nom, statut: r.status, corps: r.body as unknown }).toEqual({
          route: route.nom,
          statut: 403,
          corps: { error: 'forbidden' },
        });
      }
    }
    expect(await etat()).toEqual(avant);
    // la session de l'administrateur n'a pas été fermée par la fausse déconnexion
    await admin.get('/moi').expect(200);
  });

  it('un compte d’une autre société ne lit et n’écrit rien, sur aucune route d’une société', async () => {
    const avant = await etat();
    const visees = de([...LECTURE, ...ECRITURE, ...SOUS_COMPTES, ...SITUATION]);
    expect(visees.length).toBe(48);
    for (const { nom, visiteur } of voisins) {
      for (const route of visees) {
        const r = await essai(visiteur, route, a);
        expect({ qui: nom, route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
          qui: nom,
          route: route.nom,
          statut: 403,
          corps: REFUS_SOCIETE,
        });
        // une société qui n'existe pas répond pareil : on ne peut pas deviner lesquelles existent
        const inconnue = await essai(visiteur, route, 'aaaaaaaaaaaa');
        expect({
          qui: nom,
          route: route.nom,
          statut: inconnue.statut,
          corps: inconnue.corps,
        }).toEqual({ qui: nom, route: route.nom, statut: 403, corps: REFUS_SOCIETE });
      }
    }
    expect(await etat()).toEqual(avant);
  });

  it('rien de la société A ne sort pour un compte de la société B, quelle que soit la route', async () => {
    for (const { nom, visiteur } of voisins) {
      for (const route of routes) {
        // les routes d'une société sont essayées sur A (refusées) puis sur B (permises, mais sans rien de A)
        for (const societeId of route.chemin.includes(':societeId') ? [a, b] : [a]) {
          if (route.nom === 'POST /auth/deconnexion' || route.nom === 'POST /securite/deconnexion')
            continue;
          const r = await essai(visiteur, route, societeId);
          expect(r.texte, `${nom} · ${route.nom} · ${societeId === a ? 'A' : 'B'}`).not.toContain(
            MARQUE,
          );
        }
      }
      // sa liste de sociétés ne montre que la sienne (et celle que l'administrateur test vient d'ajouter)
      const vues = (await visiteur.get('/societes').expect(200)).body as { id: string }[];
      expect(vues).toHaveLength(nom === ADMIN_TEST_B ? 2 : 1);
      expect(vues.map((s) => s.id)).toContain(b);
      expect(vues.map((s) => s.id)).not.toContain(a);
    }
    // le fichier de A, demandé par son numéro : introuvable pour B, par toutes les routes qui lisent un fichier
    const client = voisins[0]?.visiteur as Visiteur;
    for (const suite of ['', '/lisible']) {
      const telecharge = await client.get(`/fichiers/${fichierA}${suite}`);
      expect({ statut: telecharge.status, corps: telecharge.body as unknown }).toEqual({
        statut: 404,
        corps: { error: 'not_found', message: 'Fichier introuvable' },
      });
      // exactement la réponse faite pour un fichier qui n'existe pas : on ne peut pas deviner qu'il existe ailleurs
      const inexistant = await client.get(`/fichiers/${'0'.repeat(32)}.xml${suite}`);
      expect({ statut: inexistant.status, corps: inexistant.body as unknown }).toEqual({
        statut: telecharge.status,
        corps: telecharge.body as unknown,
      });
    }
    // B écrit dans SON dossier des fiches qui désignent le fichier de A, puis demande à le lire par tous les moyens
    const fiche = { fileId: fichierA, name: 'essai.xml', mime: 'text/xml', status: 'a_saisir' };
    await client.put(`/societes/${b}/donnees/pieces/piece-volee`, fiche).expect(200);
    await client
      .put(`/societes/${b}/donnees/pieces/piece-ancienne`, { ...fiche, status: 'lue', ttc: 1 })
      .expect(200);
    await client
      .put(`/societes/${b}/donnees/documents/doc-vole`, {
        type: 'kbis',
        nom: 'Essai',
        dateDoc: '2026-01-05',
        fichier: { id: fichierA, name: 'secret.xml' },
      })
      .expect(200);
    const tentatives = [
      await client.get(`/societes/${b}/ocr/${fichierA}`),
      await client.post(`/societes/${b}/ia/lire`, { fileId: fichierA }),
      await client.post(`/societes/${b}/lecture`, {
        fichier: { id: fichierA, nom: 'essai.xml', type: 'text/xml' },
      }),
      await client.post(`/societes/${b}/dossier-fiscal/lire`, {
        type: 'statuts',
        fileId: fichierA,
      }),
      await client.post(`/societes/${b}/articles/lire`, { fileId: fichierA }),
      await client.post(`/societes/${b}/justificatifs`, {
        fichier: { id: fichierA, nom: 'essai.xml', type: 'text/xml' },
      }),
      await client.post(`/societes/${b}/justificatifs/piece-volee/relire`),
      await client.post(`/societes/${b}/justificatifs/relire-anciens`),
      await client.get(`/societes/${b}/documents/archive?mode=tout`),
    ];
    expect(tentatives.map((r) => ({ statut: r.status, corps: r.body as unknown }))).toEqual([
      { statut: 404, corps: { error: 'not_found', message: 'Fichier introuvable' } },
      { statut: 501, corps: { error: 'no_key', message: 'IA non configurée' } },
      { statut: 404, corps: { error: 'not_found', message: 'Fichier introuvable' } },
      { statut: 404, corps: { error: 'not_found', message: 'Fichier introuvable' } },
      { statut: 404, corps: { error: 'not_found', message: 'Fichier introuvable' } },
      { statut: 404, corps: { error: 'not_found', message: 'Fichier introuvable' } },
      // la fiche est celle de B ; le fichier, lui, reste illisible : rien n'est lu (c'est le message de tout XML illisible)
      {
        statut: 200,
        corps: {
          lue: false,
          rattachee: false,
          message: 'XML non reconnu (ni UBL, ni CII) · aucun paiement correspondant trouvé',
        },
      },
      {
        statut: 200,
        corps: { nombre: 2, message: '2 anciennes factures relues avec la nouvelle lecture' },
      },
      { statut: 400, corps: { error: 'export', message: "Les fichiers n'ont pas pu être lus" } },
    ]);
    // la relecture des anciens tourne en tâche de fond : on attend qu'elle ait fini
    const pieces = async (): Promise<Record<string, unknown>[]> =>
      (await client.get(`/societes/${b}/donnees/pieces`).expect(200)).body as Record<
        string,
        unknown
      >[];
    for (
      let i = 0;
      i < 200 && (await pieces()).some((p) => p.id === 'piece-ancienne' && p.status === 'lue');
      i++
    ) {
      await new Promise((ok) => setTimeout(ok, 25));
    }
    // dans le dossier de B : ni le fournisseur, ni le numéro, ni les montants de la facture de A
    const chezB = JSON.stringify((await client.get(`/societes/${b}/dossier`).expect(200)).body);
    for (const secret of SECRETS) expect(chezB).not.toMatch(secret);
    expect((await pieces()).map((p) => ({ id: p.id, status: p.status, err: p.err }))).toEqual([
      { id: 'piece-ancienne', status: 'a_saisir', err: 'XML non reconnu (ni UBL, ni CII)' },
      { id: 'piece-volee', status: 'a_saisir', err: 'XML non reconnu (ni UBL, ni CII)' },
    ]);

    // le témoin : le propriétaire, lui, télécharge son fichier, et « Relire » le lit en entier
    expect((await proprietaire.telecharger(fichierA).expect(200)).body.toString('utf8')).toBe(
      FACTURE_SECRETE,
    );
    const relue = await proprietaire
      .post(`/societes/${a}/justificatifs/piece-marquee/relire`)
      .expect(200);
    expect(relue.body).toMatchObject({ lue: true });
    const chezA = (
      await proprietaire.get(`/societes/${a}/donnees/pieces/piece-marquee`).expect(200)
    ).body as Record<string, unknown>;
    expect(chezA).toMatchObject({
      status: 'lue',
      fournisseur: `Fournisseur ${MARQUE}`,
      numero: `FE-${MARQUE}`,
      ...MONTANTS,
    });
    // la même recherche, faite chez A, trouve chaque secret : chez B, elle verrait donc une fuite
    for (const secret of SECRETS) expect(JSON.stringify(chezA)).toMatch(secret);
  });

  it('les routes des super administrateurs sont fermées à tous les autres, administrateur test compris', async () => {
    const avant = await etat();
    const tous = [
      { nom: 'client de A', visiteur: proprietaire },
      { nom: 'lecteur de A', visiteur: lecteur },
      ...voisins,
    ];
    for (const { nom, visiteur } of tous) {
      for (const route of de([...SUPER_ADMIN, ...(nom === ADMIN_TEST_B ? [] : ADMINISTRATEUR)])) {
        const r = await essai(visiteur, route, a);
        expect({
          route: route.nom,
          statut: r.statut,
          erreur: (r.corps as { error?: string }).error,
        }).toEqual({ route: route.nom, statut: 403, erreur: 'forbidden' });
        expect(r.texte).not.toContain(MARQUE);
      }
    }
    expect(await etat()).toEqual(avant);
  });

  it('l’équipe du super administrateur n’ouvre aucun dossier, et ses seuls gestes confiés', async () => {
    const avant = await etat();
    const aide = async (nom: string, geste: boolean, ip: string): Promise<Visiteur> => {
      const droits = Object.fromEntries(GESTES_AIDE.map((g) => [g, geste]));
      await appli.prisma.utilisateur.create({
        data: { identifiant: nom, nom, role: 'AIDE', droits, motDePasse: await hacher('aide') },
      });
      return appli.visiteur(ip).connecter(nom, 'aide');
    };
    const tout = await aide('aide-complete@exemple.test', true, '203.0.113.20');
    const rien = await aide('aide-sans-geste@exemple.test', false, '203.0.113.21');
    for (const { qui, visiteur, ouvertes } of [
      { qui: 'tout confié', visiteur: tout, ouvertes: EQUIPE_DU_SUPER },
      {
        qui: 'rien confié',
        visiteur: rien,
        ouvertes: [
          'GET /administration',
          'POST /administration/recherche',
          'GET /administration/comptes/:id',
          'GET /administration/societes/:id',
        ],
      },
    ]) {
      const passent: string[] = [];
      for (const route of de([...SUPER_ADMIN, ...ADMINISTRATEUR])) {
        const r = await essai(visiteur, route, a);
        if (r.statut !== 403) passent.push(route.nom);
      }
      expect({ qui, passent: passent.sort() }).toEqual({ qui, passent: [...ouvertes].sort() });
      for (const route of de([...LECTURE, ...ECRITURE, ...SOUS_COMPTES, ...SITUATION])) {
        const r = await essai(visiteur, route, a);
        expect({ qui, route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
          qui,
          route: route.nom,
          statut: 403,
          corps: REFUS_SOCIETE,
        });
      }
    }
    expect({ ...((await etat()) as object), comptes: 0 }).toEqual({
      ...(avant as object),
      comptes: 0,
    });
  });

  it('pendant « Voir comme », aucune route n’écrit, dans aucun rôle', async () => {
    const avant = await etat();
    for (const identifiant of ['client-a@exemple.test', 'comptable-b@exemple.test']) {
      const { id } = await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant } });
      const vue = appli.visiteur('203.0.113.22');
      const r = await admin.post('/auth/voir-comme', { compte: id }).expect(200);
      vue.jeton = (r.body as { jeton: string }).jeton;
      const societe = identifiant.startsWith('client') ? a : b;
      for (const route of routes) {
        if (route.methode === 'get' || PUBLIQUES.includes(route.nom)) continue;
        if (PERMISES_EN_REGARDANT.includes(route.nom)) continue;
        const e = await essai(vue, route, societe);
        expect({ route: route.nom, statut: e.statut, corps: e.corps }).toEqual({
          route: route.nom,
          statut: 403,
          corps: { error: 'regarde', message: MESSAGES.tuRegardes },
        });
      }
      // et il voit ce que voit ce compte, ni plus ni moins
      const moi = (await vue.get('/moi').expect(200)).body as {
        login: string;
        societes: unknown[];
      };
      expect(moi).toMatchObject({ login: identifiant, societes: [{ id: societe }] });
      await vue.get(`/societes/${societe === a ? b : a}/dossier`).expect(403);
      await vue.get('/administration').expect(403);
      await vue.post('/auth/deconnexion').expect(200);
      await vue.get('/moi').expect(401);
    }
    expect(await etat()).toEqual(avant);
    await admin.get('/moi').expect(200);
  });

  it('les routes du comptable sont fermées à tous les autres, et ne montrent que ses clients', async () => {
    const avant = await etat();
    const comptableB = voisins.find((v) => v.nom === 'comptable de B')?.visiteur as Visiteur;
    for (const { nom, visiteur } of [
      { nom: 'client de A', visiteur: proprietaire },
      { nom: 'super administrateur', visiteur: admin },
      ...voisins.filter((v) => v.visiteur !== comptableB),
    ]) {
      for (const route of de(CABINET)) {
        const r = await essai(visiteur, route, a);
        expect({ qui: nom, route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
          qui: nom,
          route: route.nom,
          statut: 403,
          corps: PAS_COMPTABLE,
        });
      }
    }
    for (const route of de(CABINET.filter((nom) => nom.includes(':societeId')))) {
      const r = await essai(comptableB, route, a);
      expect({ route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
        route: route.nom,
        statut: 403,
        corps: REFUS_SOCIETE,
      });
    }
    // un comptable en lecture seule voit ses clients, sans rien changer
    for (const route of de(CABINET)) {
      const r = await essai(lecteur, route, a);
      if (route.methode === 'get') expect(r.statut, route.nom).toBe(200);
      else
        expect({ route: route.nom, corps: r.corps }).toEqual({
          route: route.nom,
          corps: REFUS_LECTURE_SEULE,
        });
    }
    expect(await etat()).toEqual(avant);
  });

  it('un collaborateur lit les clients confiés, et n’a aucune des autres routes du comptable', async () => {
    const [comptable, membre] = await Promise.all(
      ['comptable-equipe@exemple.test', 'collaborateur@exemple.test'].map(async (identifiant) => {
        await appli.compte({ identifiant, role: 'comptable' });
        return appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant } });
      }),
    );
    if (!comptable || !membre) throw new Error('Comptes absents');
    await appli.prisma.accesSociete.create({
      data: { utilisateurId: comptable.id, societeId: a },
    });
    await appli.prisma.utilisateur.update({
      where: { id: membre.id },
      data: {
        role: 'COLLABORATEUR',
        cabinetId: comptable.id,
        droits: PROFILS_CABINET.saisie.droits,
        acces: { create: { societeId: a, donneParId: comptable.id } },
      },
    });
    const v = await appli
      .visiteur('203.0.113.21')
      .connecter(membre.identifiant, MOT_DE_PASSE_COMPTE);
    const avant = await etat();
    for (const route of de(CABINET)) {
      const r = await essai(v, route, a);
      if (CABINET_LECTURE.includes(route.nom)) expect(r.statut, route.nom).toBe(200);
      else expect({ route: route.nom, corps: r.corps }).toMatchObject({ corps: PAS_COMPTABLE });
      // les comptes du client et ses invitations restent au comptable
      expect(r.texte, route.nom).not.toContain('client-a@exemple.test');
    }
    for (const route of de([...SUPER_ADMIN, ...ADMINISTRATEUR, ...SOUS_COMPTES]))
      expect((await essai(v, route, a)).statut, route.nom).toBe(403);
    for (const route of de([...LECTURE, ...ECRITURE, ...SOUS_COMPTES]))
      expect((await essai(v, route, b)).corps, route.nom).toEqual(REFUS_SOCIETE);
    expect(await etat()).toEqual(avant);
    await appli.prisma.utilisateur.deleteMany({
      where: { id: { in: [comptable.id, membre.id] } },
    });
  });

  it('l’onglet Situation : fermé à tous tant que le super administrateur ne l’ouvre pas', async () => {
    const avant = await etat();
    for (const { nom, visiteur, societeId } of [
      { nom: 'client de A', visiteur: proprietaire, societeId: a },
      { nom: 'lecteur de A', visiteur: lecteur, societeId: a },
      ...voisins
        .filter((v) => v.nom !== ADMIN_TEST_B)
        .map(({ nom, visiteur }) => ({ nom, visiteur, societeId: b })),
    ]) {
      for (const route of de(SITUATION)) {
        const r = await essai(visiteur, route, societeId);
        const attendu =
          route.methode === 'post' && nom.startsWith('lecteur')
            ? REFUS_LECTURE_SEULE
            : { error: 'droits', message: REFUS_DROITS.situation };
        expect({ nom, route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
          nom,
          route: route.nom,
          statut: 403,
          corps: attendu,
        });
      }
    }
    // les administrateurs l'ont toujours, pour l'essayer
    for (const [visiteur, societeId] of [
      [admin, a],
      [voisins.find((v) => v.nom === ADMIN_TEST_B)?.visiteur as Visiteur, b],
    ] as const)
      for (const route of de(SITUATION.filter((nom) => nom.startsWith('GET '))))
        expect([200, 400], route.nom).toContain((await essai(visiteur, route, societeId)).statut);
    expect(await etat()).toEqual(avant);
  });

  /** Un comptable de la société A à qui la Situation est ouverte, le temps d'un essai. */
  const avecSituation = async (
    situation: 'PLUS' | 'SEULE',
    essayer: (v: Visiteur) => Promise<void>,
  ): Promise<void> => {
    const identifiant = 'comptable-situation@exemple.test';
    await appli.compte({ identifiant, role: 'comptable' });
    // la société a déjà son comptable, en lecture seule : celui-ci s'y ajoute, comme après une reprise
    await appli.prisma.utilisateur.update({
      where: { identifiant },
      data: { situation, acces: { create: { societeId: a } } },
    });
    await essayer(await appli.visiteur('203.0.113.23').connecter(identifiant, MOT_DE_PASSE_COMPTE));
    await appli.prisma.utilisateur.delete({ where: { identifiant } });
  };
  /** Toutes ses routes, sauf celles qui écrivent même sans rien envoyer : elles sont dans `situation.spec.ts`. */
  const essayables = [...LECTURE, ...ECRITURE, ...SITUATION].filter(
    (nom) =>
      !nom.startsWith('DELETE ') &&
      nom !== 'POST /societes/:societeId/situation/reprise' &&
      nom !== 'PUT /societes/:societeId/reglages/:reglage',
  );

  it('« Situation seule » n’ouvre que ses routes', async () => {
    await avecSituation('SEULE', async (v) => {
      const avant = await etat();
      for (const route of de(essayables)) {
        const r = await essai(v, route, a);
        const ferme = (r.corps as { message?: string } | null)?.message === REFUS_SITUATION_SEULE;
        expect({
          route: route.nom,
          ferme: SITUATION_SEULE.includes(route.nom) ? false : ferme,
        }).toEqual({ route: route.nom, ferme: !SITUATION_SEULE.includes(route.nom) });
        if (ferme) expect(r.statut).toBe(403);
        // les factures, la banque et les justificatifs du dossier ne sortent pas
        if (!/exports|dossier$/.test(route.nom))
          expect(r.texte, route.nom).not.toContain('b-marque');
      }
      expect(await etat()).toEqual(avant);
    });
  });

  it('l’équipe d’un client : à son compte principal, ni au comptable, ni à l’administrateur', async () => {
    const avant = await etat();
    for (const { nom, visiteur } of [
      { nom: 'comptable de A', visiteur: lecteur },
      { nom: 'super administrateur', visiteur: admin },
    ])
      for (const route of de(SOUS_COMPTES))
        expect((await essai(visiteur, route, a)).statut, `${nom} · ${route.nom}`).toBe(403);
    const statuts: number[] = [];
    for (const route of de(SOUS_COMPTES))
      statuts.push((await essai(proprietaire, route, a)).statut);
    // la liste ; un formulaire vide ; une invitation et un compte qui n'existent pas
    expect(statuts).toEqual([200, 400, 404, 404]);
    expect(await etat()).toEqual(avant);
  });

  it('un client limité par son comptable n’obtient que ce qui lui est ouvert, sur chaque route', async () => {
    expect(Object.keys(ROUTES_CLIENT).sort()).toEqual([...LECTURE, ...ECRITURE].sort());
    const identifiant = 'client-limite@exemple.test';
    await appli.compte({ identifiant, role: 'client', societes: [a] });
    const limite = await appli.visiteur('203.0.113.20').connecter(identifiant, MOT_DE_PASSE_COMPTE);
    const autoriser = async (o: Partial<Droits>): Promise<void> => {
      await appli.prisma.accesSociete.updateMany({
        where: { societeId: a, utilisateur: { identifiant } },
        data: { droits: lireDroits(o) },
      });
    };

    // tout est fermé : rien ne s'écrit, et rien du dossier ne sort, à part le nom de la société
    await autoriser({});
    const avant = await etat();
    for (const route of de([...LECTURE, ...ECRITURE])) {
      const r = await essai(limite, route, a);
      const texte = r.texte.replaceAll(new RegExp(`Soci\\S+ ${MARQUE}`, 'g'), '');
      for (const secret of SECRETS) expect(texte, route.nom).not.toMatch(secret);
      const libre = ROUTES_CLIENT[route.nom] === SANS_RUBRIQUE;
      if (libre && LECTURE.includes(route.nom)) expect(r.statut, route.nom).toBe(200);
      else expect([400, 403, 404], route.nom).toContain(r.statut);
      if (r.statut === 403) expect((r.corps as { error: string }).error, route.nom).toBe('droits');
    }
    // le fichier du dossier, demandé par son numéro : introuvable
    for (const suite of ['', '/lisible'])
      await limite.get(`/fichiers/${fichierA}${suite}`).expect(404);
    expect(await etat()).toEqual(avant);

    // chaque rubrique, seule : elle ouvre ses routes, et pas celles des autres
    const rubriques = Object.keys(lireDroits({})) as Rubrique[];
    for (const rubrique of rubriques) {
      for (const niveau of ['voir', 'faire'] as const) {
        await autoriser({ [rubrique]: niveau });
        for (const route of de(LECTURE)) {
          const attendu = ROUTES_CLIENT[route.nom];
          if (attendu === SANS_RUBRIQUE) continue;
          const r = await essai(limite, route, a);
          const ouverte = attendu?.includes(rubrique);
          const nom = `${rubrique} à ${niveau} · ${route.nom}`;
          if (ouverte) expect([200, 400], nom).toContain(r.statut);
          else expect([403, 404], nom).toContain(r.statut);
        }
        // « voir » n'écrit jamais ; « faire » passe la garde (le corps vide est refusé ensuite)
        for (const route of de(ECRITURE).filter((x) => x.methode !== 'delete')) {
          const attendu = ROUTES_CLIENT[route.nom];
          if (attendu === SANS_RUBRIQUE || route.nom.includes('synchroniser')) continue;
          const ouverte = niveau === 'faire' && attendu?.includes(rubrique);
          if (ouverte) continue;
          const r = await essai(limite, route, a);
          const nom = `${rubrique} à ${niveau} · ${route.nom}`;
          expect({ nom, statut: r.statut, erreur: (r.corps as { error?: string }).error }).toEqual({
            nom,
            statut: 403,
            erreur: 'droits',
          });
        }
      }
    }
    expect(await etat()).toEqual(avant);
    await appli.prisma.utilisateur.delete({ where: { identifiant } });
  });

  it('en lecture seule : tout se lit, rien ne s’écrit', async () => {
    const avant = await etat();
    for (const route of de(ECRITURE)) {
      const r = await essai(lecteur, route, a);
      expect({ route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
        route: route.nom,
        statut: 403,
        corps: REFUS_LECTURE_SEULE,
      });
    }
    for (const route of de(LECTURE)) {
      const r = await essai(lecteur, route, a);
      expect([401, 403], `${route.nom} → ${r.statut}`).not.toContain(r.statut);
    }
    // les réglages de son propre compte restent permis (comme en v1), pas le reste
    expect((await lecteur.post('/securite/mot-de-passe', {})).status).toBe(400);
    expect(await etat()).toEqual(avant);
  });

  it('témoin : le client de la société A, lui, passe partout dans sa société', async () => {
    // lectures : de vraies réponses, avec ses données
    const statuts: Record<string, number> = {};
    for (const route of de(LECTURE))
      statuts[route.nom] = (await essai(proprietaire, route, a)).statut;
    // l'OCR d'un fichier XML ne donne rien d'utile ; sans Tesseract sur la machine, la route le dit (501)
    const ocr = statuts['GET /societes/:societeId/ocr/:fileId'];
    expect([200, 501]).toContain(ocr);
    expect(statuts).toEqual({
      ...Object.fromEntries(LECTURE.map((nom) => [nom, 200])),
      'GET /societes/:societeId/ocr/:fileId': ocr,
      // un formulaire vide n'est pas un bulletin
      'POST /societes/:societeId/calculs/bulletin': 400,
    });
    const dossier = await essai(
      proprietaire,
      de(['GET /societes/:societeId/dossier'])[0] as Route,
      a,
    );
    expect(dossier.texte).toContain(MARQUE);
    // écritures : aucune n'est refusée pour une question d'accès
    for (const route of de(ECRITURE)) {
      const r = await essai(proprietaire, route, a);
      expect([401, 403], `${route.nom} → ${r.statut}`).not.toContain(r.statut);
    }
    // et dans la société B, il est refusé comme les autres
    for (const route of de([...LECTURE, ...ECRITURE])) {
      const r = await essai(proprietaire, route, b);
      expect({ route: route.nom, statut: r.statut, corps: r.corps }).toEqual({
        route: route.nom,
        statut: 403,
        corps: REFUS_SOCIETE,
      });
    }
  });

  // après le témoin : ces routes écrivent pour de bon
  it('la Situation « en plus » ouvre aussi toutes les autres routes du comptable', async () => {
    await avecSituation('PLUS', async (v) => {
      for (const route of de(essayables)) {
        const r = await essai(v, route, a);
        expect([401, 403], `${route.nom} → ${r.statut}`).not.toContain(r.statut);
      }
    });
  });
});
