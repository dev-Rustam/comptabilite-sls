import {
  aujourdhuiFr,
  connecter,
  creerFacture,
  deposer,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  pdf,
  releve,
  test,
} from './outils/parcours';

const RELEVE = [
  ['CB GARAGE DU CENTRE', '-120,00'],
  ['VIR BOULANGERIE ESSAI FACTURE', '96,00'],
  ['PRLV LOYER BUREAU SCI EXEMPLE', '-800,00'],
  ['CB AMAZON FOURNITURES', '-45,90'],
] as const;

test('banque et justificatifs : import sans doublon, encaissement retrouvé, classement, facture lue et rattachée', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Banque');

  // une facture de 96,00 € TTC attend son paiement
  await ouvrirOnglet(page, 'Ventes');
  await creerFacture(page, { client: 'Boulangerie Essai', designation: 'Étagères', prix: '80' });

  // import du relevé : quatre lignes ; une seconde fois, rien n'est ajouté
  await ouvrirOnglet(page, 'Banque');
  const champ = page.getByTestId('import-banque');
  await deposer(champ, 'releve.csv', 'text/csv', releve(RELEVE));
  await dit(page, /4 lignes? ajoutées?/);
  const banque = page.getByTestId('liste-banque').locator('tbody tr');
  await expect(banque).toHaveCount(4);
  await deposer(champ, 'releve.csv', 'text/csv', releve(RELEVE));
  await dit(page, /4 déjà présentes/);
  await expect(banque).toHaveCount(4);

  // le virement du client est rapproché tout seul de sa facture
  await ouvrirOnglet(page, 'Ventes');
  await expect(
    page.getByTestId('liste-factures').locator('tbody tr', { hasText: 'Boulangerie Essai' }),
  ).toContainText('Payée ' + aujourdhuiFr());

  // le classement se fait dans Justificatifs, avec la recherche dans tout le plan comptable
  await ouvrirOnglet(page, 'Banque');
  await page.getByRole('link', { name: 'Classer dans Justificatifs' }).click();
  await expect(page).toHaveURL(/\/justificatifs$/);
  const classement = page.getByTestId('liste-classement');
  const amazon = classement.locator('tr', { hasText: 'AMAZON' });
  const compte = amazon.getByRole('combobox');
  await compte.fill('fournitures bureau');
  const trouves = page.getByRole('listbox').getByRole('option');
  await expect(trouves.first()).toBeVisible();
  await compte.fill('6064');
  await expect(trouves.first()).toContainText('6064');
  await compte.press('ArrowDown');
  await compte.press('Enter');
  await expect(amazon.getByRole('button', { name: 'Changer' })).toBeVisible();
  await expect(amazon).toContainText('6064');

  // dépôt d'une facture d'achat : elle est lue par le serveur et rattachée au paiement par carte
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
  const piece = page.getByTestId('liste-pieces').locator('tr', { hasText: 'facture-garage.pdf' });
  await expect(piece).toBeVisible({ timeout: 60_000 });
  await expect(piece).toContainText('120,00 €');
  await expect(piece).toContainText('20,00 €');
  await expect(piece).toContainText('GARAGE DU CENTRE');
  await expect(piece).toContainText('n° FA-118');
  await expect(piece).toContainText('lu par');
  // le paiement retrouvé par le montant, la date et le nom du fournisseur
  await expect(piece).toContainText(`${aujourdhuiFr()} · CB GARAGE DU CENTRE`);

  // la facture lue devient un achat en un clic
  await piece.getByRole('button', { name: "Créer l'achat" }).click();
  await dit(page, /Achat créé/);
  await ouvrirOnglet(page, 'Achats et imports');
  const achat = page.getByTestId('liste-achats').locator('tbody tr').first();
  await expect(achat).toContainText('GARAGE DU CENTRE');
  await expect(achat).toContainText('100,00 €');
  await expect(achat).toContainText('20,00 €');
  await expect(achat).toContainText('facture-garage.pdf');
});
