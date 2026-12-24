import { ubl } from '../../../packages/engine/test/v1/factures-xml';
import {
  annee,
  aujourdhuiFr,
  connecter,
  creerFacture,
  debordement,
  deposer,
  dit,
  estPdf,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  pdf,
  silence,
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
  await ouvrirPage(page, 'Ventes', 'Clients');
  await expect(page.getByTestId('liste-clients').locator('tbody tr')).toHaveCount(2);
  await expect(page.getByTestId('liste-clients')).toContainText('Menuiserie Exemple');

  // un devis, transformé en facture d'un clic
  await ouvrirPage(page, 'Ventes', 'Devis');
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
  await ouvrirPage(page, 'Ventes', 'Factures');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.filter({ hasText: `F-${annee()}-0003` })).toContainText('1 440,00 €');
});

test('import de factures : un numéro déjà pris est expliqué, une facture supprimée se réimporte', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Import Ventes');
  await ouvrirOnglet(page, 'Ventes');
  const lignes = page.getByTestId('liste-factures').locator('tbody tr');
  const refus = page.getByTestId('refus-import');
  const importer = async (nom: string, entete: string[], ttc: string): Promise<void> => {
    await silence(page);
    await deposer(
      page.getByTestId('import-ventes'),
      nom,
      'application/pdf',
      pdf([...entete, `Date : ${aujourdhuiFr()}`, 'Client Exemple', `Total TTC ${ttc} €`]),
    );
  };

  // deux factures du même modèle, sans numéro lisible : les deux entrent
  await importer('modele-1.pdf', ['FACTURE'], '120,00');
  await dit(page, /^1 facture importée\. /);
  await importer('modele-2.pdf', ['FACTURE'], '240,00');
  await dit(page, /^1 facture importée\. /);
  await expect(lignes).toHaveCount(2);

  // la même facture deux fois : l'écran montre celle qui porte déjà ce numéro
  const FX7 = ['Facture n° FX-7'];
  await importer('fx7.pdf', FX7, '360,00');
  await dit(page, /^1 facture importée\. /);
  await importer('fx7.pdf', FX7, '360,00');
  await dit(page, /0 facture importée · 1 déjà présente/);
  await expect(refus).toContainText("Le n° FX-7 est déjà celui d'une facture enregistrée");
  await expect(refus).toContainText('360,00 €');

  // supprimée depuis la liste, elle se réimporte
  const fx7 = lignes.filter({ hasText: 'FX-7' });
  await fx7.getByRole('button', { name: 'Modifier' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('button', { name: 'Supprimer' }).click();
  await fenetre.getByRole('button', { name: 'Confirmer la suppression' }).click();
  await expect(fx7).toHaveCount(0);
  await importer('fx7.pdf', FX7, '360,00');
  await dit(page, /^1 facture importée\. /);
  await expect(refus).toHaveCount(0);
  await expect(fx7).toHaveCount(1);

  // une facture d'une autre année : absente de la liste, mais signalée et à un clic
  const cachees = page.getByTestId('factures-cachees');
  await expect(cachees).toHaveCount(0);
  await silence(page);
  await deposer(
    page.getByTestId('import-ventes'),
    'ancienne.pdf',
    'application/pdf',
    pdf([
      'Facture n° VX-1',
      `Date : 03/02/${Number(annee()) - 1}`,
      'Client Exemple',
      'Total TTC 60,00 €',
    ]),
  );
  await dit(page, /^1 facture importée\. /);
  await expect(lignes).toHaveCount(3);
  await expect(cachees).toContainText('1 facture sur une autre période');
  await cachees.getByRole('button', { name: `Voir ${Number(annee()) - 1} (1)` }).click();
  await expect(lignes).toHaveCount(1);
  await expect(lignes).toContainText('VX-1');
  await cachees.getByRole('button', { name: `Voir ${annee()} (3)` }).click();
  await expect(lignes).toHaveCount(3);

  // le numéro lu est faux : elle entre quand même, avec un numéro provisoire
  await importer('autre.pdf', FX7, '480,00');
  await silence(page);
  await refus.getByRole('button', { name: 'Importer quand même' }).click();
  await dit(page, /^1 facture importée\. /);
  await expect(refus).toHaveCount(0);
  await expect(lignes).toHaveCount(4);
  await expect(lignes.filter({ hasText: '480,00 €' })).toContainText('IMP-');
});

test('import d’une facture en dollars : rien n’est enregistré tant que les euros ne sont pas tapés', async ({
  page,
}) => {
  const CAPTURES = process.env.CAPTURES;
  const capture = async (nom: string): Promise<void> => {
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/${nom}.png`, fullPage: true });
  };
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Autre Monnaie');
  await ouvrirOnglet(page, 'Ventes');
  // toute l'année : la facture est datée de mars
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  const lignes = page.getByTestId('liste-factures').locator('tbody tr');
  const attente = page.getByTestId('ventes-en-monnaie');
  const importer = async (numero: string): Promise<void> => {
    await silence(page);
    await deposer(
      page.getByTestId('import-ventes'),
      `${numero}.xml`,
      'text/xml',
      Buffer.from(
        ubl({
          numero,
          type: '380',
          date: `${annee()}-03-12`,
          vendeur: 'Parcours Autre Monnaie',
          acheteur: 'Client Inventé Inc.',
          ht: '1000.00',
          tva: '200.00',
          ttc: '1200.00',
          devise: 'USD',
        }),
      ),
    );
    await dit(page, /^0 facture importée · 1 pas en euros : tape ses montants\. /);
  };

  await importer('USD-1');
  await expect(attente).toContainText("1 facture dans une autre monnaie que l'euro");
  await expect(attente).toContainText(/HT 1\s000,00\sUSD \+ TVA 200,00\sUSD = TTC 1\s200,00\sUSD/);
  await expect(lignes).toHaveCount(0);
  await capture('vente-en-dollars');

  // sans montant, elle n'entre pas
  const bouton = attente.getByRole('button', { name: 'Importer en euros' });
  await bouton.click();
  await dit(page, 'Tape le montant HT en euros');
  await attente.getByLabel('HT en euros').fill('920');
  await bouton.click();
  await dit(page, /^Tape la TVA en euros/);
  await attente.getByLabel('TVA en euros').fill('184');
  await expect(attente).toContainText(/Total TTC : 1\s104,00\s€/);

  // sur téléphone, rien ne dépasse
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBeLessThanOrEqual(0);
  await capture('vente-en-dollars-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });

  await bouton.click();
  await dit(page, /^1 facture importée\. /);
  await expect(attente).toHaveCount(0);
  await expect(lignes).toHaveCount(1);
  await expect(lignes).toContainText('USD-1');
  await expect(lignes).toContainText(/1\s104,00\s€/);

  // la même encore une fois : l'écran dit que son numéro est déjà pris, et on peut la laisser
  await importer('USD-1');
  await expect(attente).toContainText("Le n° USD-1 est déjà celui d'une facture enregistrée");
  await attente.getByRole('button', { name: 'Ne pas importer' }).click();
  await expect(attente).toHaveCount(0);
  await expect(lignes).toHaveCount(1);
});
