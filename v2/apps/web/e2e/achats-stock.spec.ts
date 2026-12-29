import {
  afficherMontants,
  annee,
  aujourdhui,
  connecter,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  silence,
  telecharger,
  test,
} from './outils/parcours';

test('import hors UE et stock : TVA autoliquidée, droits de douane dans le coût moyen, marge', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Achats');

  // un produit, avec un stock de départ : 10 pièces à 9,00 €
  await ouvrirOnglet(page, 'Stock');
  await page.getByRole('button', { name: 'Nouveau produit' }).click();
  const fiche = page.getByRole('dialog');
  await fiche.getByLabel('Nom', { exact: true }).fill('Vanne essai DN50');
  await fiche.getByLabel('Référence').fill('VAN-50');
  await fiche.getByLabel('Prix de vente HT (€)').fill('30');
  await fiche.getByLabel('Alerte quand le stock descend à').fill('20');
  await fiche.getByLabel('Stock de départ (quantité)').fill('10');
  await fiche.getByLabel('Coût unitaire du stock de départ (€)').fill('9');
  await fiche.getByRole('button', { name: 'Créer' }).click();
  await dit(page, 'Produit créé');

  // un import : 1 000,00 € de marchandises, 100,00 € de droits de douane, 100 pièces reçues
  await ouvrirOnglet(page, 'Achats et imports');
  await page.getByRole('button', { name: 'Nouvel achat' }).click();
  const achat = page.getByRole('dialog');
  await achat
    .getByRole('group', { name: "Type d'achat" })
    .getByRole('button', { name: 'Import Chine' })
    .click();
  await achat.getByLabel('Date', { exact: true }).fill(aujourdhui());
  await achat.getByLabel('Fournisseur', { exact: true }).fill('Usine Exemple Ltd');
  await achat.getByLabel('Description').fill('100 vannes, conteneur essai');
  await achat.getByLabel('Montant facture fournisseur (€ HT)').fill('1000');
  await achat.getByLabel('Droits de douane payés (€)').fill('100');
  // la TVA à 20 % est proposée d'après la base du relevé de douane
  await achat.getByLabel("Base TVA à l'import (relevé douane)").fill('1100');
  await expect(achat.getByLabel('TVA autoliquidée (20 %)')).toHaveValue('220.00');
  await achat.getByRole('button', { name: 'Ajouter un produit reçu' }).click();
  await achat.getByLabel('Produit').selectOption({ label: 'Vanne essai DN50' });
  await achat.getByLabel('Qté').fill('100');
  await silence(page);
  await achat.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await dit(page, 'Achat ajouté');
  const ligne = page.getByTestId('liste-achats').locator('tbody tr').first();
  await expect(ligne).toContainText('Import Chine');
  await expect(ligne).toContainText('Usine Exemple Ltd');
  await expect(ligne).toContainText('1 000,00 €');
  await expect(ligne).toContainText('100,00 €');
  await expect(ligne).toContainText('220,00 €');
  await expect(ligne).toContainText('Manquant');

  // le coût moyen compte les droits de douane : (10 × 9 + 1 000 + 100) / 110 = 10,82 €
  await ouvrirOnglet(page, 'Stock');
  const produit = page.getByTestId('liste-stock').locator('tbody tr', { hasText: 'VAN-50' });
  await expect(produit.locator('td').nth(1)).toHaveText('110');
  await expect(produit.locator('td').nth(2)).toHaveText('10,82 €');
  await expect(produit.locator('td').nth(3)).toHaveText('1 190,00 €');

  // une vente de 95 pièces : taper le nom du produit remplit le prix et sort le stock
  await ouvrirOnglet(page, 'Ventes');
  await page.getByRole('button', { name: 'Nouvelle facture' }).click();
  const facture = page.getByRole('dialog');
  await facture.getByPlaceholder('nom du client').fill('Plomberie Exemple');
  await facture.getByLabel('Désignation').fill('Vanne essai DN50');
  await expect(facture.getByLabel('Prix unit. HT')).toHaveValue('30');
  await facture.getByLabel('Qté').fill('95');
  await expect(facture.getByTestId('totaux-vente')).toContainText('2 850,00 €');
  await facture.getByRole('button', { name: 'Créer la facture' }).click();
  await expect(facture).toHaveCount(0);

  // stock : il reste 15 pièces (à recommander), marge = 2 850 − 95 × 10,8182 = 1 822,27 €
  await ouvrirOnglet(page, 'Stock');
  await expect(produit.locator('td').nth(1)).toHaveText('15 · à recommander');
  await expect(produit.locator('td').nth(3)).toHaveText('162,27 €');
  await expect(produit.locator('td').nth(5)).toHaveText('95');
  await expect(produit.locator('td').nth(6)).toHaveText('1 822,27 €');
  await expect(produit.locator('td').nth(7)).toHaveText('64 %');
  const stock = page.getByRole('region', { name: 'Stock' });
  await expect(stock).toContainText('Marge sur produits vendus');
  await expect(stock).toContainText('Produits à recommander');

  // TVA : 570,00 € collectés ; l'import est dû et déduit en même temps, donc rien à payer dessus
  await ouvrirOnglet(page, 'Accueil');
  await afficherMontants(page);
  await expect(page.getByTestId('tva-montant')).toHaveText('570,00 €');
  await expect(page.getByRole('region', { name: 'Accueil' })).toContainText(
    'Import autoliquidé : 220,00 € dû et déduit',
  );
  await ouvrirOnglet(page, 'TVA');
  await expect(page.getByTestId('tableau-tva')).toContainText('220,00 €');

  // le journal : l'import autoliquidé passe par les comptes 44566 et 4452, les droits par la douane
  await ouvrirOnglet(page, 'Comptabilité');
  const choix = page.getByTestId('telecharger');
  await choix.getByRole('combobox', { name: 'Document' }).selectOption('fec');
  const fec = await telecharger(page, () =>
    choix.getByRole('button', { name: 'Télécharger' }).click(),
  );
  expect(fec.nom).toBe(`000000000FEC${annee()}1231.txt`);
  const ecritures = fec.octets
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(1)
    .map((l) => l.split('\t'));
  const montant = (texte: string | undefined): number => Number((texte ?? '').replace(',', '.'));
  const lignes = (compte: string) => ecritures.filter((l) => l[4] === compte);
  expect(lignes('44566').map((l) => [l[0], montant(l[11])])).toEqual([['OD', 220]]);
  expect(lignes('4452').map((l) => [l[0], montant(l[12])])).toEqual([['OD', 220]]);
  expect(
    lignes('607')
      .map((l) => montant(l[11]))
      .sort((a, b) => a - b),
  ).toEqual([100, 1000]);
  expect(lignes('44571').map((l) => montant(l[12]))).toEqual([570]);
});
