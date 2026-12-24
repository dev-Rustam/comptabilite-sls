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

const ecrire = (page: Page, societe: string, modifications: object[]): Promise<unknown> =>
  appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: { modifications },
  });
const fiche = (collection: string, id: string, donnees: object): object => ({
  op: 'remplacer',
  collection,
  id,
  donnees,
});

/** Les essais sont datés de février : toute l'année est montrée. */
const ouvrir = async (page: Page, adresse?: string): Promise<void> => {
  await (adresse ? page.goto(adresse) : page.reload());
  await pret(page);
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
};

// noms et montants inventés
test('paiement d’une facture de vente : choisir le virement, voir le reste, le retrouver dans le compte client', async ({
  page,
  browser,
}) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Paiements des Ventes');
  const an = annee();
  const facture = (id: string, client: string, jour: string, ttc: number): object =>
    fiche('factures', id, {
      numero: `F-${an}-${id.slice(1).padStart(4, '0')}`,
      client,
      date: `${an}-${jour}`,
      taux: 0,
      lignes: [{ desc: 'Pose', qte: 1, pu: ttc }],
    });
  const virement = (id: string, jour: string, libelle: string, montant: number): object =>
    fiche('banque', id, { date: `${an}-${jour}`, libelle, montant });
  await ecrire(page, societe, [
    facture('f1', 'Menuiserie Exemple', '02-01', 1200),
    facture('f2', 'Menuiserie Exemple', '02-10', 300),
    facture('f3', 'Garage Fictif', '02-12', 80),
    virement('b1', '02-15', 'VIR RECU ACOMPTE', 500),
    virement('b2', '02-20', 'VIR MENUISERIE EXEMPLE', 950),
    virement('b3', '02-25', 'VIR GARAGE FICTIF', 30),
  ]);

  // depuis la facture : rien n'est encore payé
  await ouvrir(page, `/s/${societe}/ventes/facture/f1`);
  const bloc = page.getByTestId('paiement-facture');
  await expect(bloc).toContainText('Reste à payer1 200,00 €');
  await bloc.getByRole('button', { name: 'Relier un paiement' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel(/Chercher un paiement/).fill('acompte');
  await fenetre.getByRole('checkbox', { name: /ACOMPTE/ }).check();
  await expect(fenetre.getByTestId('ecart-paiements')).toContainText('Il manque 700,00 €');
  await capture(page, '1-choix-virement');
  await fenetre.getByRole('button', { name: 'Relier malgré l’écart' }).click();
  await dit(page, 'Paiement relié à la facture · il reste 700,00 € à payer');
  await expect(bloc).toContainText('Reçu en banque500,00 €');
  await expect(bloc).toContainText('Reste à payer700,00 €');
  await capture(page, '2-reste');

  // la liste montre le reste
  await ouvrirPage(page, 'Ventes', 'Factures');
  const liste = page.getByTestId('liste-factures').locator('tbody tr');
  await expect(liste.filter({ hasText: `F-${an}-0001` })).toContainText('Reste 700,00 €');

  // le virement au nom du client est proposé dans les comptes clients : un seul clic
  await ouvrirPage(page, 'Ventes', 'Comptes clients');
  const aRelier = page.getByTestId('paiements-a-relier');
  await expect(aRelier).toContainText('VIR GARAGE FICTIF');
  await expect(aRelier).toContainText('il resterait 50,00 € à payer');
  await capture(page, '3-a-relier');
  await silence(page);
  await aRelier.getByRole('button', { name: 'Oui, relier' }).click();
  await dit(page, 'Paiement relié à la facture · il reste 50,00 € à payer');
  await expect(aRelier).toHaveCount(0);
  await page.getByRole('link', { name: 'Menuiserie Exemple', exact: true }).click();
  const compte = page.getByTestId('compte-tiers');
  await expect(compte).toContainText('Reste 700,00 €');

  // relier depuis la ligne de la facture, dans le compte
  await silence(page);
  await compte.getByRole('button', { name: /^Ajouter un paiement .*F-\d{4}-0001/ }).click();
  await fenetre.getByRole('checkbox', { name: /MENUISERIE EXEMPLE/ }).check();
  await fenetre.getByRole('button', { name: 'Relier malgré l’écart' }).click();
  await dit(page, 'Paiements reliés à la facture · 250,00 € de trop');
  const paiement = compte.getByRole('row').filter({ hasText: 'VIR MENUISERIE EXEMPLE' });
  await expect(paiement).toContainText('250,00 € de trop');
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: `F-${an}-0001` })
      .first(),
  ).toContainText('Payée');

  // les 250 € en trop paient une partie de l'autre facture
  await silence(page);
  await paiement.getByRole('button', { name: /^Changer/ }).click();
  await expect(fenetre.getByRole('checkbox', { name: /0001/ })).toBeChecked();
  await fenetre.getByRole('checkbox', { name: /0002/ }).check();
  await expect(fenetre.getByTestId('ecart-factures')).toHaveText('Il restera 50,00 € à payer.');
  await capture(page, '4-choix-factures');
  await fenetre.getByRole('button', { name: 'Relier', exact: true }).click();
  await dit(page, 'Paiement relié à 2 factures · il reste 50,00 € à payer');
  await expect(paiement).toContainText('Paie les factures');
  await expect(compte).toContainText('Reste 50,00 €');
  await capture(page, '5-compte');

  // le reste est payé en espèces : aucun virement ici, puis retour en arrière
  await silence(page);
  await ouvrirPage(page, 'Ventes', 'Factures');
  const garage = liste.filter({ hasText: 'Garage Fictif' });
  await garage.getByRole('button', { name: 'Payée', exact: true }).click();
  await fenetre.getByRole('button', { name: 'Reste payé sans virement' }).click();
  await expect(garage).toContainText('Payée');
  await garage.getByRole('link', { name: `F-${an}-0003` }).click();
  await expect(bloc).toContainText('il manque 50,00 € en banque');
  await bloc.getByRole('button', { name: 'Remettre à encaisser' }).click();
  await dit(page, 'La facture redevient à encaisser');
  await expect(bloc).toContainText('Reste à payer50,00 €');

  // sur téléphone
  const { page: tel } = await autreNavigateur(browser, { viewport: { width: 390, height: 844 } });
  await connecter(tel);
  for (const suite of [
    'ventes/facture/f1',
    'ventes/compte/menuiserie%20exemple',
    'ventes/comptes',
  ]) {
    await tel.goto(`/s/${societe}/${suite}`);
    await pret(tel);
    await expect(tel.getByRole('main').getByRole('heading').first()).toBeVisible();
    expect(await debordement(tel), suite).toBe(0);
    await capture(tel, '6-tel-' + suite.replace(/\W+/g, '-'));
  }
});

test('un lien retiré n’est pas remis tout seul, et une facture supprimée s’en va partout', async ({
  page,
}) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Suppression de Facture');
  const an = annee();
  const facture = fiche('factures', 'f1', {
    numero: 'FV-77',
    client: 'Menuiserie Exemple',
    date: `${an}-02-01`,
    taux: 0,
    lignes: [{ desc: 'Pose', qte: 1, pu: 640 }],
  });
  await ecrire(page, societe, [
    facture,
    fiche('pieces', 'p1', {
      status: 'lue',
      sens: 'vente',
      numero: 'FV-77',
      name: 'fv-77.pdf',
      fournisseur: 'Menuiserie Exemple',
      ttc: 640,
      date: `${an}-02-01`,
    }),
    fiche('banque', 'b1', { date: `${an}-02-15`, libelle: 'VIR MENUISERIE EXEMPLE', montant: 640 }),
    // un virement resté sur une facture supprimée autrefois
    fiche('banque', 'b2', {
      date: `${an}-02-18`,
      libelle: 'VIR ANCIEN CLIENT',
      montant: 999,
      lien: { type: 'inv', id: 'partie' },
    }),
  ]);
  await ouvrir(page, `/s/${societe}/banque`);
  const operation = (nom: string) =>
    page.getByTestId('liste-banque').locator('tbody tr').filter({ hasText: nom });

  // l'ancien lien vers une facture supprimée se répare tout seul
  await dit(page, '1 opération à reclasser : sa facture a été supprimée');
  await expect(operation('ANCIEN CLIENT')).not.toContainText('Facture supprimée');
  // puis la facture trouve son virement
  await expect(operation('MENUISERIE')).toContainText('Facture FV-77', { timeout: 15_000 });

  // « Changer » : le lien ne revient pas
  await silence(page);
  await operation('MENUISERIE').getByRole('button', { name: 'Changer' }).click();
  await expect(operation('MENUISERIE').getByRole('button', { name: 'Changer' })).toHaveCount(0);
  await page.waitForTimeout(2500);
  await expect(operation('MENUISERIE').getByRole('button', { name: 'Changer' })).toHaveCount(0);

  // relié à la main depuis la facture, puis la facture est supprimée
  await ouvrir(page, `/s/${societe}/ventes/facture/f1`);
  await page.getByRole('button', { name: 'Relier un paiement' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('checkbox', { name: /MENUISERIE EXEMPLE/ }).check();
  await fenetre.getByRole('button', { name: 'Relier', exact: true }).click();
  await dit(page, 'Paiement relié à la facture');
  await silence(page);
  await ouvrirPage(page, 'Ventes', 'Factures');
  const ligne = page.getByTestId('liste-factures').locator('tbody tr', { hasText: 'FV-77' });
  await ligne.getByRole('button', { name: 'Modifier' }).click();
  await expect(fenetre.getByTestId('suite-suppression')).toContainText(
    'son justificatif part aussi et son virement reste en banque, à reclasser',
  );
  await capture(page, '7-suppression');
  await fenetre.getByRole('button', { name: 'Supprimer' }).click();
  // (le même bouton demande une confirmation)
  await fenetre.getByRole('button', { name: 'Confirmer la suppression' }).click();
  await dit(page, 'Facture supprimée · son justificatif aussi · son virement est à reclasser');
  await expect(ligne).toHaveCount(0);
  await ouvrirOnglet(page, 'Justificatifs');
  await expect(page.getByRole('main')).not.toContainText('fv-77');
  await ouvrirOnglet(page, 'Banque');
  await expect(operation('MENUISERIE')).toBeVisible();
  await expect(operation('MENUISERIE').getByRole('button', { name: 'Changer' })).toHaveCount(0);

  // rajoutée avec le même numéro, elle retrouve son virement toute seule
  await silence(page);
  await ecrire(page, societe, [{ ...facture, id: 'f2' }]);
  await ouvrir(page);
  await expect(operation('MENUISERIE')).toContainText('Facture FV-77', { timeout: 15_000 });
});
