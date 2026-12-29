import type { Locator, Page } from '@playwright/test';
import {
  afficherMontants,
  aujourdhuiFr,
  connecter,
  creerFacture,
  deposer,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  pdf,
  releve,
  silence,
  test,
} from './outils/parcours';

/** Choisit un compte par son numéro dans un champ de recherche. */
async function choisirCompte(page: Page, champ: Locator, numero: string): Promise<void> {
  await champ.fill(numero);
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(numero);
  await champ.press('ArrowDown');
  await champ.press('Enter');
}

const boite = (page: Page, nom: string): Locator =>
  page.getByRole('group', { name: 'Afficher' }).getByRole('button', { name: nom });

test('une facture de vente : sa page, sa ventilation, sa note, son rangement et son historique', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Ventilation');
  await ouvrirOnglet(page, 'Ventes');
  await creerFacture(page, { client: 'Menuiserie Exemple', designation: 'Pose', prix: '1000' });
  await creerFacture(page, { client: 'Boulangerie Essai', designation: 'Étagères', prix: '80' });

  // un clic sur la ligne ouvre la page de la facture, avec son PDF dessiné dans la page
  const lignes = page.getByTestId('liste-factures').locator('tbody tr');
  const ligne = lignes.filter({ hasText: 'Menuiserie Exemple' });
  await ligne.getByText('1 200,00 €').click();
  await expect(page).toHaveURL(/\/ventes\/facture\/[a-f0-9]+$/);
  await expect(page.getByTestId('page-pdf')).toHaveAttribute('data-dessinee', 'oui');

  // la ventilation est remplie d'avance ; les écritures suivent
  const V = page.getByTestId('ventilation');
  const ecritures = V.getByTestId('ecritures');
  await expect(V.getByRole('combobox', { name: 'Compte de la ligne 1' })).toHaveValue(/^707 /);
  await expect(ecritures).toContainText('1 000,00 €');

  // en deux lignes : la seconde reçoit ce qui reste
  await V.getByRole('button', { name: 'Ajouter une ligne' }).click();
  await V.getByLabel('Montant HT').first().fill('600');
  await expect(V.getByTestId('reste-ventilation')).toContainText('Il reste 400,00 € à ventiler');
  await V.getByLabel('Montant HT').nth(1).fill('400');
  await choisirCompte(page, V.getByRole('combobox', { name: 'Compte de la ligne 2' }), '706');
  await expect(ecritures.locator('tr', { hasText: '706' })).toContainText('400,00 €');
  await expect(ecritures.locator('tr', { hasText: '44571' })).toContainText('200,00 €');
  await V.getByRole('button', { name: 'Enregistrer la ventilation' }).click();
  await dit(page, 'Ventilation enregistrée');

  // une note, puis l'historique dit qui a fait quoi
  await page.getByRole('tab', { name: 'Note' }).click();
  await page.getByLabel(/Note sur ce document/).fill('Relancer en janvier');
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await dit(page, 'Note enregistrée');
  await page.getByRole('tab', { name: 'Historique' }).click();
  await expect(page.getByTestId('historique').locator('li')).toHaveText([
    /Modifié : note/,
    /Modifié : ventilation/,
    /Créé/,
  ]);

  // tout est encore là après rechargement
  await page.reload();
  await expect(page.getByTestId('ligne-ventilation')).toHaveCount(2);

  // de document en document, puis archivée : elle quitte la boîte sans quitter la comptabilité
  await page.getByRole('link', { name: 'Précédent' }).click();
  await expect(page.getByRole('heading', { name: /^Facture / })).toContainText('-0002');
  await page.getByRole('link', { name: 'Suivant' }).click();
  await expect(page.getByRole('heading', { name: /^Facture / })).toContainText('-0001');
  await page.getByRole('button', { name: 'Archiver' }).first().click();
  await dit(page, '1 document archivé');
  await page.getByRole('link', { name: 'Retour' }).click();
  await expect(lignes).toHaveCount(1);
  await boite(page, 'Archives').click();
  await expect(ligne).toContainText('Ventilé sur 2 comptes');
  await ouvrirOnglet(page, 'Accueil');
  await afficherMontants(page);
  await expect(page.getByTestId('tva-montant')).toHaveText('216,00 €');

  // plusieurs documents à la fois, avec les cases à cocher
  await ouvrirOnglet(page, 'Ventes');
  await boite(page, 'Boîte de réception').click();
  await page.getByLabel('Tout cocher').check();
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Envoyer à la validation' }).click();
  await dit(page, '1 document envoyé à la validation');
  await expect(boite(page, 'À valider')).toContainText('(1)');
});

test('un justificatif et une opération bancaire se ventilent, avec leur TVA', async ({ page }) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Ventilation Banque');

  // une facture déposée sans paiement : enregistrer sa ventilation crée l'achat
  await ouvrirOnglet(page, 'Justificatifs');
  await deposer(
    page.getByTestId('depot-justificatifs'),
    'facture-essai.pdf',
    'application/pdf',
    pdf([
      'FOURNITURES EXEMPLE',
      'Facture n° FX-7',
      `Date : ${aujourdhuiFr()}`,
      'Total HT 100,00 €',
      'TVA 20 % 20,00 €',
      'Total TTC 120,00 €',
    ]),
  );
  const piece = page.getByTestId('liste-pieces').locator('tr', { hasText: 'facture-essai.pdf' });
  await expect(piece).toContainText('120,00 €', { timeout: 60_000 });
  await piece.getByRole('link', { name: 'facture-essai.pdf' }).click();
  await expect(page.getByTestId('page-pdf')).toHaveAttribute('data-dessinee', 'oui');
  const V = page.getByTestId('ventilation');
  await choisirCompte(page, V.getByRole('combobox', { name: 'Compte de la ligne 1' }), '6063');
  await V.getByRole('button', { name: 'Enregistrer la ventilation' }).click();
  await dit(page, 'Achat créé avec sa facture');
  await ouvrirOnglet(page, 'Achats et imports');
  const achat = page.getByTestId('liste-achats').locator('tbody tr').first();
  await expect(achat).toContainText('100,00 €');
  await expect(achat.getByRole('combobox')).toHaveValue(/^6063 /);
  await ouvrirPage(page, 'Achats et imports', 'Fournisseurs');
  await expect(page.getByTestId('liste-fournisseurs')).toContainText('120,00 €');

  // une règle : elle propose son compte dans Transactions
  await ouvrirOnglet(page, 'Banque');
  await ouvrirPage(page, 'Banque', 'Règles');
  await page.getByLabel('Mot du libellé bancaire').fill('papeterie');
  await choisirCompte(page, page.getByRole('combobox', { name: 'Compte à proposer' }), '6064');
  await page.getByRole('button', { name: 'Ajouter la règle' }).click();
  await dit(page, 'Règle enregistrée');
  await ouvrirPage(page, 'Banque', 'Transactions');
  await deposer(
    page.getByTestId('import-banque'),
    'releve.csv',
    'text/csv',
    releve([
      ['CB PAPETERIE ESSAI', '-60,00'],
      ['REMISE CB TERMINAL', '117,00'],
    ]),
  );
  await dit(page, /2 lignes? ajoutées?/);
  const papeterie = page.getByTestId('liste-banque').locator('tr', { hasText: 'PAPETERIE' });
  await expect(papeterie).toContainText('ta règle');
  await expect(papeterie).toContainText('Correspondance');
  await papeterie.getByRole('button', { name: 'OK' }).click();
  await expect(papeterie).toContainText('Rapproché');

  // un encaissement net de commission : 120,00 € de vente TTC, 3,00 € de frais
  const remise = page.getByTestId('liste-banque').locator('tr', { hasText: 'REMISE CB' });
  await remise.getByRole('button', { name: 'Ventiler' }).click();
  const fenetre = page.getByRole('dialog');
  await choisirCompte(page, fenetre.getByRole('combobox', { name: 'Compte de la ligne 1' }), '707');
  await fenetre.getByLabel('Montant HT').fill('100');
  await fenetre.getByLabel('TVA', { exact: true }).fill('20');
  await fenetre.getByRole('button', { name: 'Ajouter une ligne' }).click();
  await expect(fenetre.getByLabel('Montant HT').nth(1)).toHaveValue('-3,00');
  // à la souris cette fois : la liste se laisse cliquer par-dessus la fenêtre
  await fenetre.getByRole('combobox', { name: 'Compte de la ligne 2' }).fill('627');
  await page.getByRole('option', { name: /627/ }).first().click();
  await expect(fenetre.getByTestId('ecritures')).toContainText('117,00 €');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer la ventilation' }).click();
  await dit(page, 'Ventilation enregistrée');
  await page.keyboard.press('Escape');
  await expect(remise).toContainText('Ventilé sur 2 comptes');
  await expect(remise).toContainText('20,00 €');

  // la TVA du mois : 20 € collectés, 20 € déduits
  await ouvrirOnglet(page, 'Accueil');
  await afficherMontants(page);
  await expect(page.getByTestId('tva-montant')).toHaveText('0,00 €');
});
