import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Dossier, resultat, tvaQ } from '@compta/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Configuration } from '../src/config/configuration';
import { DossierService, table } from '../src/dossier/dossier.service';
import { COLLECTIONS_V1, LISTES } from '../src/dossier/tables';
import { executer } from '../src/reprise/commande';
import { ErreurReprise } from '../src/reprise/lecture-v1';
import { codeDeSortie, texteRapport } from '../src/reprise/rapport';
import {
  type OptionsReprise,
  type Rapport,
  Reprise,
  type ServicesReprise,
} from '../src/reprise/reprise';
import { PREFIXE_V1 } from '../src/securite/mots-de-passe';
import { Secrets } from '../src/securite/secrets';
import { Appli, MOT_DE_PASSE_ADMIN, type Visiteur } from './appli';
import { jeu, jeuComplet } from './jeux';
import { MOT_DE_PASSE_ADMIN_V1, ServeurV1, Telephone, codeFaux } from './v1-reelle';

/**
 * La reprise des données de la v1, de bout en bout : la vraie v1 (`server.js`)
 * est lancée et remplie par ses propres routes avec des données inventées,
 * puis son dossier de données est repris dans la v2.
 */

// ── tout ce qui suit est inventé pour les tests ──
const COMPTABLE = { login: 'comptable@cabinet-exemple.test', motDePasse: 'comptable-invente-2026' };
const CLIENT = { login: 'client.lecture@exemple.test', motDePasse: 'client-invente-2026' };
const PATRON = { login: 'patron-bis', motDePasse: 'patron-bis-invente-2026' };
const ANCIEN = { login: 'ancien@exemple.test', motDePasse: 'ancien-invente-2026' };
const INSCRITE = { login: 'nouvelle@exemple.test', motDePasse: 'inscrite-inventee-2026' };
const SEULEMENT_V2 = { login: 'seulement-v2@exemple.test', motDePasse: 'essai-tout-neuf-2026' };

const PDF = Buffer.from('%PDF-1.4\n% facture inventée pour les tests\n%%EOF\n');
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('image inventée pour les tests'),
]);
const PDF_INSCRITE = Buffer.from('%PDF-1.4\n% justificatif de la société inscrite\n%%EOF\n');
const PDF_ANCIEN = Buffer.from('%PDF-1.7\n% fichier déposé avant le suivi des sociétés\n%%EOF\n');
const PDF_NOUVEAU = Buffer.from('%PDF-1.4\n% fichier déposé après la première reprise\n%%EOF\n');
const ID_ANCIEN_FICHIER = '0123456789abcdef0123456789abcdef.pdf';

/** La société principale : un dossier complet, avec les quatre réglages remplis. */
function dossierPrincipal(): Dossier {
  const d = jeuComplet(3, { taille: 0.4 });
  // des taux changés dans l'écran Paie (valeurs d'essai, celles des tests du moteur)
  d.taux = { smicH: 12.31, maj: '2026-11-01', pmss: 4005 };
  // le solde bancaire, comme le formulaire de la v1 l'enregistre : le texte tapé
  d.cfg = { ...d.cfg, soldeBanque: '1 234,56', soldeDate: '2026-11-30' };
  return d;
}

/** État Qonto inventé, de la forme que le serveur de la v1 écrit dans `config/qonto`. */
const QONTO = {
  lastSync: '2026-12-01T08:00:00.000Z',
  lastTry: '2026-12-01T08:00:00.000Z',
  comptes: [
    { nom: 'Compte principal', iban: 'FR76 •••• 0000', solde: 12345.67 },
    { nom: 'Compte secondaire', iban: 'FR76 •••• 1111', solde: -0.5 },
  ],
  dernier: { nouvelles: 3, misesAJour: 1, justificatifs: 2, factures: 0, erreurs: [] },
  error: '',
};

/** Une fiche faite pour mettre le rangement à l'épreuve : champs inconnus, mauvais types, caractères rares. */
const CLIENT_BIZARRE = {
  nom: 'Cliente Éxemple & Fils « test » 🙂',
  inconnu: { liste: [1, 'deux', null, { vrai: true }], vide: {}, tableau: [] },
  montant: '12,50',
  nul: null,
  grand: 1.2345678901234567e19,
  petit: 0.1 + 0.2,
  note: 'avant\u0000après',
};
/** La même, comme la base peut la garder : le caractère nul est retiré. */
const CLIENT_BIZARRE_REPRIS = { ...CLIENT_BIZARRE, note: 'avantaprès' };

type Json = null | boolean | number | string | Json[] | { [cle: string]: Json };
type BaseV1 = Record<string, Record<string, Record<string, Json>>> & {
  version: number;
  nomProvisoire?: string;
};
/** Un compte, comme le rendent `/api/utilisateurs` (v1) et `/comptes` (v2). */
interface LigneCompte {
  login: string;
  nom: string;
  role: string;
  societes: string[];
  lecture: boolean;
  cree: string;
  derniere: string;
  inscrit: boolean;
}
type LigneJournal = Record<string, unknown>;

/** Lit un fichier JSON du dossier de la v1. */
const lire = <T>(dossier: string, ...chemin: string[]): T =>
  JSON.parse(readFileSync(join(dossier, ...chemin), 'utf8')) as T;

/** Le dossier que l'écran de la v1 construit à partir d'une base (`/api/all`). */
function dossierAttendu(base: BaseV1): Record<string, unknown> {
  const d: Record<string, unknown> = {};
  for (const liste of COLLECTIONS_V1) {
    const o = base[liste] ?? {};
    d[liste] = Object.keys(o)
      .sort()
      .map((id) => ({ id, ...o[id] }));
  }
  const config = base.config ?? {};
  d.cfg = config.societe ?? {};
  d.taux = config.taux ?? {};
  d.ouv = config.ouverture ?? {};
  d.soc = config.social ?? {};
  // réglage de la v2 (page « Bilan et liasse ») : vide, la v1 ne le connaît pas
  d.fiscal = {};
  // les modèles de facture aussi
  d.modeles = {};
  // ni l'onglet Situation, avec Banque bis
  d.banqueBis = [];
  d.situation = {};
  return d;
}

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const ids = (liste: { id: string }[]): string[] => liste.map((s) => s.id).sort();

describe('reprise des données de la v1', () => {
  let appli: Appli;
  /** Le même serveur, code à la connexion éteint : le patron, repris sans code, y ouvre ses dossiers. */
  let sansCode: Appli;
  let services: ServicesReprise;
  let reprise: Reprise;
  /** Le dossier de données de la v1. */
  let source: string;
  /** Le dossier où la v2 range les fichiers déposés. */
  let dossierFichiers: string;
  /** Les sociétés de la v1, en plus de la principale. */
  let atelier: string;
  let enAttente: string;
  let inscrite: string;
  const fichiers: { id: string; societe: string; contenu: Buffer }[] = [];
  /** Les téléphones (double authentification) et les codes de secours. */
  let telAdmin: Telephone;
  let telComptable: Telephone;
  let secoursAdmin: string[] = [];
  let secoursComptable: string[] = [];
  /** Ce que la v1 répondait juste avant d'être arrêtée. */
  let comptesV1: LigneCompte[];
  let societesV1: { id: string; nom: string; siret: string }[];
  let journalV1: LigneJournal[];
  let premier: Rapport;

  const lancer = (options: Partial<OptionsReprise> = {}): Promise<Rapport> =>
    reprise.lancer({ source, ...options });
  const action = (r: Rapport, id: string): string | undefined =>
    r.societes.find((s) => s.id === id)?.action;
  const patron = (): Promise<Visiteur> =>
    sansCode.visiteur().connecter(PATRON.login, PATRON.motDePasse);

  /** Nombre de lignes de chaque table : sert à prouver que rien n'a été écrit, ou rien en double. */
  async function compterTout(): Promise<Record<string, number>> {
    const tables = await appli.prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'
      ORDER BY tablename`;
    const nombres: Record<string, number> = {};
    for (const { tablename } of tables) {
      const [ligne] = await appli.prisma.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM "${tablename}"`,
      );
      nombres[tablename] = Number(ligne?.n ?? 0);
    }
    return nombres;
  }

  /** Le compteur de modifications de chaque société. */
  async function versions(): Promise<Record<string, number>> {
    const lignes = await appli.prisma.societe.findMany({ select: { id: true, version: true } });
    return Object.fromEntries(lignes.map((s) => [s.id, s.version]));
  }

  /** Se connecte à la v2 avec un code de sécurité (double authentification). */
  async function connecterAvecCode(
    identifiant: string,
    motDePasse: string,
    code: string,
    ip: string,
  ): Promise<{ visiteur: Visiteur; status: number }> {
    const visiteur = appli.visiteur(ip);
    const etape = await visiteur.post('/auth/connexion', { identifiant, motDePasse }).expect(200);
    expect(etape.body.etape).toBe('code');
    const r = await visiteur.post('/auth/code', { jeton: etape.body.jeton, code });
    if (r.status === 200) visiteur.jeton = r.body.jeton as string;
    return { visiteur, status: r.status };
  }

  /** Remplit la v1 par ses propres routes, comme le feraient ses utilisateurs. */
  async function remplirV1(v1: ServeurV1): Promise<void> {
    const admin = await v1.admin();

    // ── la société principale : un dossier complet, une fiche bizarre, un état Qonto ──
    await admin.ecrireDossier(dossierPrincipal());
    await admin.ecrire('clients', 'bizarre', CLIENT_BIZARRE);
    await admin.ecrire('config', 'qonto', QONTO);

    // ── deux sociétés ajoutées par l'administrateur : l'une remplie, l'autre pas encore ──
    const ajouter = async (nom: string): Promise<string> =>
      (await admin.api<{ id: string }>('POST', '/api/societes', { nom })).id;
    atelier = await ajouter('Atelier Exemple');
    await admin.ecrireDossier(jeu(8, { taille: 0.3 }), atelier);
    enAttente = await ajouter('Société en attente');

    // ── une autre, créée par la page d'inscription publique ──
    const nouvelle = v1.visiteur('203.0.113.31');
    inscrite = await nouvelle.inscrire({
      nom: 'Nouvelle Exemple',
      email: INSCRITE.login,
      motDePasse: INSCRITE.motDePasse,
      societe: 'Boutique Inventée',
      siret: '000 000 000 00018',
    });
    await nouvelle.ecrire(
      'clients',
      'c1',
      { nom: 'Premier client inventé', ville: '00000 Villefictive' },
      inscrite,
    );

    // ── les comptes ──
    const compte = (o: object): Promise<unknown> => admin.api('POST', '/api/utilisateurs', o);
    await compte({
      login: COMPTABLE.login,
      nom: 'Camille Comptable',
      role: 'comptable',
      societes: ['main', atelier],
      password: COMPTABLE.motDePasse,
    });
    await compte({
      login: CLIENT.login,
      nom: 'Claude Client',
      role: 'client',
      societes: [atelier],
      lecture: true,
      password: CLIENT.motDePasse,
    });
    await compte({
      login: PATRON.login,
      nom: 'Patron Bis',
      role: 'superadmin',
      societes: [],
      password: PATRON.motDePasse,
    });
    await compte({
      login: ANCIEN.login,
      nom: 'Ancien Salarié',
      role: 'client',
      societes: ['main'],
      password: ANCIEN.motDePasse,
    });

    // ── les fichiers déposés, et les fiches qui les citent ──
    const facture = await admin.deposer('facture inventée.pdf', PDF);
    fichiers.push({ id: facture, societe: 'main', contenu: PDF });
    await admin.ecrire('pieces', 'piece-fichier', {
      fileId: facture,
      name: 'facture inventée.pdf',
      status: 'lue',
      ttc: 120,
      tva: 20,
      ht: 100,
      date: '2026-03-14',
    });
    const image = await admin.deposer('photo.png', PNG, atelier);
    fichiers.push({ id: image, societe: atelier, contenu: PNG });
    await admin.ecrire(
      'documents',
      'doc-image',
      { nom: 'Photo du local', fichier: { id: image, name: 'photo.png' } },
      atelier,
    );
    const justificatif = await nouvelle.deposer('ticket.pdf', PDF_INSCRITE, inscrite);
    fichiers.push({ id: justificatif, societe: inscrite, contenu: PDF_INSCRITE });

    // ── la double authentification : l'administrateur principal et la comptable ──
    const miseEnPlace = await admin.activerDoubleAuth();
    telAdmin = new Telephone(miseEnPlace.secret);
    secoursAdmin = miseEnPlace.codes;
    const comptable = v1.visiteur('203.0.113.32');
    expect(await comptable.connecter(COMPTABLE.login, COMPTABLE.motDePasse)).toBe(true);
    const sienne = await comptable.activerDoubleAuth();
    telComptable = new Telephone(sienne.secret);
    secoursComptable = sienne.codes;
    // la comptable se reconnecte avec un code, puis avec un code de secours (qui ne servira plus)
    expect(
      await v1
        .visiteur('203.0.113.33')
        .connecter(COMPTABLE.login, COMPTABLE.motDePasse, await telComptable.code('v1')),
    ).toBe(true);
    expect(
      await v1
        .visiteur('203.0.113.34')
        .connecter(COMPTABLE.login, COMPTABLE.motDePasse, secoursComptable[0]),
    ).toBe(true);

    // ── de quoi remplir le journal : un mot de passe faux, des appareils déconnectés ──
    expect(await v1.visiteur('203.0.113.35').connecter(CLIENT.login, 'pas-le-bon-mot')).toBe(false);
    const autrePatron = v1.visiteur('203.0.113.36');
    expect(await autrePatron.connecter(PATRON.login, PATRON.motDePasse)).toBe(true);
    await autrePatron.api('POST', '/api/securite/deconnexion', {});

    // la v1 rapproche toute seule les justificatifs et la banque, 400 ms après la dernière écriture
    await new Promise((ok) => setTimeout(ok, 700));
    comptesV1 = await admin.api('GET', '/api/utilisateurs');
    societesV1 = await admin.api('GET', '/api/societes');
    journalV1 = await admin.api('GET', '/api/securite/journal');
  }

  beforeAll(async () => {
    const v1 = await ServeurV1.demarrer();
    source = v1.dossier;
    try {
      await remplirV1(v1);
    } finally {
      await v1.arreter();
    }
    // un fichier d'avant le suivi des sociétés : la v1 le donne à la société principale
    writeFileSync(join(source, 'justificatifs', ID_ANCIEN_FICHIER), PDF_ANCIEN);
    fichiers.push({ id: ID_ANCIEN_FICHIER, societe: 'main', contenu: PDF_ANCIEN });

    appli = await Appli.demarrer({ COMPTA_2FA: '1' });
    dossierFichiers = appli.app.get(Configuration).dossierFichiers;
    services = {
      prisma: appli.prisma,
      redis: appli.redis,
      dossiers: appli.app.get(DossierService),
      secrets: appli.app.get(Secrets),
      dossierFichiers,
    };
    reprise = new Reprise(services);
    sansCode = await Appli.demarrer(
      { COMPTA_2FA: '0', COMPTA_DATA: process.env.COMPTA_DATA },
      true,
    );
  }, 180_000);

  afterAll(async () => {
    await sansCode?.fermer();
    await appli?.fermer();
    if (source) rmSync(source, { recursive: true, force: true });
  });

  it('un essai à blanc dit ce qui serait fait, et n’écrit rien', async () => {
    const avant = await compterTout();
    const rapport = await lancer({ essai: true });
    expect(rapport.etat).toBe('essai');
    expect(rapport.blocages).toEqual([]);
    expect(rapport.societes.map((s) => [s.id, s.action])).toEqual([
      ['main', 'creee'],
      ...[atelier, enAttente, inscrite].sort().map((id) => [id, 'creee']),
    ]);
    expect(rapport.comptes.crees).toHaveLength(5);
    expect(rapport.fichiers).toMatchObject({ v1: 4, copies: 4, dejaEnPlace: 0 });
    expect(await compterTout()).toEqual(avant);
    expect(readdirSync(dossierFichiers)).toEqual([]);
    const texte = texteRapport(rapport);
    expect(texte).toContain("ESSAI À BLANC — rien n'a été écrit. La reprise est possible.");
    expect(texte).toContain('sera créée dans la v2');
    expect(codeDeSortie(rapport)).toBe(0);
  });

  it('la reprise réussit : tout est écrit, relu, et identique à la v1', async () => {
    premier = await lancer();
    telAdmin.reprise();
    telComptable.reprise();
    expect(premier.etat).toBe('reussie');
    expect(premier.blocages).toEqual([]);
    expect(premier.nonRepris).toEqual([]);
    expect(premier.fichiers.manquants).toEqual([]);
    expect(codeDeSortie(premier)).toBe(0);
    expect(premier.societes).toHaveLength(4);
    for (const s of premier.societes) {
      expect(s.action).toBe('creee');
      expect(s.apres?.ecarts).toEqual([]);
      expect(s.apres?.comptage).toEqual(s.avant.comptage);
      expect(s.apres?.totaux).toEqual(s.avant.totaux);
      expect(s.apres?.identiques).toBe(s.apres?.fiches);
    }
    // le rapport compte ce qu'il y a vraiment dans les fichiers de la v1
    const main = lire<BaseV1>(source, 'db.json');
    const principale = premier.societes[0];
    for (const liste of COLLECTIONS_V1) {
      expect(principale?.avant.comptage[liste]).toBe(Object.keys(main[liste] ?? {}).length);
    }
    expect(principale?.avant.comptage.reglages).toBe(4);
    expect(principale?.avant.fichiers).toBe(2);
    expect(principale?.nettoyees).toBe(1);
    const vide = premier.societes.find((s) => s.id === enAttente);
    expect(vide?.nom).toBe('Société en attente');
    expect(Object.values(vide?.avant.comptage ?? { x: 1 }).every((n) => n === 0)).toBe(true);
    expect(premier.comptes).toMatchObject({
      v1: 5,
      parRole: { superadmin: 1, comptable: 1, client: 3 },
      misAJour: [],
      inchanges: 0,
      retires: [],
      admin: 'repris',
      doubleAuth: 2,
      // dix codes chacun, moins celui que la comptable a utilisé dans la v1
      codesSecours: 19,
      // la comptable a deux sociétés, les trois clients une chacun, le super administrateur aucune
      acces: 5,
      ecarts: [],
    });
    expect([...premier.comptes.crees].sort()).toEqual(
      [COMPTABLE, CLIENT, PATRON, ANCIEN, INSCRITE].map((c) => c.login).sort(),
    );
    expect(premier.fichiers).toMatchObject({ v1: 4, copies: 4, dejaEnPlace: 0, ecarts: [] });
    expect(journalV1.length).toBeGreaterThan(8);
    expect(premier.journal).toEqual({
      v1: journalV1.length,
      repris: journalV1.length,
      dejaLa: 0,
      tropAnciennes: 0,
    });
    expect(readdirSync(dossierFichiers).sort()).toEqual(fichiers.map((f) => f.id).sort());
  });

  it('le rapport affiche les nombres par société et le contrôle des totaux avant et après', () => {
    const texte = texteRapport(premier);
    expect(texte).toContain(
      "REPRISE RÉUSSIE — tout ce qui vient de la v1 est dans la v2, à l'identique.",
    );
    for (const nom of [
      'Société Fictive 3 (main)',
      `Société Fictive 8 (${atelier})`,
      `Société en attente (${enAttente})`,
      `Boutique Inventée (${inscrite})`,
    ]) {
      expect(texte).toContain(`● ${nom} — créée dans la v2`);
    }
    expect(texte).toMatch(/Factures\s+\d+\s+\d+\s+identique/);
    expect(texte).toMatch(/Réglages\s+4\s+4\s+identique/);
    expect(texte).toMatch(/Chiffre d'affaires HT\s+[\d ]+,\d\d €\s+[\d ]+,\d\d €\s+identique/);
    expect(texte).toMatch(/TVA à payer\s+-?[\d ]+,\d\d €\s+-?[\d ]+,\d\d €\s+identique/);
    expect(texte).toMatch(
      /Banque, en tout : mouvements\s+-?[\d ]+,\d\d €\s+-?[\d ]+,\d\d €\s+identique/,
    );
    // le solde tapé « 1 234,56 » dans la v1 est lu comme le lisent ses écrans
    expect(texte).toMatch(
      /Solde bancaire connu\s+1 234,56 € au 30\/11\/2026\s+1 234,56 € au 30\/11\/2026\s+identique/,
    );
    expect(texte).toContain(
      '1 fiche contenait un caractère que la base ne sait pas garder : il a été retiré.',
    );
    expect(texte).not.toContain('DIFFÉRENT');
    // ni mot de passe, ni secret dans le rapport
    for (const secret of [
      COMPTABLE.motDePasse,
      MOT_DE_PASSE_ADMIN_V1,
      MOT_DE_PASSE_ADMIN,
      telAdmin.secret,
      telComptable.secret,
      ...secoursAdmin,
      ...secoursComptable,
    ]) {
      expect(texte).not.toContain(secret);
    }
  });

  it('les totaux annoncés sont bien ceux que le moteur calcule sur les données de la v1', () => {
    const main = lire<BaseV1>(source, 'db.json');
    const d = dossierAttendu(main) as unknown as Dossier;
    const principale = premier.societes[0];
    expect(principale?.avant.totaux.annees.length).toBeGreaterThan(0);
    let chiffre = 0;
    for (const a of principale?.avant.totaux.annees ?? []) {
      expect(a.ca).toBe(resultat(d, a.annee).ca);
      const tva = tvaQ(d, a.annee, 0);
      expect([a.tvaCollectee, a.tvaDeductible, a.tvaAPayer]).toEqual([tva.coll, tva.ded, tva.net]);
      chiffre += Math.abs(a.ca) + Math.abs(a.tvaCollectee) + a.banqueLignes;
    }
    // le jeu d'essai n'est pas vide : le contrôle porte sur de vrais montants
    expect(chiffre).toBeGreaterThan(1000);
    expect(principale?.avant.totaux).toMatchObject({
      banqueLignes: Object.keys(main.banque ?? {}).length,
      soldeBanque: 1234.56,
      soldeDate: '2026-11-30',
    });
  });

  it('rejouée telle quelle, la reprise ne récrit rien et ne crée aucun doublon', async () => {
    const avant = await compterTout();
    const compteurs = await versions();
    const rapport = await lancer();
    expect(rapport.etat).toBe('reussie');
    expect(codeDeSortie(rapport)).toBe(0);
    for (const s of rapport.societes) {
      expect(s.action).toBe('inchangee');
      // rien n'est récrit, mais tout est relu et comparé quand même
      expect(s.apres?.ecarts).toEqual([]);
      expect(s.apres?.identiques).toBe(s.apres?.fiches);
      expect(s.apres?.totaux).toEqual(s.avant.totaux);
    }
    expect(rapport.comptes).toMatchObject({
      crees: [],
      misAJour: [],
      inchanges: 5,
      retires: [],
      admin: 'inchange',
      ecarts: [],
    });
    expect(rapport.fichiers).toMatchObject({ v1: 4, copies: 0, dejaEnPlace: 4, ecarts: [] });
    expect(rapport.journal).toMatchObject({ repris: 0, dejaLa: journalV1.length });
    // seule ligne en plus : celle qui note la reprise dans le journal
    expect(await compterTout()).toEqual({
      ...avant,
      journal_securite: (avant.journal_securite ?? 0) + 1,
    });
    expect(await versions()).toEqual(compteurs);
    expect(texteRapport(rapport)).toContain(
      'inchangée depuis la dernière reprise : rien à récrire',
    );
  });

  it('l’API de la v2 sert exactement les fiches de la v1, pour chaque société', async () => {
    const v = await patron();
    const bases: [string, BaseV1][] = [
      ['main', lire<BaseV1>(source, 'db.json')],
      ...[atelier, enAttente, inscrite].map((id): [string, BaseV1] => [
        id,
        lire<BaseV1>(source, 'societes', `${id}.json`),
      ]),
    ];
    for (const [id, base] of bases) {
      const { version, ...dossier } = (await v.get(`/societes/${id}/dossier`).expect(200)).body as {
        version: number;
      } & Record<string, unknown>;
      const attendu = dossierAttendu(base);
      if (id === 'main') {
        // la seule différence permise : le caractère que la base ne sait pas garder
        const clients = attendu.clients as ({ id: string } & Record<string, unknown>)[];
        const i = clients.findIndex((c) => c.id === 'bizarre');
        expect(clients[i]).toEqual({ id: 'bizarre', ...CLIENT_BIZARRE });
        clients[i] = { id: 'bizarre', ...CLIENT_BIZARRE_REPRIS };
      }
      expect(dossier).toEqual(attendu);
      // le compteur de modifications est celui de la v1
      expect(version).toBe(base.version);
    }
    // la liste des sociétés est celle de la v1 (noms provisoires compris)
    const parId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : 1);
    const liste = (await v.get('/societes').expect(200)).body as {
      id: string;
      comptable?: string;
    }[];
    expect(liste.map(({ comptable: _, ...s }) => s).sort(parId)).toEqual(
      [...societesV1].sort(parId),
    );
    // seule nouveauté de la v2 : le comptable de chaque société, déduit de ses accès dans la v1
    const suivies = comptesV1.find((c) => c.login === COMPTABLE.login)?.societes ?? [];
    expect(suivies.length).toBeGreaterThan(0);
    expect(
      liste
        .filter((s) => s.comptable)
        .map((s) => [s.id, s.comptable])
        .sort(),
    ).toEqual(suivies.map((id) => [id, 'Camille Comptable']).sort());
    expect(societesV1.map((s) => s.nom).sort()).toEqual(
      ['Boutique Inventée', 'Société Fictive 3', 'Société Fictive 8', 'Société en attente'].sort(),
    );
    // l'état de la synchronisation Qonto de la v1 est repris pour la société principale
    expect((await v.get('/societes/main/qonto').expect(200)).body).toEqual({
      configure: false,
      enCours: false,
      ...QONTO,
    });
  });

  it('les comptes sont ceux de la v1 : rôles, accès, lecture seule, dates', async () => {
    const v = await patron();
    const comptes = (await v.get('/comptes').expect(200)).body as LigneCompte[];
    // (le patron vient de se connecter à la v2 : sa dernière connexion a avancé)
    const range = (liste: LigneCompte[]): LigneCompte[] =>
      liste
        .map((c) => ({
          ...c,
          societes: [...c.societes].sort(),
          derniere: c.login === PATRON.login ? '' : c.derniere,
        }))
        .sort((a, b) => (a.login < b.login ? -1 : 1));
    expect(comptes).toHaveLength(5);
    expect(range(comptes)).toEqual(range(comptesV1));
    expect(range(comptes).map((c) => [c.login, c.role, c.lecture, c.inscrit])).toEqual([
      [ANCIEN.login, 'client', false, false],
      [CLIENT.login, 'client', true, false],
      [COMPTABLE.login, 'comptable', false, false],
      [INSCRITE.login, 'client', false, true],
      [PATRON.login, 'superadmin', false, false],
    ]);
    // la v1 n'a pas de comptable désigné : le seul compte comptable d'une société le devient
    const rattachements = await appli.prisma.rattachement.findMany({
      select: { societeId: true, acces: { select: { utilisateur: true } } },
    });
    expect(rattachements.length).toBeGreaterThan(0);
    expect(rattachements.map((r) => r.societeId).sort()).toEqual(
      comptes.find((c) => c.login === COMPTABLE.login)?.societes,
    );
    expect(new Set(rattachements.map((r) => r.acces.utilisateur.identifiant))).toEqual(
      new Set([COMPTABLE.login]),
    );
  });

  it('chacun garde son mot de passe, haché à nouveau en argon2id à la première connexion', async () => {
    const hachage = async (login: string): Promise<string> =>
      (await appli.prisma.utilisateur.findUniqueOrThrow({ where: { identifiant: login } }))
        .motDePasse;
    expect((await hachage(CLIENT.login)).startsWith(PREFIXE_V1)).toBe(true);
    // un mauvais mot de passe est refusé, et ne change rien
    const refus = await appli
      .visiteur('203.0.113.60')
      .post('/auth/connexion', { identifiant: CLIENT.login, motDePasse: 'pas-le-bon-mot' });
    expect(refus.status).toBe(401);
    expect((await hachage(CLIENT.login)).startsWith(PREFIXE_V1)).toBe(true);

    const client = await appli.visiteur().connecter(CLIENT.login, CLIENT.motDePasse);
    expect(await hachage(CLIENT.login)).toMatch(/^\$argon2id\$/);
    // et le même mot de passe marche toujours
    await appli.visiteur().connecter(CLIENT.login, CLIENT.motDePasse);

    // les droits de la v1 : lecture seule, et seulement sa société
    const moi = (await client.get('/moi').expect(200)).body;
    expect(moi).toMatchObject({ login: CLIENT.login, role: 'client', lecture: true });
    expect(ids(moi.societes as { id: string }[])).toEqual([atelier]);
    await client.get(`/societes/${atelier}/dossier`).expect(200);
    await client.get('/societes/main/dossier').expect(403);
    await client.get(`/societes/${inscrite}/dossier`).expect(403);
    const ecriture = await client.put(`/societes/${atelier}/donnees/clients/x1`, { nom: 'X' });
    expect(ecriture.status).toBe(403);
    expect(ecriture.body.error).toBe('read_only');

    // la personne inscrite retrouve sa société, et rien d'autre
    const nouvelle = await appli.visiteur().connecter(INSCRITE.login, INSCRITE.motDePasse);
    const sienne = (await nouvelle.get('/moi').expect(200)).body;
    expect(ids(sienne.societes as { id: string }[])).toEqual([inscrite]);
    await nouvelle.get('/societes/main/dossier').expect(403);
  });

  it('l’administrateur principal garde le mot de passe de la v2 et la double authentification de la v1', async () => {
    // le mot de passe d'administrateur de la v1 n'ouvre rien dans la v2
    const refus = await appli
      .visiteur('203.0.113.61')
      .post('/auth/connexion', { motDePasse: MOT_DE_PASSE_ADMIN_V1 });
    expect(refus.status).toBe(401);
    // celui de la v2 ne suffit pas : il faut le code du téléphone réglé dans la v1
    const faux = await connecterAvecCode(
      '',
      MOT_DE_PASSE_ADMIN,
      codeFaux(telAdmin.secret),
      '203.0.113.62',
    );
    expect(faux.status).toBe(401);
    const bon = await connecterAvecCode(
      '',
      MOT_DE_PASSE_ADMIN,
      await telAdmin.code('v2'),
      '203.0.113.63',
    );
    expect(bon.status).toBe(200);
    expect((await bon.visiteur.get('/securite').expect(200)).body).toMatchObject({
      login: 'admin',
      totp: true,
      secours: 10,
    });
    // en base, le secret est chiffré
    const enBase = await appli.prisma.utilisateur.findUniqueOrThrow({
      where: { identifiant: 'admin' },
    });
    expect(enBase.totpSecret).toMatch(/^v1\./);
    expect(enBase.totpSecret).not.toContain(telAdmin.secret);
  });

  it('les codes de la double authentification suivent : code du téléphone, codes de secours restants', async () => {
    const entrer = (code: string, ip: string): Promise<{ visiteur: Visiteur; status: number }> =>
      connecterAvecCode(COMPTABLE.login, COMPTABLE.motDePasse, code, ip);
    // un code déjà accepté par la v1 ne ressert pas dans la v2
    expect((await entrer(telComptable.dejaServi('v2'), '203.0.113.64')).status).toBe(401);
    const bon = await entrer(await telComptable.code('v2'), '203.0.113.65');
    expect(bon.status).toBe(200);
    expect((await bon.visiteur.get('/securite').expect(200)).body).toMatchObject({
      totp: true,
      secours: 9,
    });
    // le code de secours utilisé dans la v1 est refusé ; un autre marche, une seule fois
    expect((await entrer(secoursComptable[0] as string, '203.0.113.66')).status).toBe(401);
    const secours = await entrer(secoursComptable[1] as string, '203.0.113.67');
    expect(secours.status).toBe(200);
    expect((await entrer(secoursComptable[1] as string, '203.0.113.68')).status).toBe(401);
    // la comptable voit ses deux sociétés, pas les autres
    const moi = (await secours.visiteur.get('/moi').expect(200)).body;
    expect(ids(moi.societes as { id: string }[])).toEqual(['main', atelier].sort());
    await secours.visiteur.get(`/societes/${inscrite}/dossier`).expect(403);
  });

  it('un super administrateur repris sans code l’installe avant d’ouvrir un dossier', async () => {
    const v = await appli.visiteur().connecter(PATRON.login, PATRON.motDePasse);
    expect((await v.get('/moi').expect(200)).body).toMatchObject({ codeAFaire: true });
    expect((await v.get('/societes/main/dossier').expect(403)).body.error).toBe('code_a_faire');
    // un client, lui, choisit
    const client = await appli.visiteur().connecter(CLIENT.login, CLIENT.motDePasse);
    await client.get(`/societes/${atelier}/dossier`).expect(200);
  });

  it('les fichiers déposés sont là, à l’octet près, et chacun reste dans sa société', async () => {
    const v = await patron();
    const nouvelle = await appli.visiteur().connecter(INSCRITE.login, INSCRITE.motDePasse);
    const client = await appli.visiteur().connecter(CLIENT.login, CLIENT.motDePasse);
    expect(fichiers).toHaveLength(4);
    for (const f of fichiers) {
      const r = await v.telecharger(f.id).expect(200);
      expect(sha256(r.body as Buffer)).toBe(sha256(f.contenu));
      const enBase = await appli.prisma.fichier.findUniqueOrThrow({ where: { id: f.id } });
      expect(enBase).toMatchObject({
        societeId: f.societe,
        taille: f.contenu.length,
        empreinte: sha256(f.contenu),
      });
      // une personne d'une autre société ne peut pas l'ouvrir
      await nouvelle.telecharger(f.id).expect(f.societe === inscrite ? 200 : 404);
      await client.telecharger(f.id).expect(f.societe === atelier ? 200 : 404);
    }
    expect(
      (await appli.prisma.fichier.findUniqueOrThrow({ where: { id: ID_ANCIEN_FICHIER } })).mime,
    ).toBe('application/pdf');
    // les fichiers de la v1 n'ont pas bougé
    expect(readdirSync(join(source, 'justificatifs')).sort()).toEqual(
      fichiers.map((f) => f.id).sort(),
    );
  });

  it('le journal des connexions de la v1 se lit dans la v2', async () => {
    const v = await patron();
    const journal = (await v.get('/securite/journal').expect(200)).body as LigneJournal[];
    const cle = (l: LigneJournal): string =>
      JSON.stringify([l.t, l.ip, l.login, l.ok, l.motif ?? null, l.ua]);
    const dansV2 = new Set(journal.map(cle));
    for (const ligne of journalV1) expect(dansV2.has(cle(ligne))).toBe(true);
    const motifs = new Set(journalV1.map((l) => l.motif));
    for (const motif of [
      'mot de passe',
      'compte créé (Boutique Inventée)',
      'double authentification activée',
      'tous les appareils déconnectés',
    ]) {
      expect(motifs.has(motif)).toBe(true);
    }
    // chaque famille d'événements est reconnue
    const type = (motif: string): unknown => journal.find((l) => l.motif === motif)?.type;
    expect(type('compte créé (Boutique Inventée)')).toBe('inscription');
    expect(type('double authentification activée')).toBe('double_auth');
    expect(type('tous les appareils déconnectés')).toBe('sessions');
    expect(type('mot de passe')).toBe('connexion');
    // la reprise elle-même est notée
    expect(journal.some((l) => l.type === 'reprise' && l.ua === 'import-v1')).toBe(true);
  });

  it('un compte modifié dans la v2 n’est jamais écrasé sans accord', async () => {
    // (les tests précédents ont ouvert des sessions, passé des mots de passe en argon2id,
    // et la comptable a utilisé un code de secours dans la v2 : son compte y a changé)
    const lireComptes = (): Promise<
      { identifiant: string; motDePasse: string; generation: number }[]
    > =>
      appli.prisma.utilisateur.findMany({
        select: { identifiant: true, motDePasse: true, generation: true },
        orderBy: { identifiant: 'asc' },
      });
    const sessionsDe = (login: string): Promise<number> =>
      appli.prisma.session.count({ where: { utilisateur: { identifiant: login } } });
    const avant = await compterTout();
    const comptesAvant = await lireComptes();
    expect(await sessionsDe(COMPTABLE.login)).toBeGreaterThan(0);
    const sessionsDesAutres = (avant.sessions ?? 0) - (await sessionsDe(COMPTABLE.login));

    const refuse = await lancer();
    expect(refuse.etat).toBe('refusee');
    expect(refuse.blocages).toEqual([
      expect.stringMatching(
        new RegExp(
          `^Compte « ${COMPTABLE.login} » : il a été modifié dans la v2 depuis la reprise du `,
        ),
      ),
    ]);
    expect(codeDeSortie(refuse)).toBe(2);
    const texte = texteRapport(refuse);
    expect(texte).toContain("REPRISE REFUSÉE — rien n'a été écrit dans la v2.");
    expect(texte).toContain('--remplacer');
    // refusée avant d'avoir regardé les fichiers : le rapport ne promet aucune copie
    expect(texte).toContain("Aucun n'a été copié.");
    expect(texte).not.toMatch(/à copier|déjà en place/);
    expect(await compterTout()).toEqual(avant);
    expect(await lireComptes()).toEqual(comptesAvant);

    // avec accord, son compte est remis comme dans la v1 ; les autres ne bougent pas
    const rapport = await lancer({ remplacer: true });
    expect(rapport.etat).toBe('reussie');
    expect(rapport.societes.map((s) => s.action)).toEqual(Array(4).fill('inchangee'));
    expect(rapport.comptes).toMatchObject({
      crees: [],
      misAJour: [COMPTABLE.login],
      inchanges: 4,
      retires: [],
      admin: 'inchange',
      ecarts: [],
    });
    // ses sessions sont fermées, pas celles des autres ; rien d'autre ne change de taille
    expect(await sessionsDe(COMPTABLE.login)).toBe(0);
    expect(await compterTout()).toEqual({
      ...avant,
      journal_securite: (avant.journal_securite ?? 0) + 1,
      sessions: sessionsDesAutres,
    });
    // les mots de passe déjà passés en argon2id le restent
    const comptesApres = await lireComptes();
    for (const [i, u] of comptesApres.entries()) {
      if (u.identifiant === COMPTABLE.login) {
        expect(u.motDePasse.startsWith(PREFIXE_V1)).toBe(true);
        expect(u.generation).toBeGreaterThan(comptesAvant[i]?.generation ?? 0);
      } else {
        expect(u).toEqual(comptesAvant[i]);
      }
    }
    expect(comptesApres.find((u) => u.identifiant === CLIENT.login)?.motDePasse).toMatch(
      /^\$argon2id\$/,
    );
    // le code de secours utilisé dans la v2 est revenu, puisque la v1 l'a toujours
    const secours = await connecterAvecCode(
      COMPTABLE.login,
      COMPTABLE.motDePasse,
      secoursComptable[1] as string,
      '203.0.113.69',
    );
    expect(secours.status).toBe(200);
    // (ce qui modifie de nouveau son compte dans la v2 : on le remet une dernière fois)
    expect((await lancer({ remplacer: true })).comptes.misAJour).toEqual([COMPTABLE.login]);
    expect((await lancer()).comptes).toMatchObject({ misAJour: [], inchanges: 5 });
  });

  it('une société modifiée dans la v2 n’est jamais écrasée sans accord', async () => {
    const v = await patron();
    await v
      .put(`/societes/${atelier}/donnees/clients/saisi-dans-la-v2`, { nom: 'Saisi dans la v2' })
      .expect(200);
    // un renseignement que la v1 n'a pas (page « Bilan et liasse »)
    const associes = [{ genre: 'personne', nom: 'ESSAI', parts: 100 }];
    await v
      .put(`/societes/${atelier}/reglages/fiscal`, {
        associes,
        sources: { associes: 'saisie', ouverture: 'fec' },
      })
      .expect(200);
    const avant = await compterTout();
    const compteurs = await versions();

    const refuse = await lancer();
    expect(refuse.etat).toBe('refusee');
    expect(refuse.blocages).toEqual([
      expect.stringMatching(
        new RegExp(
          `^Société « Société Fictive 8 » \\(${atelier}\\) : elle a été modifiée dans la v2 depuis la reprise du `,
        ),
      ),
    ]);
    expect(action(refuse, atelier)).toBe('bloquee');
    expect(await compterTout()).toEqual(avant);
    expect(await versions()).toEqual(compteurs);
    await v.get(`/societes/${atelier}/donnees/clients/saisi-dans-la-v2`).expect(200);
    // un essai à blanc le dit aussi, sans rien écrire
    expect((await lancer({ essai: true })).etat).toBe('refusee');
    expect((await lancer({ essai: true, remplacer: true })).etat).toBe('essai');
    expect(await compterTout()).toEqual(avant);

    const force = await lancer({ remplacer: true });
    expect(force.etat).toBe('reussie');
    expect(action(force, atelier)).toBe('remplacee');
    for (const id of ['main', enAttente, inscrite]) expect(action(force, id)).toBe('inchangee');
    expect(texteRapport(force)).toContain('remplacée par les données de la v1');
    // la fiche saisie dans la v2 n'y est plus : la v1 fait foi
    await v.get(`/societes/${atelier}/donnees/clients/saisi-dans-la-v2`).expect(404);
    const { version, ...dossier } = (await v.get(`/societes/${atelier}/dossier`).expect(200))
      .body as { version: number } & Record<string, unknown>;
    const base = lire<BaseV1>(source, 'societes', `${atelier}.json`);
    // les associés, que la v1 ne connaît pas, restent ; le bilan d'ouverture, lui, vient de la v1
    expect(dossier).toEqual({
      ...dossierAttendu(base),
      fiscal: { associes, sources: { associes: 'saisie' } },
    });
    // le compteur avance encore : jamais un numéro déjà servi (v1, puis les saisies, puis la reprise)
    expect(version).toBe(base.version + 3);
    expect(await versions()).toEqual({ ...compteurs, [atelier]: base.version + 3 });
  });

  it('ce qui n’existe que dans la v2 n’est jamais touché', async () => {
    const v = await patron();
    const { id } = (await v.post('/societes', { nom: 'Née dans la v2' }).expect(200)).body as {
      id: string;
    };
    await v.put(`/societes/${id}/donnees/clients/c1`, { nom: 'Client de la v2' }).expect(200);
    await v
      .post('/comptes', {
        login: SEULEMENT_V2.login,
        nom: 'Seulement V2',
        role: 'client',
        societes: [id],
        password: SEULEMENT_V2.motDePasse,
      })
      .expect(200);
    const rapport = await lancer({ remplacer: true });
    expect(rapport.etat).toBe('reussie');
    expect(rapport.seulementV2).toEqual({
      societes: [`Née dans la v2 (${id})`],
      comptes: [SEULEMENT_V2.login],
    });
    expect(texteRapport(rapport)).toContain("Ce qui n'existe que dans la v2 (laissé tel quel)");
    expect((await v.get(`/societes/${id}/donnees/clients/c1`).expect(200)).body).toEqual({
      id: 'c1',
      nom: 'Client de la v2',
    });
    const seul = await appli.visiteur().connecter(SEULEMENT_V2.login, SEULEMENT_V2.motDePasse);
    expect(ids((await seul.get('/moi').expect(200)).body.societes as { id: string }[])).toEqual([
      id,
    ]);
  });

  it('le super administrateur séparé et l’administrateur test de la v2 restent en place', async () => {
    const { utilisateur } = appli.prisma;
    const admin = await utilisateur.update({
      where: { identifiant: 'admin' },
      data: { role: 'ADMIN_TEST', acces: { create: [{ societeId: 'main' }] } },
    });
    const chef = await utilisateur.create({
      data: { identifiant: 'chef@exemple.test', role: 'SUPERADMIN', motDePasse: 'x' },
    });
    expect((await lancer({ remplacer: true })).etat).toBe('reussie');
    const lire = (id: string): Promise<unknown> =>
      utilisateur.findUnique({
        where: { id },
        select: { role: true, generation: true, acces: { select: { societeId: true } } },
      });
    expect(await lire(admin.id)).toEqual({
      role: 'ADMIN_TEST',
      generation: admin.generation,
      acces: [{ societeId: 'main' }],
    });
    expect(await lire(chef.id)).toEqual({ role: 'SUPERADMIN', generation: 1, acces: [] });
    // on remet la base comme avant pour la suite
    await utilisateur.delete({ where: { id: chef.id } });
    await utilisateur.update({
      where: { id: admin.id },
      data: { role: 'SUPERADMIN', acces: { deleteMany: {} } },
    });
  });

  it('une base retouchée à la main, sans passer par l’API, est remise d’aplomb', async () => {
    // (la société n'a pas été « modifiée dans la v2 » : son compteur n'a pas bougé)
    await table(appli.prisma, LISTES.clients.modele).deleteMany({
      where: { societeId: inscrite },
    });
    const v = await patron();
    await appli.redis.client.flushdb();
    await v.get(`/societes/${inscrite}/donnees/clients/c1`).expect(404);
    const rapport = await lancer();
    expect(rapport.etat).toBe('reussie');
    expect(action(rapport, inscrite)).toBe('mise-a-jour');
    for (const id of ['main', atelier, enAttente]) expect(action(rapport, id)).toBe('inchangee');
    expect((await v.get(`/societes/${inscrite}/donnees/clients/c1`).expect(200)).body).toEqual({
      id: 'c1',
      nom: 'Premier client inventé',
      ville: '00000 Villefictive',
    });
  });

  it('si le contrôle trouve une différence, rien n’est gardé', async () => {
    // une v2 qui relirait mal ce qu'elle vient d'écrire : une fiche manque à la relecture
    const vrais = services.dossiers;
    const menteuse = new Reprise({
      ...services,
      dossiers: {
        lireDans: async (...args: Parameters<DossierService['lireDans']>) => {
          const lu = await vrais.lireDans(...args);
          if (args[1] === 'main') lu.dossier.clients = lu.dossier.clients.slice(1);
          return lu;
        },
      } as DossierService,
    });
    const avant = await compterTout();
    const compteurs = await versions();
    const rapport = await menteuse.lancer({ source });
    expect(rapport.etat).toBe('ecarts');
    expect(codeDeSortie(rapport)).toBe(3);
    expect(rapport.societes[0]?.apres?.ecarts).toEqual([
      expect.stringMatching(/^clients : 1 fiche absente de la v2 \(/),
    ]);
    for (const s of rapport.societes.slice(1)) expect(s.apres?.ecarts).toEqual([]);
    const texte = texteRapport(rapport);
    expect(texte).toContain(
      "REPRISE ANNULÉE — le contrôle a trouvé des différences : rien n'a été gardé dans la v2.",
    );
    expect(texte).toContain('DIFFÉRENCES TROUVÉES');
    // les fichiers, eux, ont bien été copiés avant le contrôle : le rapport le dit
    expect(texte).toContain('copiés (ils resserviront à la prochaine reprise)');
    // la base est restée exactement comme elle était
    expect(await compterTout()).toEqual(avant);
    expect(await versions()).toEqual(compteurs);
    expect((await lancer()).etat).toBe('reussie');
  });

  describe('quand la v1 continue de vivre entre deux reprises', () => {
    let nouveauFichier = '';
    const NOUVEAU_MOT_DE_PASSE = 'client-change-dans-la-v1';
    let clientV2: Visiteur;
    let ancienV2: Visiteur;
    let patronV2: Visiteur;

    beforeAll(async () => {
      // des sessions ouvertes dans la v2 avant le changement
      clientV2 = await appli.visiteur().connecter(CLIENT.login, CLIENT.motDePasse);
      ancienV2 = await appli.visiteur().connecter(ANCIEN.login, ANCIEN.motDePasse);
      patronV2 = await patron();

      const v1 = await ServeurV1.demarrer(source);
      try {
        const admin = await v1.admin(await telAdmin.code('v1'));
        // des fiches ajoutées, modifiées, supprimées
        await admin.ecrire('clients', 'ajoute-apres', { nom: 'Client arrivé après' });
        await admin.api('PATCH', '/api/doc/clients/bizarre', { nom: 'Cliente renommée' });
        await admin.api('DELETE', '/api/doc/clients/c1', undefined, inscrite);
        nouveauFichier = await admin.deposer('nouveau.pdf', PDF_NOUVEAU, atelier);
        // un compte retiré, un mot de passe changé, un accès élargi
        await admin.api('DELETE', `/api/utilisateurs/${encodeURIComponent(ANCIEN.login)}`);
        await admin.api('POST', '/api/utilisateurs', {
          login: CLIENT.login,
          nom: 'Claude Client',
          role: 'client',
          societes: [atelier, inscrite],
          lecture: false,
          password: NOUVEAU_MOT_DE_PASSE,
        });
        // l'administrateur coupe sa double authentification
        await admin.api('POST', '/api/securite/totp/disable', { code: secoursAdmin[0] });
      } finally {
        await v1.arreter();
      }
    }, 60_000);

    it('la reprise suivante remet la v2 comme la v1', async () => {
      const suivis = await appli.prisma.repriseV1.count();
      const compteurs = await versions();
      const rapport = await lancer();
      expect(rapport.etat).toBe('reussie');
      expect(rapport.blocages).toEqual([]);
      // seules les sociétés dont le fichier a changé dans la v1 sont récrites
      expect(action(rapport, 'main')).toBe('mise-a-jour');
      expect(action(rapport, inscrite)).toBe('mise-a-jour');
      expect(action(rapport, atelier)).toBe('inchangee');
      expect(action(rapport, enAttente)).toBe('inchangee');
      expect(rapport.comptes).toMatchObject({
        crees: [],
        misAJour: [CLIENT.login],
        inchanges: 3,
        retires: [ANCIEN.login],
        admin: 'repris',
        ecarts: [],
      });
      expect(rapport.fichiers).toMatchObject({ v1: 5, copies: 1, dejaEnPlace: 4 });
      for (const s of rapport.societes) expect(s.apres?.ecarts).toEqual([]);
      expect(await appli.prisma.repriseV1.count()).toBe(suivis - 1);
      const apres = await versions();
      expect(apres[atelier]).toBe(compteurs[atelier]);
      // les autres reprennent le compteur de la v1, qui a avancé
      expect(apres.main).toBe(lire<BaseV1>(source, 'db.json').version);
      expect(apres.main).toBeGreaterThan(compteurs.main ?? 0);

      // fiches ajoutée, modifiée, supprimée
      const v = patronV2;
      expect((await v.get('/societes/main/donnees/clients/ajoute-apres').expect(200)).body).toEqual(
        { id: 'ajoute-apres', nom: 'Client arrivé après' },
      );
      expect((await v.get('/societes/main/donnees/clients/bizarre').expect(200)).body).toEqual({
        id: 'bizarre',
        ...CLIENT_BIZARRE_REPRIS,
        nom: 'Cliente renommée',
      });
      await v.get(`/societes/${inscrite}/donnees/clients/c1`).expect(404);
      const r = await v.telecharger(nouveauFichier).expect(200);
      expect(sha256(r.body as Buffer)).toBe(sha256(PDF_NOUVEAU));
      // le dossier entier est toujours celui de la v1
      const base = lire<BaseV1>(source, 'db.json');
      const { version, ...dossier } = (await v.get('/societes/main/dossier').expect(200)).body as {
        version: number;
      } & Record<string, unknown>;
      const attendu = dossierAttendu(base);
      const clients = attendu.clients as ({ id: string } & Record<string, unknown>)[];
      const i = clients.findIndex((c) => c.id === 'bizarre');
      clients[i] = { id: 'bizarre', ...CLIENT_BIZARRE_REPRIS, nom: 'Cliente renommée' };
      expect(dossier).toEqual(attendu);
      expect(version).toBe(apres.main);
    });

    it('ce qui n’a pas changé dans la v1 n’est pas dérangé dans la v2', async () => {
      // la session du patron, ouverte avant la reprise, marche toujours
      await patronV2.get('/moi').expect(200);
      // la société et le compte nés dans la v2 sont toujours là
      await appli.visiteur().connecter(SEULEMENT_V2.login, SEULEMENT_V2.motDePasse);
    });

    it('le compte retiré de la v1 n’entre plus dans la v2, et sa session est fermée', async () => {
      await ancienV2.get('/moi').expect(401);
      const r = await appli
        .visiteur('203.0.113.70')
        .post('/auth/connexion', { identifiant: ANCIEN.login, motDePasse: ANCIEN.motDePasse });
      expect(r.status).toBe(401);
      expect(
        await appli.prisma.utilisateur.findUnique({ where: { identifiant: ANCIEN.login } }),
      ).toBeNull();
    });

    it('le mot de passe changé dans la v1 est le seul qui marche, et l’ancienne session est fermée', async () => {
      await clientV2.get('/moi').expect(401);
      const ancien = await appli
        .visiteur('203.0.113.71')
        .post('/auth/connexion', { identifiant: CLIENT.login, motDePasse: CLIENT.motDePasse });
      expect(ancien.status).toBe(401);
      const client = await appli.visiteur().connecter(CLIENT.login, NOUVEAU_MOT_DE_PASSE);
      const moi = (await client.get('/moi').expect(200)).body;
      expect(moi.lecture).toBe(false);
      expect(ids(moi.societes as { id: string }[])).toEqual([atelier, inscrite].sort());
    });

    it('la double authentification coupée dans la v1 l’est aussi dans la v2', async () => {
      const admin = await appli.admin('203.0.113.72');
      expect((await admin.get('/securite').expect(200)).body).toMatchObject({
        totp: false,
        secours: 0,
      });
    });
  });

  describe('un dossier de la v1 incomplet ou abîmé arrête tout, sans rien écrire', () => {
    let copie = '';
    let avant: Record<string, number>;

    const refaire = (): void => {
      if (copie) rmSync(copie, { recursive: true, force: true });
      copie = mkdtempSync(join(tmpdir(), 'compta-v1-copie-'));
      cpSync(source, copie, { recursive: true });
    };
    const refus = async (): Promise<string> => {
      const erreur = await reprise
        .lancer({ source: copie, remplacer: true })
        .catch((e: unknown) => e);
      expect(erreur).toBeInstanceOf(ErreurReprise);
      expect(await compterTout()).toEqual(avant);
      return (erreur as Error).message;
    };

    beforeAll(async () => {
      avant = await compterTout();
    });
    afterAll(() => {
      if (copie) rmSync(copie, { recursive: true, force: true });
    });

    it('une société déjà reprise a disparu de la copie', async () => {
      refaire();
      unlinkSync(join(copie, 'societes', `${atelier}.json`));
      expect(await refus()).toMatch(
        new RegExp(
          `^La société « ${atelier} », reprise le .* n'est plus dans le dossier : la copie`,
        ),
      );
    });

    it('les comptes ont disparu de la copie', async () => {
      refaire();
      unlinkSync(join(copie, 'utilisateurs.json'));
      expect(await refus()).toContain("utilisateurs.json n'est plus dans le dossier");
    });

    it('la société principale a disparu de la copie', async () => {
      refaire();
      unlinkSync(join(copie, 'db.json'));
      expect(await refus()).toContain("n'est plus dans le dossier");
    });

    it('un fichier est coupé en deux', async () => {
      refaire();
      const texte = readFileSync(join(copie, 'db.json'), 'utf8');
      writeFileSync(join(copie, 'db.json'), texte.slice(0, texte.length / 2));
      expect(await refus()).toContain("db.json n'est pas lisible");
    });

    it('ce n’est pas un dossier de la v1', async () => {
      refaire();
      for (const nom of readdirSync(copie)) rmSync(join(copie, nom), { recursive: true });
      expect(await refus()).toContain('ne ressemble pas aux données de la v1');
      rmSync(copie, { recursive: true, force: true });
      expect(await refus()).toContain("n'existe pas");
    });

    it('un justificatif manque à la copie : la reprise se fait, et le dit', async () => {
      refaire();
      const [premierFichier] = fichiers;
      unlinkSync(join(copie, 'justificatifs', premierFichier?.id as string));
      const rapport = await reprise.lancer({ source: copie });
      expect(rapport.etat).toBe('reussie');
      expect(rapport.fichiers.manquants).toEqual([premierFichier?.id]);
      expect(codeDeSortie(rapport)).toBe(3);
      const texte = texteRapport(rapport);
      expect(texte).toContain('REPRISE FAITE, AVEC DES POINTS À REGARDER');
      expect(texte).toContain('À regarder : fichiers manquants dans le dossier de la v1');
      // rien n'est retiré de la v2 pour autant : le fichier repris auparavant y est toujours
      const v = await patron();
      await v.telecharger(premierFichier?.id as string).expect(200);
    });
  });

  describe('la commande', () => {
    const lancerCommande = async (
      args: string[],
    ): Promise<{ code: number; sortie: string; erreurs: string }> => {
      let sortie = '';
      let erreurs = '';
      // la commande lit sa configuration dans l'environnement, comme l'API
      const avant = process.env.COMPTA_DATA;
      process.env.COMPTA_DATA = appli.dossier;
      try {
        const code = await executer(args, {
          ecrire: (t) => (sortie += t),
          erreur: (t) => (erreurs += t),
        });
        return { code, sortie, erreurs };
      } finally {
        if (avant === undefined) delete process.env.COMPTA_DATA;
        else process.env.COMPTA_DATA = avant;
      }
    };

    it('explique ses options', async () => {
      const aide = await lancerCommande(['--aide']);
      expect(aide.code).toBe(0);
      for (const option of ['--source', '--essai', '--remplacer', '--rapport']) {
        expect(aide.sortie).toContain(option);
      }
      const sans = await lancerCommande([]);
      expect(sans.code).toBe(1);
      expect(sans.erreurs).toContain('--source <dossier>');
      const inconnue = await lancerCommande(['--source', source, '--tout-casser']);
      expect(inconnue.code).toBe(1);
      expect(inconnue.erreurs).toContain('Option inconnue : --tout-casser');
    });

    it('fait la reprise, affiche le rapport et le garde dans un fichier', async () => {
      const fichier = join(appli.dossier, 'rapport.txt');
      const r = await lancerCommande(['--source', source, '--rapport', fichier]);
      expect(r.erreurs).toBe('');
      expect(r.code).toBe(0);
      expect(r.sortie).toContain('REPRISE RÉUSSIE');
      expect(r.sortie).toContain('Contrôle des totaux');
      expect(readFileSync(fichier, 'utf8')).toContain('REPRISE RÉUSSIE');
      const essai = await lancerCommande([`--source=${source}`, '--essai']);
      expect(essai.code).toBe(0);
      expect(essai.sortie).toContain('ESSAI À BLANC');
    });

    it('dit clairement ce qui ne va pas', async () => {
      const absent = await lancerCommande(['--source', join(source, 'nulle-part')]);
      expect(absent.code).toBe(1);
      expect(absent.erreurs).toMatch(/^Reprise impossible : Le dossier « .* » n'existe pas\.\n$/);
      // une société modifiée dans la v2 : la commande refuse, et le dit par son code de sortie
      const v = await patron();
      await v.put('/societes/main/donnees/clients/apres-coup', { nom: 'Après coup' }).expect(200);
      const refusee = await lancerCommande(['--source', source]);
      expect(refusee.code).toBe(2);
      expect(refusee.sortie).toContain('REPRISE REFUSÉE');
      await v.get('/societes/main/donnees/clients/apres-coup').expect(200);
    });
  });
});
