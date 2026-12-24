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
  refus,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

// société, associés et montants inventés
test('deux associés : l’un apporte de l’argent, l’autre une camionnette', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const an = annee();
  await connecter(page);
  const id = await nouvelleSociete(page, 'Moitié Moitié');
  await appeler(page, `/api/compta/societes/${id}/donnees/banque/b1`, {
    methode: 'PUT',
    corps: {
      date: `${an}-01-05`,
      libelle: 'VIREMENT RECU',
      montant: 5000,
      lien: { type: 'other', id: 'perso' },
    },
  });
  await page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(page);
  // celle du dessus, quand une fenêtre en ouvre une autre
  const fenetre = page.getByRole('dialog').last();

  await page.getByTestId('point-capital').getByRole('button', { name: 'Compléter' }).click();
  await fenetre.getByLabel(/^Forme de la société/).fill('SARL');
  await fenetre.getByLabel(/^Capital social/).fill('10000');
  await fenetre.getByLabel(/^Nombre total/).fill('500');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Capital et exercice enregistrés');

  // 1. dans la liste des associés : la moitié des parts, apportée en argent d'un clic
  await page.getByRole('main').getByRole('button', { name: 'Ajouter un associé' }).click();
  await fenetre.getByLabel('Nom de naissance').fill('EXEMPLE');
  await fenetre.getByLabel('Prénom').fill('Jean');
  await fenetre.getByLabel('Nombre de parts').fill('250');
  await expect(fenetre.getByTestId('apports-controle')).toContainText(/valent 5.000,00/);
  await fenetre.getByRole('button', { name: /^Mettre 5.000,00.€ en argent$/ }).click();
  await expect(fenetre.getByLabel(/^Argent apporté/)).toHaveValue('5000');
  await expect(fenetre.getByTestId('apports-controle')).toContainText("C'est bien la valeur");
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Associé ajouté');
  await expect(page.getByTestId('liste-associes')).toContainText(/il reste 5.000,00.€ à répartir/);

  // 2. dans « Taper les montants » : l'autre associé apporte un bien
  await page.getByRole('button', { name: 'Taper les montants' }).click();
  await expect(fenetre.getByTestId('depart-apports')).toContainText('Jean EXEMPLE');
  await fenetre.getByRole('button', { name: 'Ajouter un associé' }).click();
  await expect(fenetre.getByRole('heading', { name: 'Ajouter un associé' })).toBeVisible();
  await fenetre.getByLabel('Nom de naissance').fill('EXEMPLE');
  await fenetre.getByLabel('Prénom').fill('Marie');
  await fenetre.getByLabel('Nombre de parts').fill('250');
  await fenetre.getByRole('button', { name: 'Ajouter un bien' }).click();
  const bien = fenetre.getByRole('group', { name: 'Bien 1' });
  await bien.getByLabel('Bien apporté').fill('Camionnette');
  await bien.getByLabel('Catégorie').selectOption({ label: 'Matériel de transport' });
  // sans valeur ni date, l'enregistrement est refusé avec une explication
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, /Camionnette : tape sa valeur/);
  await bien.getByLabel(/^Valeur/).fill('5000');
  await bien.getByLabel("Date de l'apport").fill(`${an}-01-02`);
  await expect(fenetre.getByTestId('apports-controle')).toContainText("C'est bien la valeur");
  await capture(page, '1-associe');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Associé ajouté');
  // la fenêtre du bilan est restée ouverte, et le tableau suit
  await expect(fenetre.getByRole('heading', { name: 'Bilan de départ' })).toBeVisible();
  await expect(fenetre.getByTestId('depart-apports')).toContainText(/Camionnette \(5.000,00/);
  await expect(fenetre.getByTestId('depart-apports-controle')).toContainText('Ça tombe juste');
  await expect(fenetre).toContainText('ils se rangent tout seuls');
  await capture(page, '2-montants');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();

  // 3. société créée cette année : seul l'argent est cherché en banque
  await page.getByRole('button', { name: "Ma société vient d'être créée" }).click();
  await expect(fenetre.getByTestId('nouvelle-apports')).toContainText(/5.000,00.€ de biens/);
  await expect(fenetre.getByTestId('versement-capital')).toContainText('05/01/' + an);
  await capture(page, '3-nouvelle');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Bilan de départ enregistré');
  await expect(page.getByTestId('point-depart')).toContainText(
    /5.000,00.€ en argent et 5.000,00.€ de biens/,
  );
  await expect(page.getByTestId('point-depart')).toHaveAttribute('data-rempli', 'true');
  await expect(page.getByTestId('point-bilan')).toHaveAttribute('data-rempli', 'true');
  await capture(page, '4-page');

  // les biens ont leur ligne, déjà comptée
  await page.getByRole('button', { name: 'Taper les montants' }).click();
  await expect(fenetre.getByTestId('depart-biens')).toContainText(/5.000,00/);
  await expect(fenetre.getByLabel(/^Capital pas encore versé/)).toHaveValue('5000,00');
  await expect(fenetre.getByTestId('controle-depart')).toContainText('Ça tombe juste');
  await capture(page, '5-montants-nouvelle');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();

  // 4. la camionnette est dans les immobilisations, et s'amortit
  await ouvrirOnglet(page, 'Comptabilité');
  const immos = page.getByTestId('immobilisations');
  await expect(immos).toContainText('apporté par Marie EXEMPLE');
  await expect(immos).toContainText('5 ans linéaire');
  await immos.getByRole('button', { name: 'Modifier' }).click();
  await expect(fenetre.getByLabel(/^Apporté par un associé/)).toHaveValue('a2');
  await expect(fenetre.getByLabel("Valeur d'apport")).toHaveValue('5000');
  await expect(fenetre.getByText('Achat à comptabiliser ici')).toHaveCount(0);
  await capture(page, '6-immobilisation');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByTestId('etat-bilan')).toContainText('équilibré');

  // 5. sur un téléphone : rien ne dépasse
  const mobile = await autreNavigateur(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  await connecter(mobile.page);
  await mobile.page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(mobile.page);
  expect(await debordement(mobile.page)).toBe(0);
  await capture(mobile.page, '7-telephone');
  const petite = mobile.page.getByRole('dialog').last();
  await mobile.page.getByRole('button', { name: 'Taper les montants' }).click();
  await expect(petite.getByTestId('depart-biens')).toBeVisible();
  expect(await debordement(mobile.page)).toBe(0);
  await petite.getByTestId('depart-apports').scrollIntoViewIfNeeded();
  if (CAPTURES)
    await mobile.page.screenshot({ path: path.join(CAPTURES, '8-telephone-montants.png') });
  await petite
    .getByTestId('depart-apports')
    .getByRole('row', { name: /Marie/ })
    .getByRole('button', { name: 'Modifier' })
    .click();
  await expect(petite.getByLabel('Bien apporté')).toHaveValue('Camionnette');
  await petite.getByTestId('apports').scrollIntoViewIfNeeded();
  expect(await debordement(mobile.page)).toBe(0);
  if (CAPTURES)
    await mobile.page.screenshot({ path: path.join(CAPTURES, '9-telephone-associe.png') });
  expect(mobile.erreurs).toEqual([]);
  await mobile.contexte.close();

  // 6. elle n'était pas à apporter : retirée, elle quitte aussi les immobilisations
  await ouvrirOnglet(page, 'Société');
  await ouvrirPage(page, 'Société', 'Bilan et liasse');
  await page
    .getByTestId('liste-associes')
    .getByRole('row', { name: /Marie/ })
    .getByRole('button', { name: 'Modifier' })
    .click();
  await fenetre.getByRole('button', { name: 'Retirer ce bien' }).click();
  await expect(fenetre.getByLabel(/^Supprimer aussi Camionnette/)).toBeChecked();
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Associé enregistré');
  await expect(refus(page)).toHaveCount(0);
  await expect(page.getByTestId('point-depart')).toContainText('seulement le capital');
  await page
    .getByTestId('liste-associes')
    .getByRole('button', { name: /en argent$/ })
    .click();
  await dit(page, 'Apports en argent enregistrés');
  await expect(page.getByTestId('liste-associes-controle')).toContainText('Ça tombe juste');
  await ouvrirOnglet(page, 'Comptabilité');
  await expect(page.getByText('Aucune immobilisation')).toBeVisible();
});
