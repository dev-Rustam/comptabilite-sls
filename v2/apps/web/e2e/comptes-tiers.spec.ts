import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  annee,
  appeler,
  autreNavigateur,
  connecter,
  debordement,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  pret,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

// noms et montants inventés
test('comptes clients et fournisseurs : détail de départ, paiements reconnus, total du bilan', async ({
  page,
  browser,
}) => {
  await connecter(page);
  const id = await nouvelleSociete(page, 'Comptes des Essais');
  const an = annee();
  const ecrire = (chemin: string, corps: object): Promise<unknown> =>
    appeler(page, `/api/compta/societes/${id}/${chemin}`, { methode: 'PUT', corps });
  // le bilan de départ d'une liasse : les totaux, sans dire qui
  await ecrire('reglages/ouverture', {
    annee: an,
    capital: 5000,
    ran: 900,
    banque: 5000,
    clients: 1200,
    fournisseurs: 300,
  });
  const facture = (numero: string, client: string, date: string, ht: number): object => ({
    numero,
    client,
    date,
    taux: 20,
    lignes: [{ desc: 'Pose', qte: 1, pu: ht }],
  });
  await ecrire('donnees/factures/f1', facture('F-1', 'Boulangerie Modele', `${an}-02-01`, 500));
  await ecrire('donnees/factures/f2', {
    ...facture('F-2', 'Garage Fictif', `${an}-02-05`, 100),
    payee: true,
  });
  const operation = (
    n: number,
    libelle: string,
    montant: number,
    lien?: object,
  ): Promise<unknown> =>
    ecrire(`donnees/banque/b${n}`, { date: `${an}-02-1${n}`, libelle, montant, lien });
  await operation(1, 'VIR ATELIER INVENTE', 1200, { type: 'other', id: 'ventes' });
  await operation(2, 'VIR BOULANGERIE MODELE', 650, { type: 'inv', id: 'f1' });
  await operation(3, 'VIR DIVERS', 50, { type: 'other', id: '411' });
  await operation(5, 'VIR SANS RAPPORT', 1200);
  await operation(4, 'PRLV OUTILS INVENTES', -300, { type: 'other', id: 'marchandises' });

  // la page « Bilan et liasse » dit ce qu'il manque, et y mène
  await page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(page);
  const point = page.getByTestId('point-tiers');
  await expect(point).toHaveAttribute('data-rempli', 'false');
  await point.getByRole('link', { name: 'Compléter' }).click();
  await expect(page.getByRole('heading', { name: 'Comptes clients' })).toBeVisible();
  await expect(page.getByTestId('comme-le-bilan')).toBeVisible();
  await expect(page.getByTestId('non-encaissees')).toContainText('1 facture marquée payée');
  await capture(page, '1-sans-detail');

  // qui devait quoi au départ : pas plus que le bilan
  await page.getByRole('button', { name: 'Donner le détail' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel('Nom, ligne 1').fill('Atelier Invente');
  await fenetre.getByLabel('Montant, ligne 1').fill('1300');
  await expect(fenetre.getByRole('status')).toContainText('de trop');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'mais ton bilan de départ compte');
  await silence(page);
  await fenetre.getByLabel('Montant, ligne 1').fill('1200');
  await expect(fenetre.getByRole('status')).toHaveText('Ça tombe juste.');
  await capture(page, '2-detail');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Soldes de départ enregistrés');
  await expect(page.getByTestId('depart-sans-detail')).toHaveCount(0);

  // le virement classé en vente est reconnu : un seul clic
  const avant = page.getByTestId('reglements-avant');
  await expect(avant).toContainText('VIR ATELIER INVENTE');
  await capture(page, '3-reconnu');
  await silence(page);
  await avant.getByRole('button', { name: "Oui, c'est ça" }).click();
  await dit(page, 'Paiement mis au nom de Atelier Invente');
  // le même montant venu d'ailleurs n'est plus proposé une fois la dette réglée
  await expect(avant).toHaveCount(0);
  const ligne = (nom: string) => page.getByRole('row').filter({ hasText: nom });
  await expect(ligne('Atelier Invente')).toContainText('Soldé');

  // un paiement classé en 411 sans nom : le nom se choisit
  await silence(page);
  await page.getByLabel('Nom du client pour VIR DIVERS').fill('garage fictif');
  await page.getByRole('button', { name: 'Valider' }).click();
  await dit(page, 'Paiement mis au nom de Garage Fictif');
  await expect(page.getByTestId('paiements-sans-nom')).toHaveCount(0);
  await expect(ligne('Garage Fictif')).toContainText('70,00 €');
  await expect(ligne('Boulangerie Modele')).toContainText('Avance de 50,00 €');
  await capture(page, '4-clients');

  // le compte d'un client, ligne par ligne
  await page.getByRole('link', { name: 'Garage Fictif' }).click();
  await expect(page.getByRole('heading', { name: 'Garage Fictif' })).toBeVisible();
  await expect(page.getByTestId('compte-tiers')).toContainText("aucun encaissement n'est relié");
  await capture(page, '5-compte');
  await page.getByRole('link', { name: 'Facture F-2 Garage Fictif' }).click();
  await expect(page.getByRole('heading', { name: 'Facture F-2' })).toBeVisible();
  // … et depuis le carnet de clients
  await ecrire('donnees/clients/c1', { nom: 'Garage Fictif' });
  await page.reload();
  await pret(page);
  await ouvrirPage(page, 'Ventes', 'Clients');
  await page.getByRole('link', { name: 'Garage Fictif' }).click();
  await expect(page.getByTestId('compte-tiers')).toContainText('VIR DIVERS');

  // les fournisseurs, de la même façon
  await ouvrirOnglet(page, 'Achats et imports');
  await ouvrirPage(page, 'Achats et imports', 'Comptes fournisseurs');
  await page.getByRole('button', { name: 'Donner le détail' }).click();
  await fenetre.getByLabel('Nom, ligne 1').fill('Outils Inventes');
  await fenetre.getByLabel('Montant, ligne 1').fill('300');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Soldes de départ enregistrés');
  await silence(page);
  await page.getByRole('button', { name: 'Non', exact: true }).click();
  await dit(page, 'ne sera plus proposé');
  await expect(avant).toHaveCount(0);
  await expect(ligne('Outils Inventes')).toContainText('300,00 €');

  // tout est au bon nom : la page « Bilan et liasse » le dit, et le bilan tombe juste
  await page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(page);
  await expect(point).toHaveAttribute('data-rempli', 'true');
  await expect(point).toContainText('Tes clients te doivent 70,00 €, tu dois 300,00 €');
  await expect(page.getByTestId('point-bilan')).toContainText('Équilibré');

  // sur téléphone
  const { page: tel } = await autreNavigateur(browser, { viewport: { width: 390, height: 844 } });
  await connecter(tel);
  for (const suite of ['ventes/comptes', 'ventes/compte/garage%20fictif', 'achats/comptes']) {
    await tel.goto(`/s/${id}/${suite}`);
    await pret(tel);
    await expect(tel.getByRole('main').getByRole('heading').first()).toBeVisible();
    expect(await debordement(tel), suite).toBe(0);
    await capture(tel, '6-tel-' + suite.replace(/\W+/g, '-'));
  }
});
