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
  pdf,
  pret,
  refus,
  releve,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

// société, associés et montants inventés
const STATUTS = pdf([
  'NEGOCE DES ESSAIS',
  'Société par actions simplifiée au capital de 5 000 euros',
  'LES SOUSSIGNES : Monsieur Jean DUPONT, né le 12 mars 1985 à Lyon (69),',
  'demeurant 4 avenue des Tests, 69003 Lyon,',
  'Madame Marie MARTIN, née le 1er avril 1990 à Lille (59),',
  'demeurant 9 rue du Modele, 59000 Lille,',
  'ARTICLE 7 - Le capital social est fixé à la somme de 5 000 euros.',
  'Il est divisé en 500 actions de 10 euros chacune, attribuées ainsi :',
  'Monsieur Jean DUPONT : 300 actions',
  'Madame Marie MARTIN : 200 actions',
  "ARTICLE 20 - L'exercice social commence le 1er janvier",
  'et se termine le 31 décembre de chaque année.',
]);

/** Un FEC de l'an dernier, avec un client et un fournisseur qui restent à payer. */
const fec = (an: number): Buffer => {
  const L: [
    compte: string,
    libelle: string,
    aux: string,
    nom: string,
    debit: string,
    credit: string,
  ][] = [
    ['101300', 'Capital', '', '', '0,00', '5000,00'],
    ['110000', 'Report à nouveau', '', '', '0,00', '1200,50'],
    ['512000', 'Banque', '', '', '5800,50', '0,00'],
    ['411000', 'Clients', 'CEXEMPLE', 'Client Exemple', '1200,00', '0,00'],
    ['401000', 'Fournisseurs', 'FOUTILS', 'Outils Inventés', '0,00', '300,00'],
    ['706000', 'Prestations', '', '', '0,00', '1000,00'],
    ['445710', 'TVA collectée', '', '', '0,00', '200,00'],
    ['606300', 'Fournitures', '', '', '700,00', '0,00'],
  ];
  const titres =
    'JournalCode JournalLib EcritureNum EcritureDate CompteNum CompteLib CompAuxNum CompAuxLib PieceRef PieceDate EcritureLib Debit Credit EcritureLet DateLet ValidDate Montantdevise Idevise';
  const jour = `${an}1231`;
  return Buffer.from(
    [
      titres.split(' ').join('\t'),
      ...L.map(([c, l, a, n, de, cr], i) =>
        [
          'OD',
          'Divers',
          String(i + 1),
          jour,
          c,
          l,
          a,
          n,
          'P',
          jour,
          'x',
          de,
          cr,
          '',
          '',
          jour,
          '',
          '',
        ].join('\t'),
      ),
    ].join('\r\n'),
    'utf8',
  );
};

const ouvrir = async (page: Page): Promise<void> => {
  await ouvrirOnglet(page, 'Société');
  await ouvrirPage(page, 'Société', 'Bilan et liasse');
};

test('statuts, associé à la main, FEC : tout se remplit, et le capital suit partout', async ({
  page,
  browser,
}) => {
  test.setTimeout(80_000);
  const an = Number(annee());
  await connecter(page);
  const id = await nouvelleSociete(page, 'Négoce des Essais');
  await ouvrir(page);
  const avancement = page.getByTestId('avancement');
  await expect(avancement).toContainText('sur 11');
  await capture(page, '1-depart');

  // 1. les statuts : lus, montrés, et rien n'est enregistré avant l'accord
  await page
    .getByTestId('fichier-statuts')
    .setInputFiles({ name: 'statuts.pdf', mimeType: 'application/pdf', buffer: STATUTS });
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Ce que disent tes statuts');
  await expect(fenetre.getByLabel(/^Forme de la société/)).toHaveValue('SAS');
  await expect(fenetre.getByLabel(/^Capital social/)).toHaveValue('5 000');
  await expect(fenetre.getByLabel(/^Nombre total/)).toHaveValue('500');
  await expect(fenetre.getByLabel(/^Clôture/)).toHaveValue('12-31');
  await expect(fenetre.getByTestId('associes-trouves')).toContainText('Marie MARTIN');
  await expect(fenetre.getByTestId('associes-trouves')).toContainText('40 %');
  await capture(page, '2-statuts');
  await expect(page.getByTestId('point-parts')).toHaveAttribute('data-rempli', 'false');
  await fenetre.getByRole('button', { name: 'Tout enregistrer' }).click();
  await dit(page, 'Statuts enregistrés');
  for (const cle of ['capital', 'parts', 'associes', 'cloture']) {
    await expect(page.getByTestId('point-' + cle)).toHaveAttribute('data-rempli', 'true');
    await expect(page.getByTestId('point-' + cle)).toContainText('Lu dans les statuts');
  }

  // un associé se corrige à la main ; il manque alors quelque chose, et le logiciel le dit
  await page
    .getByTestId('liste-associes')
    .getByRole('row', { name: /MARTIN/ })
    .getByRole('button', { name: 'Modifier' })
    .click();
  await fenetre.getByLabel('Rue', { exact: true }).fill('');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByTestId('point-associes')).toContainText('il manque adresse');
  // « Compléter » ouvre directement l'associé à finir
  await page.getByTestId('point-associes').getByRole('button', { name: 'Compléter' }).click();
  await expect(fenetre.getByLabel('Nom de naissance')).toHaveValue('MARTIN');
  await fenetre.getByLabel('Rue', { exact: true }).fill('rue du Test');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByTestId('point-associes')).toHaveAttribute('data-rempli', 'true');

  // 2. un fichier qui n'est pas un FEC est refusé avec une explication, puis le bon
  await page
    .getByTestId('depot-depart')
    .getByTestId('fichier-fec')
    .setInputFiles({ name: 'releve.csv', mimeType: 'text/csv', buffer: releve([['x', '1,00']]) });
  await expect(refus(page.getByTestId('depot-depart'))).toContainText('FEC');
  await page
    .getByTestId('depot-depart')
    .getByTestId('fichier-fec')
    .setInputFiles({
      name: `000000026FEC${an - 1}1231.txt`,
      mimeType: 'text/plain',
      buffer: fec(an - 1),
    });
  await expect(fenetre.getByTestId('controle-depart')).toContainText('Ça tombe juste');
  await expect(fenetre).toContainText('1 client');
  // les lignes vides ne sont montrées que si on les demande
  await expect(fenetre.getByLabel('Réserve légale')).toHaveCount(0);
  await capture(page, '3-fec');
  await fenetre.getByRole('button', { name: 'Afficher les lignes vides' }).click();
  await expect(fenetre.getByLabel('Réserve légale')).toHaveValue('');
  // une erreur de saisie se voit tout de suite
  const banque = fenetre.getByLabel(/banque/i);
  await banque.fill('5000');
  await expect(fenetre.getByTestId('controle-depart')).toContainText('écart de 800,50');
  await banque.fill('5800,50');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Bilan de départ enregistré');
  await expect(page.getByTestId('point-depart')).toContainText('Lu dans le FEC');
  await expect(page.getByTestId('point-bilan')).toContainText('Équilibré');

  // 3. la fiche de la société : « Compléter » y mène, et le capital y est déjà
  await page.getByTestId('point-nom').getByRole('link').click();
  await expect(page.getByLabel(/^Forme et capital/)).toHaveValue('SAS au capital de 5 000 €');
  await page.getByLabel('Nom de la société').fill('Négoce des Essais');
  await page.getByLabel('Adresse', { exact: true }).fill('12 rue des Essais');
  await page.getByLabel('Code postal et ville').fill('75011 Paris');
  await page.getByLabel('SIRET', { exact: true }).fill('00000002600013');
  await silence(page);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Informations enregistrées');
  await ouvrirPage(page, 'Société', 'Bilan et liasse');
  await expect(avancement).toHaveText('10 informations remplies sur 11');
  await expect(page.getByTestId('point-banque')).toContainText('Aucune opération de banque');
  await capture(page, '4-presque-fini');

  // les statuts sont rangés dans Documents, et la liasse sait ce qui manque
  await ouvrirOnglet(page, 'Documents');
  await expect(page.getByText('Statuts à jour').first()).toBeVisible();
  await ouvrirOnglet(page, 'Comptabilité');
  await expect(page.getByTestId('etat-fiscal')).toContainText('10 informations remplies sur 11');
  await expect(page.getByTestId('etat-bilan')).toContainText('équilibré');
  await page.getByTestId('etat-fiscal').getByRole('link', { name: 'Compléter' }).click();
  await expect(page).toHaveURL(new RegExp(`/s/${id}/societe/bilan-liasse$`));

  // sur un téléphone : rien ne dépasse, dans la page comme dans ses fenêtres
  const mobile = await autreNavigateur(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  await connecter(mobile.page);
  await mobile.page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(mobile.page);
  await expect(mobile.page.getByTestId('avancement')).toContainText('sur 11');
  expect(await debordement(mobile.page)).toBe(0);
  await capture(mobile.page, '5-telephone');
  await mobile.page.getByRole('button', { name: 'Taper les montants' }).click();
  await expect(mobile.page.getByRole('dialog').getByTestId('controle-depart')).toBeVisible();
  expect(await debordement(mobile.page)).toBe(0);
  if (CAPTURES)
    await mobile.page.screenshot({ path: path.join(CAPTURES, '6-telephone-montants.png') });
  expect(mobile.erreurs).toEqual([]);
  await mobile.contexte.close();
});

test('société créée cette année : le capital vu en banque n’est pas compté deux fois', async ({
  page,
}) => {
  await connecter(page);
  const id = await nouvelleSociete(page, 'Toute Neuve');
  const an = annee();
  await appeler(page, `/api/compta/societes/${id}/donnees/banque/b1`, {
    methode: 'PUT',
    corps: { date: `${an}-01-05`, libelle: 'DEPOT CAPITAL', montant: 1000 },
  });
  await page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(page);

  // sans le capital, une seule question d'abord
  await page.getByRole('button', { name: "Ma société vient d'être créée" }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('button', { name: 'Taper le capital' }).click();
  await fenetre.getByLabel(/^Forme de la société/).fill('SASU');
  await expect(fenetre.getByLabel(/^Nombre total/)).toBeVisible();
  await expect(fenetre.getByLabel('Le capital est divisé en')).toHaveValue('actions');
  await fenetre.getByLabel(/^Capital social/).fill('1000');
  await fenetre.getByLabel(/^Clôture/).selectOption('12-31');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Capital et exercice enregistrés');

  // la réponse est déjà proposée : le versement a été retrouvé
  await page.getByRole('button', { name: "Ma société vient d'être créée" }).click();
  await expect(fenetre.getByTestId('versement-capital')).toContainText('05/01/' + an);
  await expect(fenetre.getByRole('button', { name: 'Oui' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await capture(page, '7-nouvelle');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Bilan de départ enregistré');

  // il reste à classer ce versement : la page dit comment
  await expect(page.getByTestId('point-depart')).toContainText("Apport ou retrait d'associé");
  await appeler(page, `/api/compta/societes/${id}/donnees/banque/b1`, {
    methode: 'PATCH',
    corps: { lien: { type: 'other', id: 'perso' } },
  });
  await page.reload();
  await pret(page);
  await expect(page.getByTestId('point-depart')).toHaveAttribute('data-rempli', 'true');
  await expect(page.getByTestId('point-bilan')).toContainText(/Équilibré : 1.000,00/);
});
