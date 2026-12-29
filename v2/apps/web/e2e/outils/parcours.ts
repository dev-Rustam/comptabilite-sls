import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
  test as base,
  expect,
} from '@playwright/test';
import { ADRESSE_SITE, ENVIRONNEMENT_API, MOT_DE_PASSE_ADMIN } from './environnement';

/**
 * Une adresse réservée à la documentation (RFC 3849), différente à chaque fois :
 * les limites par adresse (connexions, inscriptions) d'un test ne gênent pas les autres.
 * Sans proxy devant lui, le site prend l'adresse annoncée par le navigateur.
 */
export const adresseAuHasard = (): string => {
  const h = randomBytes(8).toString('hex');
  return `2001:db8:${h.slice(0, 4)}:${h.slice(4, 8)}:${h.slice(8, 12)}:${h.slice(12, 16)}::1`;
};

/** Un petit texte au hasard, pour des noms et des e-mails qui ne servent qu'une fois. */
export const hasard = (): string => randomBytes(5).toString('hex');

/** Relève les erreurs de script et les violations de la politique de sécurité d'une page. */
function surveiller(page: Page, erreurs: string[]): void {
  page.on('pageerror', (e) => erreurs.push('erreur de script : ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) erreurs.push(m.text());
  });
}

/** Les sociétés ajoutées par `nouvelleSociete` et pas encore supprimées. */
const ajoutees: string[] = [];
const ASSEZ = 15;

/**
 * Un administrateur ne peut pas ajouter plus de 50 sociétés, et les parcours en ajoutent
 * davantage : entre deux tests, celles des tests finis sont supprimées, par lots.
 */
async function oublierSocietes(): Promise<void> {
  if (ajoutees.length < ASSEZ) return;
  await promisify(execFile)(
    process.execPath,
    ['scripts/oublier-societes-parcours.mjs', ...ajoutees.splice(0)],
    {
      cwd: path.join(__dirname, '..', '..', '..', 'api'),
      env: { ...process.env, ...ENVIRONNEMENT_API },
    },
  );
}

interface Outils {
  /** Erreurs de script et violations de la politique de sécurité relevées pendant le test. */
  erreursPage: string[];
}

export const test = base.extend<Outils>({
  // eslint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, fournir) => {
    await fournir({ 'X-Forwarded-For': adresseAuHasard() });
  },
  erreursPage: [
    async ({ page }, fournir) => {
      const erreurs: string[] = [];
      surveiller(page, erreurs);
      await fournir(erreurs);
      expect(
        erreurs,
        'la page ne doit produire ni erreur de script ni violation de sa politique de sécurité',
      ).toEqual([]);
      await oublierSocietes();
    },
    { auto: true },
  ],
});

export { expect };

/** Garde l'écran entier sous ce nom quand `CAPTURES=dossier` est réglé, pour le regarder. */
export async function capturer(page: Page, nom: string): Promise<void> {
  const dossier = process.env.CAPTURES;
  if (dossier) await page.screenshot({ path: path.join(dossier, `${nom}.png`), fullPage: true });
}

/** La date du jour en France (AAAA-MM-JJ), comme la calculent le site et l'API. */
export const aujourdhui = (): string =>
  new Intl.DateTimeFormat('fr-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** La même date, écrite comme sur un relevé de banque (JJ/MM/AAAA). */
export const aujourdhuiFr = (): string => aujourdhui().split('-').reverse().join('/');

/** Attend que les données de la société soient affichées. */
export async function pret(page: Page): Promise<void> {
  await expect(page.getByTestId('chargement')).toHaveCount(0);
}

/** Remplit la page de connexion affichée. */
export async function identifier(
  page: Page,
  identifiant: string,
  motDePasse: string,
): Promise<void> {
  if (identifiant) await page.getByLabel(/E-mail ou identifiant/).fill(identifiant);
  await page.getByLabel('Mot de passe').fill(motDePasse);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

/** Se connecte par la page de connexion. Sans identifiant : l'administrateur principal. */
export async function connecter(
  page: Page,
  identifiant = '',
  motDePasse = MOT_DE_PASSE_ADMIN,
): Promise<void> {
  await page.goto('/connexion');
  await identifier(page, identifiant, motDePasse);
  await page.waitForURL(/\/s\/[a-z0-9]+$/);
  await pret(page);
}

/** Connecte un comptable : il arrive sur la liste de ses clients. */
export async function connecterComptable(
  page: Page,
  identifiant: string,
  motDePasse: string,
): Promise<void> {
  await page.goto('/connexion');
  await identifier(page, identifiant, motDePasse);
  await page.waitForURL(/\/cabinet$/);
}

export interface NouveauCompte {
  nom: string;
  mail: string;
  motDePasse: string;
  societe: string;
}

/** Un compte inventé, avec un e-mail qui ne sert qu'une fois. */
export const compteInvente = (societe: string): NouveauCompte => ({
  nom: 'Sacha Parcours',
  mail: `sacha-${hasard()}@essai.example`,
  motDePasse: 'Parapluie-Orange-3391',
  societe,
});

/** Remplit la page « Créer un compte » et l'envoie. */
export async function remplirInscription(
  page: Page,
  compte: NouveauCompte,
  confirmation = compte.motDePasse,
): Promise<void> {
  await page.getByLabel('Ton nom').fill(compte.nom);
  await page.getByLabel('E-mail (ce sera ton identifiant)').fill(compte.mail);
  await page.getByLabel(/^Mot de passe/).fill(compte.motDePasse);
  await page.getByLabel('Confirme le mot de passe').fill(confirmation);
  await page.getByLabel('Nom de ta société').fill(compte.societe);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
}

/** Crée un compte par la page publique : le compte et sa société sont créés ensemble. */
export async function inscrire(page: Page, compte: NouveauCompte): Promise<string> {
  await page.goto('/inscription');
  await remplirInscription(page, compte);
  await page.waitForURL(/\/s\/[a-z0-9]+$/);
  await pret(page);
  return societeOuverte(page);
}

/** Dépose un fichier pour une société, comme le font les écrans, et rend son identifiant. */
export async function deposerFichier(
  page: Page,
  societe: string,
  nom: string,
  type: string,
  octets: Buffer,
): Promise<string> {
  const r = await page.evaluate(
    async ({ societe, nom, type, base64 }) => {
      const binaire = atob(base64);
      const contenu = Uint8Array.from(binaire, (c) => c.charCodeAt(0));
      const reponse = await fetch(`/api/compta/societes/${societe}/fichiers`, {
        method: 'POST',
        headers: {
          'X-Compta': '1',
          'X-Filename': encodeURIComponent(nom),
          'Content-Type': type,
        },
        body: contenu,
      });
      return { statut: reponse.status, corps: (await reponse.json()) as { id?: string } };
    },
    { societe, nom, type, base64: octets.toString('base64') },
  );
  expect(r.statut, JSON.stringify(r.corps)).toBe(200);
  return r.corps.id ?? '';
}

/**
 * Un autre navigateur (une autre personne, ou un autre appareil), avec sa
 * propre adresse. `reglages` précise par exemple la taille de son écran.
 */
export async function autreNavigateur(
  browser: Browser,
  reglages: BrowserContextOptions = {},
): Promise<{ contexte: BrowserContext; page: Page; erreurs: string[] }> {
  const contexte = await browser.newContext({
    baseURL: ADRESSE_SITE,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    extraHTTPHeaders: { 'X-Forwarded-For': adresseAuHasard() },
    ...reglages,
  });
  const page = await contexte.newPage();
  const erreurs: string[] = [];
  surveiller(page, erreurs);
  return { contexte, page, erreurs };
}

export interface Reponse {
  statut: number;
  /** Le corps lu comme du JSON quand c'en est, sinon le texte. */
  corps: unknown;
  entetes: Record<string, string>;
}

/**
 * Appelle le site depuis la page, comme le feraient ses propres scripts
 * (même session, mêmes en-têtes du navigateur).
 */
export async function appeler(
  page: Page,
  chemin: string,
  options: { methode?: string; corps?: unknown; entetes?: Record<string, string> } = {},
): Promise<Reponse> {
  return page.evaluate(
    async ({ chemin, options }) => {
      const ecriture = options.methode != null && options.methode !== 'GET';
      const r = await fetch(chemin, {
        method: options.methode ?? 'GET',
        headers: {
          ...(ecriture ? { 'X-Compta': '1' } : {}),
          ...(options.corps === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...options.entetes,
        },
        body: options.corps === undefined ? undefined : JSON.stringify(options.corps),
      });
      const texte = await r.text();
      let corps: unknown = texte;
      try {
        corps = JSON.parse(texte);
      } catch {
        // pas du JSON : on garde le texte
      }
      return { statut: r.status, corps, entetes: Object.fromEntries(r.headers.entries()) };
    },
    { chemin, options },
  );
}

/**
 * Crée une société neuve pour ce test et l'ouvre (il faut être connecté en
 * super administrateur). Chaque parcours a ainsi ses propres données.
 */
export async function nouvelleSociete(page: Page, nom: string): Promise<string> {
  const r = await appeler(page, '/api/compta/societes', { methode: 'POST', corps: { nom } });
  expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300);
  const { id } = r.corps as { id: string };
  ajoutees.push(id);
  await page.goto(`/s/${id}`);
  await pret(page);
  return id;
}

/** Le choix de la société, en haut de l'écran. */
export const choixSociete = (page: Page): Locator =>
  page.getByRole('banner').getByRole('combobox', { name: 'Société', exact: true });

/** L'identifiant de la société ouverte, lu dans l'adresse de la page. */
export const societeOuverte = (page: Page): string =>
  /\/s\/([a-z0-9]+)/.exec(new URL(page.url()).pathname)?.[1] ?? '';

/** Ouvre un onglet de la société par son nom, comme le ferait l'utilisateur. */
export async function ouvrirOnglet(page: Page, nom: string): Promise<void> {
  const lien = page.getByRole('navigation', { name: 'Onglets' }).getByRole('link', {
    name: nom,
    exact: true,
  });
  await lien.click();
  await expect(lien).toHaveAttribute('aria-current', 'page');
}

/** L'accueil arrive avec ses montants cachés : les affiche tous. */
export async function afficherMontants(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Afficher les montants' }).click();
  await expect(page.getByRole('button', { name: 'Masquer les montants' })).toBeVisible();
}

/** Ouvre une page d'un onglet par son menu de gauche (« Devis » dans Ventes). */
export async function ouvrirPage(page: Page, onglet: string, nom: string): Promise<void> {
  const lien = page
    .getByRole('navigation', { name: `Pages de ${onglet}` })
    .getByRole('link', { name: nom, exact: true });
  await lien.click();
  await expect(lien).toHaveAttribute('aria-current', 'page');
}

/** Le refus affiché en rouge dans un formulaire. */
export const refus = (cadre: Page | Locator): Locator => cadre.locator('p[role="alert"]');

/** Le message affiché en bas de l'écran après une action. */
export const message = (page: Page): Locator => page.getByTestId('message');

/** Attend qu'un message contenant ce texte s'affiche. */
export async function dit(page: Page, texte: string | RegExp): Promise<void> {
  await expect(message(page)).toContainText(texte);
}

/** Attend que le message précédent se soit effacé (deux actions de suite peuvent dire la même chose). */
export async function silence(page: Page): Promise<void> {
  await expect(message(page)).toBeEmpty({ timeout: 10_000 });
}

/** L'année en cours en France : celle des numéros de factures et de la période affichée. */
export const annee = (): string => aujourdhui().slice(0, 4);

/** Crée une facture d'une ligne depuis l'onglet Ventes (déjà ouvert). */
export async function creerFacture(
  page: Page,
  facture: { client: string; designation: string; quantite?: string; prix: string },
): Promise<void> {
  await page.getByRole('button', { name: 'Nouvelle facture' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByPlaceholder('nom du client').fill(facture.client);
  await fenetre.getByLabel('Désignation').fill(facture.designation);
  if (facture.quantite) await fenetre.getByLabel('Qté').fill(facture.quantite);
  await fenetre.getByLabel('Prix unit. HT').fill(facture.prix);
  await fenetre.getByRole('button', { name: 'Créer la facture' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(
    page.getByTestId('liste-factures').locator('tbody tr', { hasText: facture.client }).first(),
  ).toBeVisible();
}

/** Un relevé de banque au format « Date ; Libellé ; Montant », daté d'aujourd'hui. */
export const releve = (lignes: readonly (readonly [libelle: string, montant: string])[]): Buffer =>
  Buffer.from(
    'Date;Libellé;Montant\n' +
      lignes.map(([libelle, montant]) => `${aujourdhuiFr()};${libelle};${montant}\n`).join(''),
    'utf8',
  );

export interface Fichier {
  nom: string;
  octets: Buffer;
}

/** Lance un téléchargement et rend le fichier reçu. */
export async function telecharger(page: Page, clic: () => Promise<unknown>): Promise<Fichier> {
  const [recu] = await Promise.all([page.waitForEvent('download'), clic()]);
  return { nom: recu.suggestedFilename(), octets: await readFile(await recu.path()) };
}

/** Vrai si ces octets commencent comme un PDF. */
export const estPdf = (octets: Buffer): boolean => octets.subarray(0, 5).toString() === '%PDF-';

/**
 * Un petit PDF d'une page avec ces lignes de texte (une facture inventée, par
 * exemple). Des tabulations placent le texte en colonnes, comme un tableau.
 */
export function pdf(lignes: readonly string[]): Buffer {
  const texte = (l: string): string => l.replace(/[\\()]/g, '\\$&').replace(/€/g, '\\200');
  const colonnes = [50, 130, 330, 410, 490];
  const contenu = lignes.some((l) => l.includes('\t'))
    ? 'BT /F1 11 Tf ' +
      lignes
        .flatMap((l, i) =>
          l
            .split('\t')
            .map((c, k) => `1 0 0 1 ${colonnes[k] ?? 50} ${780 - i * 20} Tm (${texte(c)}) Tj`),
        )
        .join(' ') +
      ' ET'
    : 'BT /F1 14 Tf 50 780 Td 20 TL ' + lignes.map((l) => `(${texte(l)}) Tj T*`).join(' ') + ' ET';
  const objets = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(contenu, 'latin1')} >>\nstream\n${contenu}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let document = '%PDF-1.4\n';
  const positions: number[] = [];
  objets.forEach((objet, i) => {
    positions.push(Buffer.byteLength(document, 'latin1'));
    document += `${i + 1} 0 obj\n${objet}\nendobj\n`;
  });
  const table = Buffer.byteLength(document, 'latin1');
  document +=
    `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n` +
    positions.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return Buffer.from(document, 'latin1');
}

/** Dépose un fichier dans un champ de fichier caché derrière un bouton. */
export async function deposer(
  champ: Locator,
  nom: string,
  type: string,
  octets: Buffer,
): Promise<void> {
  await champ.setInputFiles({ name: nom, mimeType: type, buffer: octets });
}

/** De combien de pixels la page dépasse en largeur (0 : rien ne déborde). */
export const debordement = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
