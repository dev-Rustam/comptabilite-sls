import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  annee,
  appeler,
  connecter,
  debordement,
  deposer,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  pdf,
  pret,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

const TITRES = 'Référence\tDésignation\tQuantité\tPrix unitaire\tMontant HT';

// articles, noms et montants inventés
test('les articles d’une facture importée vont dans le stock, avec la marge et l’historique', async ({
  page,
}) => {
  const an = annee();
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours Articles');
  await ouvrirOnglet(page, 'Ventes');
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });

  // une facture faite ailleurs : le logiciel propose de ranger ses articles
  await deposer(
    page.getByTestId('import-ventes'),
    'facture.pdf',
    'application/pdf',
    pdf([
      'Facture n° FV-31',
      `Date : 10/02/${an}`,
      'Menuiserie Exemple',
      TITRES,
      'SPK-80\tTête K80 pendante\t20\t12,00\t240,00',
      'VAN-50\tVanne DN 50\t2\t100,00\t200,00',
      '\tPose et essais\t1\t60,00\t60,00',
      'Total HT\t500,00 €',
      'TVA 20 %\t100,00 €',
      'Total TTC\t600,00 €',
    ]),
  );
  await dit(page, /^1 facture importée\. /);
  const carte = page.getByTestId('articles-a-verifier');
  await expect(carte).toContainText('1 facture de vente a des articles');
  await capture(page, '1-carte-ventes');
  await carte.getByRole('button', { name: 'Vérifier 1 vente' }).click();
  const fenetre = page.getByRole('dialog');
  const articles = fenetre.getByTestId('articles').getByRole('listitem');
  await expect(articles).toHaveCount(3);
  await expect(fenetre.getByTestId('total-articles')).toContainText('Le compte est bon.');
  const [spk, vanne, pose] = [articles.nth(0), articles.nth(1), articles.nth(2)];
  await expect(spk.getByLabel(/^Article/)).toHaveValue('Tête K80 pendante');
  await expect(spk.getByLabel('Qté')).toHaveValue('20');
  await expect(spk.getByRole('checkbox')).toBeChecked();
  await expect(vanne.getByLabel('Qté')).toHaveValue('2');
  await expect(vanne.getByLabel('Montant HT')).toHaveValue('200');
  await expect(pose.getByLabel("Dans le stock, c'est").locator('option:checked')).toHaveText(
    'Pas un article (pose, remise…)',
  );
  await expect(pose.getByRole('checkbox')).toHaveCount(0);
  await spk.getByLabel(/^Coût d'achat/).fill('7');
  await capture(page, '2-verifier');

  // sur téléphone aussi, sans rien qui dépasse
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBe(0);
  await capture(page, '3-verifier-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Articles vérifiés · 2 produits créés · 2 ventes notées sans toucher au stock');
  await expect(fenetre).toHaveCount(0);
  await expect(carte).toHaveCount(0);

  // la facture garde son total et montre ses articles
  await page.getByRole('link', { name: 'FV-31' }).click();
  const bloc = page.getByTestId('articles-facture');
  await expect(bloc).toContainText('Tête K80 pendante');
  await expect(bloc).toContainText('déjà vendu');
  await expect(bloc).toContainText('pas un article');
  await expect(page.getByTestId('paiement-facture')).toContainText('Total TTC600,00 €');
  await capture(page, '4-facture');

  // le stock : 20 têtes vendues, marge 240 − 20 × 7 = 100 € ; la vanne attend son coût
  await ouvrirOnglet(page, 'Stock');
  const lignes = page.getByTestId('liste-stock').locator('tbody tr');
  const cases = (nom: string) => lignes.filter({ hasText: nom }).locator('td');
  await expect(cases('SPK-80').nth(1)).toHaveText('0');
  await expect(cases('SPK-80').nth(5)).toHaveText('20');
  await expect(cases('SPK-80').nth(6)).toHaveText('100,00 €');
  await expect(cases('VAN-50').nth(5)).toHaveText('2');
  await expect(cases('VAN-50').nth(6)).toHaveText('coût à renseigner');
  await expect(page.getByRole('region', { name: 'Stock' })).toContainText(
    "1 produit sans coût d'achat, non compté",
  );
  await capture(page, '5-stock');

  // l'achat des vannes, avec sa facture : le port s'ajoute au coût, l'outillage n'entre pas
  await ouvrirOnglet(page, 'Achats et imports');
  await page.getByRole('button', { name: 'Nouvel achat' }).click();
  await page
    .getByRole('dialog')
    .getByRole('group', { name: "Type d'achat" })
    .getByRole('button', { name: 'Achat France / UE' })
    .click();
  await fenetre.getByLabel('Date', { exact: true }).fill(`${an}-01-15`);
  await fenetre.getByLabel('Fournisseur', { exact: true }).fill('Fonderie Fictive');
  await fenetre.getByLabel('Montant HT (€)').fill('700');
  await fenetre.getByLabel(/^Justificatif/).setInputFiles({
    name: 'achat.pdf',
    mimeType: 'application/pdf',
    buffer: pdf([
      'Facture n° A-9',
      TITRES,
      'VAN-50\tVanne DN 50\t10\t60,00\t600,00',
      '\tFrais de port\t1\t50,00\t50,00',
      '\tPerceuse\t1\t50,00\t50,00',
      'Total HT\t700,00 €',
    ]),
  });
  await fenetre.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await dit(page, 'Achat ajouté');
  await carte.getByRole('button', { name: 'Vérifier 1 achat' }).click();
  await expect(articles).toHaveCount(3);
  const ou = (i: number) => articles.nth(i).getByLabel("Dans le stock, c'est");
  await expect(ou(0).locator('option:checked')).toHaveText('Vanne DN 50');
  await expect(ou(1).locator('option:checked')).toHaveText(/^Des frais à ajouter au coût/);
  await ou(2).selectOption({ label: 'Pas un article (pose, remise…)' });
  await capture(page, '6-achat');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Articles vérifiés · 1 article entré en stock');

  // les 2 vannes « déjà vendu » ont été achetées ici : le logiciel demande s'il faut les retirer
  await ouvrirOnglet(page, 'Stock');
  await expect(cases('VAN-50').nth(1)).toHaveText('10');
  await expect(cases('VAN-50').nth(2)).toHaveText('65,00 €');
  const parties = page.getByTestId('ventes-a-sortir');
  await expect(parties).toContainText('2 vendus après l’achat'.replace('’', "'"));
  await capture(page, '7-deja-parties');
  await parties.getByRole('button', { name: 'Oui, retirer' }).click();
  await expect(parties).toHaveCount(0);
  await expect(cases('VAN-50').nth(1)).toHaveText('8');
  await expect(cases('VAN-50').nth(6)).toHaveText('70,00 €');

  // l'histoire du produit : ses ventes et ses entrées
  await page.getByRole('link', { name: 'Vanne DN 50' }).click();
  const produit = page.getByRole('region', { name: 'Produit' });
  const ventes = produit.getByTestId('liste-ventes-produit').locator('tbody tr');
  await expect(ventes).toHaveCount(1);
  await expect(ventes).toContainText('FV-31');
  await expect(ventes).toContainText('70,00 €');
  await expect(produit.getByTestId('liste-entrees-produit')).toContainText('Fonderie Fictive');
  await capture(page, '8-produit');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBe(0);
  await capture(page, '9-produit-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });

  // d'anciennes factures : le bouton de l'onglet Stock les reprend, sans les rajouter
  const vieille = (id: string, desc: string, qte: number): object => ({
    op: 'remplacer',
    collection: 'factures',
    id,
    donnees: {
      numero: `F-${id}`,
      client: 'Garage Fictif',
      date: `${an}-01-05`,
      taux: 20,
      lignes: [{ desc, qte, pu: 90 }],
    },
  });
  await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [vieille('v1', 'Vanne DN 50', 3), vieille('v2', 'Extincteur', 1)],
    },
  });
  await page.goto(`/s/${societe}/stock`);
  await pret(page);
  await expect(carte).toContainText('2 factures de vente ont des articles');
  await carte.getByRole('button', { name: 'Vérifier 2 ventes' }).click();
  // vendue avant l'achat : le stock n'en avait pas, la vente est gardée sans rien sortir
  await expect(page.getByRole('heading', { name: 'Articles · 1 sur 2' })).toBeVisible();
  await expect(articles.first().getByRole('checkbox')).toBeChecked();
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { name: 'Articles · 2 sur 2' })).toBeVisible();
  await fenetre.getByRole('button', { name: 'Rien pour le stock' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(carte).toHaveCount(0);
  await expect(cases('VAN-50').nth(1)).toHaveText('8');
  await expect(cases('VAN-50').nth(5)).toHaveText('5');
  // rien n'a été ajouté en double
  await ouvrirOnglet(page, 'Ventes');
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  await expect(page.getByTestId('liste-factures').locator('tbody tr')).toHaveCount(3);
});

test('des articles illisibles se tapent à la main, ou toutes les factures s’écartent d’un coup', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Sans Articles');
  await ouvrirOnglet(page, 'Ventes');
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  const importer = async (numero: string): Promise<void> => {
    await silence(page);
    await deposer(
      page.getByTestId('import-ventes'),
      `${numero}.pdf`,
      'application/pdf',
      pdf([
        `Facture n° ${numero}`,
        `Date : 03/02/${annee()}`,
        'Garage Fictif',
        'Total HT 100,00 €',
        'TVA 20,00 €',
        'Total TTC 120,00 €',
      ]),
    );
    await dit(page, /^1 facture importée\. /);
  };
  await importer('SA-1');
  const carte = page.getByTestId('articles-a-verifier');
  await carte.getByRole('button', { name: 'Vérifier 1 vente' }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByTestId('lecture-articles')).toContainText(
    "Je n'ai pas trouvé les articles",
    { timeout: 60_000 },
  );
  await fenetre.getByRole('textbox', { name: /^Article/ }).fill('Extincteur');
  await fenetre.getByLabel('Qté').fill('2');
  await fenetre.getByLabel('Montant HT').fill('80');
  await expect(fenetre.getByTestId('total-articles')).toContainText(
    '20,00 € de la facture sans détail',
  );
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, /1 produit créé/);
  await page.getByRole('link', { name: 'SA-1' }).click();
  await expect(page.getByTestId('articles-facture')).toContainText('Reste de la facture');
  await expect(page.getByTestId('paiement-facture')).toContainText('Total TTC120,00 €');

  await ouvrirOnglet(page, 'Ventes');
  await importer('SA-2');
  await carte.getByRole('button', { name: 'Plus tard' }).click();
  await expect(carte).toHaveCount(0);
  await ouvrirOnglet(page, 'Stock');
  await carte.getByRole('button', { name: 'Aucune ne concerne le stock' }).click();
  await carte.getByRole('button', { name: 'Confirmer : ne plus les proposer' }).click();
  await expect(carte).toHaveCount(0);
  await expect(page.getByTestId('liste-stock').locator('tbody tr')).toHaveCount(1);
});
