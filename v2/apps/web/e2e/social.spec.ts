import {
  aujourdhui,
  connecter,
  dit,
  estPdf,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  telecharger,
  test,
} from './outils/parcours';

test('paie : 24 heures à 12,31 € donnent un net de 233,03 €, comme en v1', async ({ page }) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Paie');
  await ouvrirOnglet(page, 'Social');
  await expect(page.getByTestId('taux-info')).toContainText('SMIC 12,31 €');

  // la fiche de la salariée : 24 heures par mois au SMIC, prévoyance du commerce de gros
  await page.getByRole('button', { name: 'Nouveau salarié' }).click();
  const fiche = page.getByRole('dialog');
  await fiche.getByLabel('Nom et prénom').fill('Dupont Marie');
  await fiche.getByLabel('Emploi').fill('Vendeuse');
  await fiche.getByLabel("Date d'entrée").fill('2024-01-08');
  await fiche.getByLabel('Type de contrat').selectOption('CDI à temps partiel');
  await fiche.getByLabel('Salaire de base mensuel brut (€)').fill('295,44');
  await fiche.getByLabel('Heures par mois').fill('24');
  await fiche.getByLabel('Prévoyance part salarié (% du brut)').fill('0,248');
  await fiche.getByLabel('Prévoyance part employeur (% du brut)').fill('0,372');
  await fiche.getByRole('button', { name: /Créer|Enregistrer/ }).click();
  await dit(page, 'Salarié créé');
  const salaries = page.getByTestId('liste-salaries');
  await expect(salaries.locator('tbody tr', { hasText: 'Dupont Marie' })).toBeVisible();

  // le bulletin du mois : l'aperçu donne les montants avant d'enregistrer
  const mois = aujourdhui().slice(0, 7);
  await salaries.getByRole('button', { name: 'Faire le bulletin' }).click();
  const bulletin = page.getByRole('dialog');
  await expect(bulletin.getByRole('heading').first()).toHaveText('Bulletin de paie · Dupont Marie');
  await bulletin.getByLabel('Mois').fill(mois);
  const apercu = bulletin.getByTestId('apercu-bulletin');
  const ligne = (titre: string | RegExp) => apercu.locator('tr', { hasText: titre });
  await expect(ligne('Salaire brut')).toContainText('295,44 €');
  await expect(ligne('Net à payer avant impôt')).toContainText('233,03 €');
  await expect(ligne('Net payé au salarié')).toContainText('233,03 €');
  await expect(ligne('Coût employeur')).toContainText('300,32 €');

  const fichier = await telecharger(page, () =>
    bulletin.getByRole('button', { name: 'Enregistrer et télécharger le bulletin' }).click(),
  );
  expect(fichier.nom).toBe(`Bulletin Dupont Marie ${mois}.pdf`);
  expect(estPdf(fichier.octets)).toBe(true);
  await dit(page, 'Bulletin enregistré dans la paie');

  // le bulletin est dans la paie du mois, avec le même net
  const paie = page.getByTestId('liste-paie').locator('tbody tr', { hasText: 'Dupont Marie' });
  await expect(paie).toHaveCount(1);
  await expect(paie).toContainText('295,44 €');
  await expect(paie).toContainText('233,03 €');

  // le même mois une seconde fois : il faut confirmer, et il n'y a toujours qu'un bulletin
  await salaries.getByRole('button', { name: 'Faire le bulletin' }).click();
  await bulletin.getByLabel('Mois').fill(mois);
  await bulletin.getByRole('button', { name: 'Enregistrer et télécharger le bulletin' }).click();
  const remplacer = bulletin.getByRole('button', { name: /remplacer/ });
  await expect(remplacer).toBeVisible();
  await telecharger(page, () => remplacer.click());
  await expect(paie).toHaveCount(1);

  // le registre unique du personnel
  await page
    .getByRole('group', { name: 'Partie de Social' })
    .getByRole('button', { name: 'Registre du personnel' })
    .click();
  const registre = page.getByTestId('liste-registre');
  await expect(registre.locator('tbody tr')).toHaveCount(1);
  await expect(registre).toContainText('Dupont Marie');
  await expect(registre).toContainText('Vendeuse');
  await expect(registre).toContainText('08/01/2024');
});
