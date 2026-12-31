import type { Locator, Page } from '@playwright/test';
import { ongletsDuCompte } from '../src/lib/types';
import { ENTREPRISE_INVENTEE, connaitre } from './outils/annuaire';
import { type PartieVisite, ecrireIndex, photographier, viderCaptures } from './outils/captures';
import {
  afficherMontants,
  annee,
  aujourdhui,
  aujourdhuiFr,
  autreNavigateur,
  connecter,
  creerFacture,
  debordement,
  deposer,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  pdf,
  releve,
  silence,
  telecharger,
  test,
} from './outils/parcours';

/**
 * La visite : une société inventée, avec un peu de tout, puis chaque onglet,
 * chaque partie d'onglet et chaque fenêtre de saisie, sur un écran
 * d'ordinateur puis sur un écran de téléphone. Elle échoue si un écran a une
 * erreur de script, si la politique de contenu bloque quelque chose, si un
 * bloc attendu ne s'affiche pas, si une fenêtre ne s'ouvre pas, ou si quelque
 * chose dépasse en largeur sur téléphone.
 *
 * Elle garde une capture de chaque écran dans `apps/web/captures`, avec une
 * page `index.html` pour les feuilleter : c'est le moyen de voir les écrans
 * sans rien installer (GitHub Actions garde ce dossier sous le nom « ecrans »).
 */
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const TELEPHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true };

/** Les parties des onglets qui en ont : le nom du groupe de boutons, puis ses boutons. */
const PARTIES: Readonly<Record<string, readonly [groupe: string, boutons: readonly string[]]>> = {
  Social: [
    'Partie de Social',
    [
      'Paie',
      'Notes de frais',
      'Registre du personnel',
      'Retraite et prévoyance',
      'Visites médicales',
      'Cartes BTP',
    ],
  ],
};

/** Les pages des onglets qui ont un menu. */
const PAGES: Readonly<Record<string, readonly string[]>> = {
  Accueil: ['Résumé', 'Schéma des connexions'],
  Ventes: ['Factures', 'Devis', 'Clients', 'Comptes clients', 'Relances', 'Modèle de facture'],
  'Achats et imports': ['Achats', 'Fournisseurs', 'Comptes fournisseurs'],
  Banque: ['Transactions', 'Relevés bancaires', 'Comptes', 'Règles'],
  Justificatifs: ['Factures déposées', 'Dépenses sans facture', 'À vérifier', 'Ventes encaissées'],
  Société: [
    'Infos',
    'Bilan et liasse',
    'Comptes bancaires',
    'Connexions',
    'Paie',
    'Facturation',
    'Utilisateurs et sécurité',
  ],
  Situation: ['Banque bis', 'Comptabilité bis'],
};

/**
 * Ce que chaque écran doit montrer une fois chargé (les blocs portent ces
 * noms dans la page). Une liste vide : seul le titre est attendu.
 */
const BLOCS: Readonly<Record<string, readonly string[]>> = {
  'Accueil · Résumé': ['cashflow-parts', 'tva-montant'],
  'Accueil · Schéma des connexions': ['resume-connexions'],
  'Ventes · Factures': ['liste-factures'],
  'Ventes · Devis': ['liste-devis'],
  'Ventes · Clients': ['liste-clients'],
  'Ventes · Comptes clients': ['comme-le-bilan', 'liste-comptes-clients'],
  'Ventes · Relances': [],
  'Ventes · Modèle de facture': ['choix-modele'],
  'Achats et imports · Achats': ['liste-achats'],
  'Achats et imports · Fournisseurs': ['liste-fournisseurs'],
  'Achats et imports · Comptes fournisseurs': ['comme-le-bilan', 'liste-comptes-fournisseurs'],
  Stock: ['liste-stock'],
  'Banque · Transactions': ['etat-qonto', 'liste-banque'],
  'Banque · Relevés bancaires': ['liste-releves'],
  'Banque · Comptes': ['etat-qonto'],
  'Banque · Règles': [],
  'Justificatifs · Factures déposées': ['part-justifiee', 'liste-pieces'],
  'Justificatifs · Dépenses sans facture': ['liste-depenses-sans-facture'],
  'Justificatifs · À vérifier': ['controles'],
  'Justificatifs · Ventes encaissées': ['liste-ventes-encaissees'],
  'Social · Paie': ['liste-salaries', 'liste-paie'],
  'Social · Notes de frais': ['total-frais', 'compte-frais'],
  'Social · Registre du personnel': ['liste-registre'],
  'Social · Retraite et prévoyance': ['organisme'],
  'Social · Visites médicales': ['liste-visites'],
  'Social · Cartes BTP': ['liste-cartes-btp'],
  Documents: ['compteur-documents'],
  TVA: ['tableau-tva', 'ca3'],
  Résultat: ['resultat-montant', 'compte-resultat', 'tresorerie'],
  Comptabilité: ['telecharger', 'bilan-actif', 'liasse-a', 'liasse-b', 'liste-balance'],
  'Situation · Banque bis': ['saisie', 'liste-banque-bis', 'passage'],
  'Situation · Comptabilité bis': [
    'telecharger',
    'tva-bis',
    'stock-compte',
    'bilan-actif',
    'liasse-a',
  ],
  'Société · Infos': ['convention-trouvee'],
  'Société · Bilan et liasse': ['avancement', 'depot-statuts', 'depot-depart', 'questions'],
  'Société · Comptes bancaires': [],
  'Société · Connexions': ['etat-qonto'],
  'Société · Paie': ['convention', 'exemple-matricule'],
  'Société · Facturation': [],
  'Société · Utilisateurs et sécurité': ['securite', 'comptes'],
};

/** Les fenêtres de saisie à ouvrir : onglet, partie éventuelle, puis les boutons qui les ouvrent. */
const FENETRES: readonly (readonly [
  onglet: string,
  partie: string,
  boutons: readonly (string | RegExp)[],
])[] = [
  ['Ventes', 'Factures', ['Nouvelle facture', 'Modifier']],
  ['Ventes', 'Devis', ['Nouveau devis']],
  ['Ventes', 'Clients', ['Nouveau client', 'Modifier']],
  ['Achats et imports', '', ['Nouvel achat', 'Modifier']],
  ['Stock', '', ['Nouveau produit', 'Modifier']],
  ['Banque', '', ['Ventiler']],
  ['Justificatifs', '', ['Créer un lien de 24 h', 'Corriger']],
  // un contrôle s'ouvre sur ses éléments (le texte de la ligne porte leur nombre)
  ['Justificatifs', 'À vérifier', [/dépenses? sans facture/]],
  [
    'Social',
    'Paie',
    ['Paramètres de paie', 'Nouveau salarié', 'Faire le bulletin', 'Recopier un bulletin du TESE'],
  ],
  [
    'Social',
    'Notes de frais',
    ['Nouvelle note de frais', 'Note de frais en PDF', 'Relier un remboursement', 'Modifier'],
  ],
  ['Social', 'Retraite et prévoyance', ['Organismes']],
  ['Social', 'Visites médicales', ['Ajouter une visite', 'Historique']],
  ['Social', 'Cartes BTP', ['Modifier']],
  ['Documents', '', ['Ajouter un document', 'Nouvelle version', 'Modifier']],
  [
    'Comptabilité',
    '',
    ['Ajouter une immobilisation', 'Ajouter une écriture', "Bilan d'ouverture", 'Plaquette banque'],
  ],
  [
    'Situation',
    'Banque bis',
    ['Répartir sur plusieurs comptes', 'Ventiler', 'Passer au dossier complet'],
  ],
  // (la double authentification de l'administrateur n'est pas touchée)
  ['Société', 'Utilisateurs et sécurité', ['Changer mon mot de passe', 'Journal des connexions']],
  ['Société', 'Infos', ['Ajouter une autre société']],
  [
    'Société',
    'Bilan et liasse',
    ['Ajouter un associé', "Ma société vient d'être créée", 'Taper les montants', 'Autre réponse'],
  ],
];

/** Nom de fichier d'une capture : « 02-ventes-devis ». */
const nomCapture = (rang: number, ...mots: string[]): string =>
  String(rang + 1).padStart(2, '0') +
  '-' +
  mots
    .filter(Boolean)
    .join('-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Ouvre une partie d'un onglet (« Devis » dans Ventes). */
async function ouvrirPartie(page: Page, onglet: string, partie: string): Promise<void> {
  if (partie && PAGES[onglet]) return ouvrirPage(page, onglet, partie);
  const groupe = PARTIES[onglet]?.[0];
  if (!groupe || !partie) return;
  const bouton = page
    .getByRole('group', { name: groupe, exact: true })
    .getByRole('button', { name: partie, exact: true });
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-pressed', 'true');
}

/** Remplit la société inventée : un peu de chaque chose, par les écrans eux-mêmes. */
async function preparer(page: Page): Promise<void> {
  // la fiche de la société, remplie par son SIRET
  await ouvrirOnglet(page, 'Société');
  await page
    .getByLabel('Retrouver ta société par son SIRET ou SIREN')
    .fill(ENTREPRISE_INVENTEE.siret);
  await expect(page.getByText("Rempli d'après le registre officiel des entreprises")).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await dit(page, 'Informations enregistrées');
  await ouvrirPage(page, 'Société', 'Comptes bancaires');
  await page.getByLabel('Solde du compte bancaire (€)').fill('5000');
  await page.getByLabel('À la date du').fill(`${annee()}-01-01`);
  await silence(page);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await dit(page, 'Informations enregistrées');

  // un produit en stock
  await ouvrirOnglet(page, 'Stock');
  await page.getByRole('button', { name: 'Nouveau produit' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel('Nom', { exact: true }).fill('Vanne essai DN50');
  await fenetre.getByLabel('Référence').fill('VAN-50');
  await fenetre.getByLabel('Prix de vente HT (€)').fill('30');
  await fenetre.getByLabel('Alerte quand le stock descend à').fill('20');
  await fenetre.getByLabel('Stock de départ (quantité)').fill('10');
  await fenetre.getByLabel('Coût unitaire du stock de départ (€)').fill('9');
  await fenetre.getByRole('button', { name: 'Créer' }).click();
  await dit(page, 'Produit créé');

  // un import hors UE, avec droits de douane et TVA autoliquidée
  await ouvrirOnglet(page, 'Achats et imports');
  await page.getByRole('button', { name: 'Nouvel achat' }).click();
  await fenetre
    .getByRole('group', { name: "Type d'achat" })
    .getByRole('button', { name: 'Import Chine' })
    .click();
  await fenetre.getByLabel('Date', { exact: true }).fill(aujourdhui());
  await fenetre.getByLabel('Fournisseur', { exact: true }).fill('Usine Exemple Ltd');
  await fenetre.getByLabel('Description').fill('100 vannes, conteneur essai');
  await fenetre.getByLabel('Montant facture fournisseur (€ HT)').fill('1000');
  await fenetre.getByLabel('Droits de douane payés (€)').fill('100');
  await fenetre.getByLabel("Base TVA à l'import (relevé douane)").fill('1100');
  await fenetre.getByRole('button', { name: 'Ajouter un produit reçu' }).click();
  await fenetre.getByLabel('Produit').selectOption({ label: 'Vanne essai DN50' });
  await fenetre.getByLabel('Qté').fill('100');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await dit(page, 'Achat ajouté');

  // deux factures (l'une sort du stock) et un devis en attente
  await ouvrirOnglet(page, 'Ventes');
  await creerFacture(page, {
    client: 'Menuiserie Exemple',
    designation: 'Pose de parquet',
    quantite: '2',
    prix: '150,50',
  });
  await page.getByRole('button', { name: 'Nouvelle facture' }).click();
  await fenetre.getByPlaceholder('nom du client').fill('Plomberie Exemple');
  await fenetre.getByLabel('Désignation').fill('Vanne essai DN50');
  await expect(fenetre.getByLabel('Prix unit. HT')).toHaveValue('30');
  await fenetre.getByLabel('Qté').fill('20');
  await fenetre.getByRole('button', { name: 'Créer la facture' }).click();
  await expect(fenetre).toHaveCount(0);
  await ouvrirPartie(page, 'Ventes', 'Devis');
  await page.getByRole('button', { name: 'Nouveau devis' }).click();
  await fenetre.getByLabel('Choisir un client déjà enregistré').selectOption('Menuiserie Exemple');
  await fenetre.getByLabel('Désignation').fill('Escalier sur mesure');
  await fenetre.getByLabel('Prix unit. HT').fill('1200');
  await fenetre.getByRole('button', { name: 'Créer le devis' }).click();
  await expect(fenetre).toHaveCount(0);

  // la banque : un encaissement (rapproché tout seul) et trois dépenses
  await ouvrirOnglet(page, 'Banque');
  await deposer(
    page.getByTestId('import-banque'),
    'releve.csv',
    'text/csv',
    releve([
      ['VIR MENUISERIE EXEMPLE FACTURE', '361,20'],
      ['PRLV LOYER BUREAU SCI EXEMPLE', '-800,00'],
      ['CB GARAGE DU CENTRE', '-120,00'],
      ['CB AMAZON FOURNITURES', '-45,90'],
    ]),
  );
  await dit(page, /4 lignes? ajoutées?/);

  // une dépense classée, puis une facture déposée et lue par le serveur
  const amazon = page.getByTestId('liste-banque').locator('tr', { hasText: 'AMAZON' });
  const compte = amazon.getByRole('combobox');
  await compte.fill('6064');
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('6064');
  await compte.press('ArrowDown');
  await compte.press('Enter');
  await expect(amazon.getByRole('button', { name: 'Changer' })).toBeVisible();
  await ouvrirOnglet(page, 'Justificatifs');
  await deposer(
    page.getByTestId('depot-justificatifs'),
    'facture-garage.pdf',
    'application/pdf',
    pdf([
      'GARAGE DU CENTRE',
      'Facture n° FA-118',
      `Date : ${aujourdhuiFr()}`,
      'Révision annuelle de la camionnette',
      'Total HT 100,00 €',
      'TVA 20 % 20,00 €',
      'Total TTC 120,00 €',
    ]),
  );
  await expect(
    page.getByTestId('liste-pieces').locator('tr', { hasText: 'facture-garage.pdf' }),
  ).toContainText('GARAGE DU CENTRE', { timeout: 60_000 });

  // une salariée et son bulletin du mois
  await ouvrirOnglet(page, 'Social');
  await ouvrirPartie(page, 'Social', 'Paie');
  await page.getByRole('button', { name: 'Nouveau salarié' }).click();
  await fenetre.getByLabel('Nom et prénom').fill('Dupont Marie');
  await fenetre.getByLabel('Emploi').fill('Vendeuse');
  await fenetre.getByLabel("Date d'entrée").fill('2024-01-08');
  await fenetre.getByLabel('Type de contrat').selectOption('CDI à temps partiel');
  await fenetre.getByLabel('Salaire de base mensuel brut (€)').fill('295,44');
  await fenetre.getByLabel('Heures par mois').fill('24');
  await fenetre.getByLabel('Prévoyance part salarié (% du brut)').fill('0,248');
  await fenetre.getByLabel('Prévoyance part employeur (% du brut)').fill('0,372');
  await silence(page);
  await fenetre.getByRole('button', { name: /Créer|Enregistrer/ }).click();
  await dit(page, 'Salarié créé');
  await page
    .getByTestId('liste-salaries')
    .getByRole('button', { name: 'Faire le bulletin' })
    .click();
  await fenetre.getByLabel('Mois').fill(aujourdhui().slice(0, 7));
  await expect(fenetre.getByTestId('apercu-bulletin')).toContainText('233,03 €');
  await telecharger(page, () =>
    fenetre.getByRole('button', { name: 'Enregistrer et télécharger le bulletin' }).click(),
  );
  await dit(page, 'Bulletin enregistré dans la paie');

  // une dépense qu'elle a payée pour la société
  await ouvrirPartie(page, 'Social', 'Notes de frais');
  await page.getByRole('button', { name: 'Nouvelle note de frais' }).click();
  await fenetre.getByLabel('Qui a payé ?').selectOption({ label: 'Dupont Marie' });
  await fenetre.getByLabel('Payé chez').fill('Papeterie Exemple');
  await fenetre.getByRole('combobox', { name: 'Compte de charge' }).fill('6064');
  await fenetre.getByLabel('Montant payé, TTC (€)').fill('18,90');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Créer la note de frais' }).click();
  await dit(page, 'à rembourser à Dupont Marie');

  // une attestation dans les documents
  await ouvrirOnglet(page, 'Documents');
  await page.getByRole('button', { name: 'Ajouter un document' }).click();
  await fenetre.getByRole('combobox', { name: 'Type de document' }).selectOption('urssaf');
  await fenetre.getByLabel('Date du document').fill(aujourdhui());
  await deposer(
    fenetre.getByTestId('fichier-document'),
    'attestation-urssaf.pdf',
    'application/pdf',
    pdf(['Attestation de vigilance', 'Document inventé pour la visite']),
  );
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Document ajouté');

  // le bilan d'ouverture
  await ouvrirOnglet(page, 'Comptabilité');
  await page.getByTestId('bilan').getByRole('button', { name: "Bilan d'ouverture" }).click();
  await fenetre.getByLabel('Capital social (101)').fill('5000');
  await fenetre.getByLabel("Banque au début de l'exercice (512)").fill('5000');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, "Bilan d'ouverture enregistré");
  await silence(page);
}

/** Passe par tous les onglets et toutes leurs parties, et garde une capture de chacun. */
async function parcourir(page: Page, dossier: PartieVisite, telephone: boolean): Promise<void> {
  for (const [rang, [, onglet]] of ongletsDuCompte(null, 'superadmin', 'plus').entries()) {
    await ouvrirOnglet(page, onglet);
    const parties = PAGES[onglet] ?? PARTIES[onglet]?.[1] ?? [''];
    for (const partie of parties) {
      const titre = partie ? `${onglet} · ${partie}` : onglet;
      await ouvrirPartie(page, onglet, partie);
      await expect(page.getByRole('main').locator('h2, h3').first()).toBeVisible();
      if (titre === 'Accueil · Résumé') await afficherMontants(page);
      const blocs = BLOCS[titre];
      expect(blocs, `la visite ne sait pas quoi attendre de l'écran « ${titre} »`).toBeDefined();
      for (const bloc of blocs ?? []) {
        await expect(
          page.getByTestId(bloc).first(),
          `${titre} : le bloc « ${bloc} »`,
        ).toBeVisible();
      }
      if (telephone) {
        expect(await debordement(page), `sur téléphone, ${titre} dépasse en largeur`).toBe(0);
      }
      await photographier(page, dossier, nomCapture(rang, onglet, partie), titre);
    }
  }
}

/**
 * Ce qui dépasse d'une fenêtre de saisie en largeur : la fenêtre plus large
 * que l'écran, ou un de ses éléments qui en sort. Un tableau large qui défile
 * dans son propre cadre ne compte pas.
 */
async function depassements(fenetre: Locator): Promise<string[]> {
  return fenetre.evaluate((boite) => {
    const ecran = document.documentElement.clientWidth;
    const cadre = boite.getBoundingClientRect();
    const trop: string[] = [];
    if (cadre.left < -0.5 || cadre.right > ecran + 0.5) {
      trop.push(`la fenêtre fait ${Math.round(cadre.width)} px pour un écran de ${ecran} px`);
    }
    for (const element of Array.from(boite.querySelectorAll('*'))) {
      const r = element.getBoundingClientRect();
      if (r.width === 0 || r.right <= cadre.right + 0.5) continue;
      let contenu = false;
      for (let p = element.parentElement; p && p !== boite; p = p.parentElement) {
        if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) {
          contenu = true;
          break;
        }
      }
      if (!contenu) {
        const texte = (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
        trop.push(`<${element.tagName.toLowerCase()}> « ${texte} »`);
      }
    }
    return trop.slice(0, 5);
  });
}

/** Ouvre la page d'un document de chaque liste, et attend que son PDF soit dessiné. */
async function ouvrirDocuments(
  page: Page,
  dossier: PartieVisite,
  telephone: boolean,
): Promise<void> {
  const DOCUMENTS = [
    ['Ventes', 'liste-factures', 'Menuiserie Exemple', true],
    ['Achats et imports', 'liste-achats', 'Usine Exemple', false],
    ['Justificatifs', 'liste-pieces', 'facture-garage.pdf', true],
    ['Banque', 'liste-banque', 'CB GARAGE DU CENTRE', true],
  ] as const;
  for (const [rang, [onglet, liste, texte, avecPdf]] of DOCUMENTS.entries()) {
    await ouvrirOnglet(page, onglet);
    const ligne = page.getByTestId(liste).locator('tbody tr', { hasText: texte });
    await ligne.getByRole('link').first().click();
    await expect(page.getByTestId('relie-a')).toBeVisible();
    await expect(page.getByTestId('ventilation')).toBeVisible();
    await expect(page.getByTestId('ecritures')).toBeVisible();
    if (onglet === 'Justificatifs') {
      await expect(page.getByTestId('paiement-relie')).toContainText('CB GARAGE DU CENTRE');
    }
    if (avecPdf) {
      await expect(page.getByTestId('page-pdf').first()).toHaveAttribute('data-dessinee', 'oui');
    }
    const titre = `${onglet} · la page d'un document`;
    if (telephone) {
      expect(await debordement(page), `sur téléphone, ${titre} dépasse en largeur`).toBe(0);
    }
    await photographier(page, dossier, nomCapture(20 + rang, onglet, 'document'), titre);
  }
}

/** Ouvre chaque fenêtre de saisie, la photographie, puis la referme. */
async function ouvrirFenetres(
  page: Page,
  dossier: PartieVisite,
  telephone: boolean,
): Promise<void> {
  const fenetre = page.getByRole('dialog');
  let rang = 0;
  for (const [onglet, partie, boutons] of FENETRES) {
    await ouvrirOnglet(page, onglet);
    await ouvrirPartie(page, onglet, partie);
    for (const bouton of boutons) {
      const nom = typeof bouton === 'string' ? bouton : bouton.source.replaceAll('?', '');
      const titre = `${partie ? `${onglet} · ${partie}` : onglet} : « ${nom} »`;
      await page
        .getByRole('main')
        .getByRole(
          'button',
          typeof bouton === 'string' ? { name: bouton, exact: true } : { name: bouton },
        )
        .first()
        .click();
      await expect(fenetre, `la fenêtre ${titre}`).toBeVisible();
      await expect(fenetre.getByRole('heading').first()).toBeVisible();
      if (telephone) {
        expect(await depassements(fenetre), `sur téléphone, la fenêtre ${titre}`).toEqual([]);
        expect(await debordement(page), `sur téléphone, la page sous ${titre}`).toBe(0);
      }
      await photographier(page, dossier, nomCapture(rang++, onglet, nom), titre, true);
      await page.keyboard.press('Escape');
      await expect(fenetre).toHaveCount(0);
    }
  }
}

test('visite : chaque écran et ses fenêtres de saisie, sur ordinateur puis sur téléphone', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  await viderCaptures();
  await connaitre(ENTREPRISE_INVENTEE);
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Société de la visite');
  await preparer(page);

  // ── sur ordinateur : chaque onglet, chaque partie ──
  await parcourir(page, 'ordinateur', false);
  await ouvrirDocuments(page, 'ordinateur', false);

  // ── chaque fenêtre de saisie s'ouvre et se referme ──
  await ouvrirFenetres(page, 'fenetres', false);

  // ── sur téléphone : la même session, un écran de 390 px ──
  const mobile = await autreNavigateur(browser, {
    ...TELEPHONE,
    storageState: await page.context().storageState(),
  });
  await mobile.page.goto(`/s/${societe}`);
  await expect(mobile.page.getByTestId('chargement')).toHaveCount(0);
  await parcourir(mobile.page, 'telephone', true);
  await ouvrirDocuments(mobile.page, 'telephone', true);
  // ── et chaque fenêtre de saisie y tient en largeur ──
  await ouvrirFenetres(mobile.page, 'fenetres-telephone', true);
  expect(mobile.erreurs).toEqual([]);
  await mobile.contexte.close();

  await ecrireIndex(aujourdhuiFr());
});
