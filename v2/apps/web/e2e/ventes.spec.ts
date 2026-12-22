import {
  annee,
  aujourdhuiFr,
  connecter,
  creerFacture,
  dit,
  estPdf,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  telecharger,
  test,
} from './outils/parcours';

test('ventes : factures, recherche et tri, PDF, paiement, devis transformé en facture', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Ventes');
  await ouvrirOnglet(page, 'Ventes');
  const factures = page.getByTestId('liste-factures');
  const lignes = factures.locator('tbody tr');

  // une facture de deux lignes de parquet : les totaux se calculent pendant la saisie
  await page.getByRole('button', { name: 'Nouvelle facture' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByPlaceholder('nom du client').fill('Menuiserie Exemple');
  await fenetre.getByLabel('Désignation').fill('Pose de parquet');
  await fenetre.getByLabel('Qté').fill('2');
  await fenetre.getByLabel('Prix unit. HT').fill('150,50');
  const totaux = fenetre.getByTestId('totaux-vente');
  await expect(totaux).toContainText('301,00 €');
  await expect(totaux).toContainText('60,20 €');
  await expect(totaux).toContainText('361,20 €');
  await fenetre.getByRole('button', { name: 'Créer la facture' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(lignes).toHaveCount(1);
  const premiere = lignes.filter({ hasText: 'Menuiserie Exemple' });
  await expect(premiere).toContainText(`F-${annee()}-0001`);
  await expect(premiere).toContainText(aujourdhuiFr());
  await expect(premiere).toContainText('361,20 €');

  // une seconde : la numérotation suit, et les outils de liste apparaissent
  await creerFacture(page, { client: 'Boulangerie Essai', designation: 'Étagères', prix: '80' });
  await expect(lignes).toHaveCount(2);
  await expect(lignes.filter({ hasText: 'Boulangerie Essai' })).toContainText(`F-${annee()}-0002`);
  const compteur = page.getByTestId('compteur-factures');
  await expect(compteur).toHaveText('2 lignes');

  // recherche sans accents ni majuscules
  const recherche = page.getByRole('searchbox', { name: 'Rechercher dans la liste' });
  await recherche.fill('BOULANGERIE');
  await expect(compteur).toHaveText('1 sur 2 lignes');
  await expect(lignes.filter({ visible: true })).toHaveText([/Boulangerie Essai/]);
  await page.getByRole('button', { name: 'Effacer' }).click();

  // filtre par montant, sur la colonne choisie
  await page.getByRole('combobox', { name: 'Colonne du montant' }).selectOption({ label: 'TTC' });
  await page.getByLabel('Montant minimum').fill('200');
  await expect(compteur).toHaveText('1 sur 2 lignes');
  await expect(lignes.filter({ visible: true })).toHaveText([/Menuiserie Exemple/]);
  await page.getByRole('button', { name: 'Effacer' }).click();
  await expect(compteur).toHaveText('2 lignes');

  // tri en cliquant sur le titre de la colonne (un montant : le plus grand d'abord), puis dans l'autre sens
  await factures.getByRole('columnheader', { name: 'TTC' }).click();
  await expect(factures.getByRole('columnheader', { name: /TTC/ })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(lignes).toHaveText([/Menuiserie Exemple/, /Boulangerie Essai/]);
  await factures.getByRole('columnheader', { name: /TTC/ }).click();
  await expect(factures.getByRole('columnheader', { name: /TTC/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(lignes).toHaveText([/Boulangerie Essai/, /Menuiserie Exemple/]);
  // un texte : dans l'ordre alphabétique d'abord
  await factures.getByRole('columnheader', { name: 'Client' }).click();
  await expect(factures.getByRole('columnheader', { name: /Client/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(lignes).toHaveText([/Boulangerie Essai/, /Menuiserie Exemple/]);

  // la facture en PDF
  const fichier = await telecharger(page, () =>
    premiere.getByRole('button', { name: 'PDF' }).click(),
  );
  expect(fichier.nom).toContain(`F-${annee()}-0001`);
  expect(fichier.nom).toMatch(/\.pdf$/);
  expect(estPdf(fichier.octets)).toBe(true);

  // payée aujourd'hui
  await premiere.getByRole('button', { name: 'Payée' }).click();
  await expect(premiere).toContainText('Payée ' + aujourdhuiFr());

  // les clients sont enregistrés tout seuls
  const parties = page.getByRole('group', { name: 'Ventes', exact: true });
  await parties.getByRole('button', { name: 'Clients' }).click();
  await expect(page.getByTestId('liste-clients').locator('tbody tr')).toHaveCount(2);
  await expect(page.getByTestId('liste-clients')).toContainText('Menuiserie Exemple');

  // un devis, transformé en facture d'un clic
  await parties.getByRole('button', { name: 'Devis', exact: true }).click();
  await page.getByRole('button', { name: 'Nouveau devis' }).click();
  const devis = page.getByRole('dialog');
  await devis.getByLabel('Choisir un client déjà enregistré').selectOption('Menuiserie Exemple');
  await devis.getByLabel('Désignation').fill('Escalier sur mesure');
  await devis.getByLabel('Prix unit. HT').fill('1200');
  await devis.getByRole('button', { name: 'Créer le devis' }).click();
  await expect(devis).toHaveCount(0);
  const ligneDevis = page.getByTestId('liste-devis').locator('tbody tr').first();
  await expect(ligneDevis).toContainText(`D-${annee()}-0001`);
  await expect(ligneDevis).toContainText('1 440,00 €');
  await ligneDevis.getByRole('button', { name: 'Facturer' }).click();
  await dit(page, `Facture F-${annee()}-0003 créée à partir du devis D-${annee()}-0001`);
  await expect(ligneDevis).toContainText(`Facturé F-${annee()}-0003`);
  await parties.getByRole('button', { name: 'Factures' }).click();
  await expect(lignes).toHaveCount(3);
  await expect(lignes.filter({ hasText: `F-${annee()}-0003` })).toContainText('1 440,00 €');
});
