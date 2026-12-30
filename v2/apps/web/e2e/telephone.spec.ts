import { ongletsDuCompte } from '../src/lib/types';
import {
  connecter,
  creerFacture,
  debordement,
  deposer,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  releve,
  test,
} from './outils/parcours';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('sur téléphone : les douze onglets s’utilisent sans rien qui dépasse', async ({ page }) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Téléphone');

  // quelques données, saisies au téléphone
  await ouvrirOnglet(page, 'Ventes');
  await creerFacture(page, {
    client: 'Menuiserie Exemple avec un nom vraiment très long pour un petit écran',
    designation: 'Pose de parquet',
    quantite: '2',
    prix: '150,50',
  });
  await ouvrirOnglet(page, 'Banque');
  await deposer(
    page.getByTestId('import-banque'),
    'releve.csv',
    'text/csv',
    releve([
      ['PRLV LOYER BUREAU SCI EXEMPLE AVEC UN LIBELLE TRES LONG', '-800,00'],
      ['CB FOURNITURES DE BUREAU', '-45,90'],
    ]),
  );
  await dit(page, /2 lignes? ajoutées?/);

  for (const [, nom] of ongletsDuCompte(null, 'superadmin', 'plus')) {
    await ouvrirOnglet(page, nom);
    await expect(page.getByRole('main')).not.toBeEmpty();
    expect(await debordement(page), `l'onglet ${nom} dépasse en largeur`).toBe(0);
  }

  // les pages de Société, menu compris
  for (const nom of ['Comptes bancaires', 'Connexions', 'Paie', 'Facturation']) {
    await ouvrirPage(page, 'Société', nom);
    expect(await debordement(page), `la page ${nom} dépasse en largeur`).toBe(0);
  }

  // une liste devient une suite de fiches : chaque valeur garde son titre
  await ouvrirOnglet(page, 'Ventes');
  const premiere = page.getByTestId('liste-factures').locator('tbody tr').first();
  await expect(premiere.locator('td[data-l="TTC"]')).toContainText('361,20 €');
  await expect(premiere.locator('td').first()).toBeVisible();

  // une fenêtre de saisie tient aussi dans l'écran
  await page.getByRole('button', { name: 'Nouvelle facture' }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('button', { name: 'Créer la facture' })).toBeVisible();
  expect(await debordement(page)).toBe(0);
  const cadre = await fenetre.boundingBox();
  expect(cadre?.width ?? 999).toBeLessThanOrEqual(390);
});
