import { readFile } from 'node:fs/promises';
import { UBL_COMPLETE } from '../../../packages/engine/test/factures-completes';
import { ubl } from '../../../packages/engine/test/v1/factures-xml';
import {
  annee,
  connecter,
  debordement,
  deposer,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  test,
} from './outils/parcours';

// la facture est datée de mars de l'année en cours
const facture = (numero: string): string =>
  UBL_COMPLETE.replace(/>2026-/g, `>${annee()}-`).replaceAll('FA-2026-118', numero);

test('une facture électronique XML se lit à côté de sa ventilation, en PDF, et l’original se télécharge', async ({
  page,
}) => {
  const CAPTURES = process.env.CAPTURES;
  const capture = async (nom: string): Promise<void> => {
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/${nom}.png`, fullPage: true });
  };
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Facture Électronique');
  await ouvrirOnglet(page, 'Justificatifs');
  const recue = facture('FA-118');
  await deposer(
    page.getByTestId('depot-justificatifs'),
    'facture-dupre.xml',
    'text/xml',
    Buffer.from(recue),
  );
  // elle se voit sur l'année entière
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  const ligne = page.getByTestId('liste-pieces').locator('tbody tr');
  await expect(ligne).toContainText(/296,00\s€/, { timeout: 30_000 });
  await ligne.getByRole('link', { name: 'facture-dupre.xml' }).click();

  // la page du document : la facture dessinée d'un côté, la ventilation de l'autre
  const vue = page.getByTestId('visionneuse');
  await expect(vue.getByTestId('page-pdf').first()).toHaveAttribute('data-dessinee', 'oui');
  await expect(vue).toContainText('Facture électronique, affichée en version lisible');
  await expect(vue).not.toContainText('<cbc:');
  await expect(page.getByRole('heading', { name: 'Ventilation' })).toBeVisible();

  await capture('justificatif');

  // le PDF s'enregistre, et le fichier reçu reste disponible à l'identique
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    vue.getByRole('button', { name: 'Télécharger le document' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toBe('facture-dupre.pdf');
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe('%PDF-');
  const [xml] = await Promise.all([
    page.waitForEvent('download'),
    vue.getByRole('link', { name: /fichier d'origine \(XML\)/ }).click(),
  ]);
  expect(xml.suggestedFilename()).toBe('facture-dupre.xml');
  expect(await readFile(await xml.path(), 'utf8')).toBe(recue);

  // sur téléphone aussi, sans rien qui dépasse
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(vue.getByTestId('page-pdf').first()).toBeVisible();
  expect(await debordement(page)).toBeLessThanOrEqual(0);
  await capture('justificatif-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });

  // une facture de vente reçue en XML s'ouvre de la même façon
  await ouvrirOnglet(page, 'Ventes');
  await deposer(
    page.getByTestId('import-ventes'),
    'vente-dupre.xml',
    'text/xml',
    Buffer.from(facture('FA-119')),
  );
  const vente = page.getByTestId('liste-factures').locator('tbody tr');
  await expect(vente).toContainText('FA-119', { timeout: 30_000 });
  await vente.getByRole('link', { name: 'FA-119' }).click();
  await expect(vue.getByTestId('page-pdf').first()).toHaveAttribute('data-dessinee', 'oui');
  await expect(vue).toContainText('Facture électronique, affichée en version lisible');
  await capture('vente');
});

test('une facture reçue en dollars demande ses montants en euros', async ({ page }) => {
  const CAPTURES = process.env.CAPTURES;
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Facture En Dollars');
  await ouvrirOnglet(page, 'Justificatifs');
  await deposer(
    page.getByTestId('depot-justificatifs'),
    'facture-dollars.xml',
    'text/xml',
    Buffer.from(
      ubl({
        numero: 'USD-1',
        type: '380',
        date: `${annee()}-03-12`,
        vendeur: 'Outillage Inventé Inc.',
        ht: '1000.00',
        tva: '200.00',
        ttc: '1200.00',
        devise: 'USD',
      }),
    ),
  );
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  const ligne = page.getByTestId('liste-pieces').locator('tbody tr');
  await expect(ligne).toContainText(
    /Facture en USD \(1\s200,00\sUSD TTC\) : tape HT, TVA et TTC en euros/,
    { timeout: 30_000 },
  );
  if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/dollars.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBeLessThanOrEqual(0);
  if (CAPTURES)
    await page.screenshot({ path: `${CAPTURES}/dollars-telephone.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  await ligne.getByRole('button', { name: 'Taper le montant' }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('textbox', { name: 'TTC', exact: true })).toHaveValue('');
  await fenetre.getByRole('textbox', { name: 'HT', exact: true }).fill('920');
  await fenetre.getByRole('textbox', { name: 'TVA', exact: true }).fill('184');
  await fenetre.getByRole('textbox', { name: 'TTC', exact: true }).fill('1104');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(ligne).toContainText(/1\s104,00\s€/);
  await expect(ligne).not.toContainText('USD (');
});
