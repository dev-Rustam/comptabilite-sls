import { readFile } from 'node:fs/promises';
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
  pret,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string, fullPage = true): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage });
};

/** Une société inventée, avec son bilan de départ, une vente, des dépenses et une voiture. */
async function remplir(page: Page, id: string, an: string): Promise<void> {
  const api = `/api/compta/societes/${id}`;
  const mettre = (chemin: string, corps: object): Promise<unknown> =>
    appeler(page, `${api}/${chemin}`, { methode: 'PUT', corps });
  await mettre('reglages/societe', {
    nom: 'Négoce des Essais',
    forme: 'SAS au capital de 5 000 €',
    adr: '12 rue des Essais',
    ville: '75011 Paris',
    siret: '00000002600013',
  });
  await mettre('reglages/ouverture', {
    annee: Number(an),
    capital: 5000,
    ran: 2000,
    immoBrut: 3000,
    immoAmort: 1000,
    banque: 6000,
    fournisseurs: 1000,
  });
  await mettre('donnees/factures/f1', {
    numero: `F-${an}-0001`,
    client: 'Client Exemple',
    date: `${an}-02-10`,
    lignes: [{ desc: 'Chantier', qte: 1, pu: 60000 }],
    taux: 20,
  });
  for (const [k, libelle, montant, compte] of [
    ['b1', 'LOYER BUREAU', -9000, '6132'],
    ['b2', 'ANTAI AMENDE', -135, '6582'],
    ['b3', 'GARAGE FICTIF', -30000, '2182'],
  ] as const) {
    await mettre(`donnees/banque/${k}`, {
      date: `${an}-03-0${k.slice(1)}`,
      libelle,
      montant,
      lien: { type: 'other', id: compte },
    });
  }
  await mettre('donnees/immos/v1', {
    libelle: 'Berline',
    compte: '2182',
    valeur: 30000,
    dateAcq: `${an}-01-01`,
    dateService: `${an}-01-01`,
    duree: 5,
    mode: 'lineaire',
  });
}

test('questions, tableaux, correction d’une case, PDF : la liasse se remplit toute seule', async ({
  page,
  browser,
}) => {
  test.setTimeout(80_000);
  const an = annee();
  await connecter(page);
  const id = await nouvelleSociete(page, 'Négoce des Essais');
  await remplir(page, id, an);
  await page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(page);
  const fenetre = page.getByRole('dialog');
  const questions = page.getByTestId('questions');

  // une réponse est proposée avec son indice ; rien ne compte avant « C'est bon »
  const amendes = page.getByTestId('point-question-amendes');
  await expect(amendes).toHaveAttribute('data-rempli', 'false');
  await expect(amendes).toContainText('Proposé : Oui : 135,00');
  await amendes.getByRole('button', { name: /C’est bon/ }).click();
  await dit(page, 'Réponse enregistrée');
  await expect(amendes).toHaveAttribute('data-rempli', 'true');
  await expect(amendes).toContainText('Proposé, accepté par toi');

  // sans indice, la question s'ouvre
  const voiture = page.getByTestId('point-question-voiture:v1');
  await expect(voiture).toContainText('À toi de répondre');
  await voiture.getByRole('button', { name: 'Répondre' }).click();
  await expect(fenetre).toContainText('carte grise');
  await fenetre.getByLabel(/De 50 à 160 g/).check();
  await capture(page, '1-question', false);
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Réponse enregistrée');
  // 11 700 € au-dessus de la limite, sur 30 000 € amortis en cinq ans
  await expect(voiture).toContainText(/2.340,00/);

  // les immobilisations du départ, par nature : pas plus que le bilan
  await page
    .getByTestId('point-question-immosdepart')
    .getByRole('button', { name: 'Répondre' })
    .click();
  await fenetre.getByLabel(/^Matériel de transport/).fill('9000');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Tu répartis plus que le total du bilan de départ');
  await fenetre.getByLabel(/^Matériel de transport/).fill('2000');
  await capture(page, '2-immobilisations', false);
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Réponse enregistrée');

  // le reste s'accepte d'un coup
  await silence(page);
  await questions.getByRole('button', { name: /^Accepter les \d+ réponses proposées$/ }).click();
  await dit(page, 'Réponses acceptées');
  await expect(questions.locator('li[data-rempli=false]')).toHaveCount(0);
  await capture(page, '3-questions');

  // la liasse : chaque montant s'ouvre et dit d'où il vient
  await page.getByRole('link', { name: `Ta liasse ${an}` }).click();
  await expect(page).toHaveURL(/\/societe\/bilan-liasse\/tableaux$/);
  const A = page.getByTestId('tableau-A');
  await expect(A).toContainText('72 000');
  await capture(page, '4-tableau-a');
  await A.getByRole('button', { name: /^Case 068/ }).click();
  await expect(fenetre.getByTestId('case-detail')).toContainText('Factures clients à encaisser');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();

  const choisir = (nom: string): Promise<void> =>
    page
      .getByRole('group', { name: 'Tableau de la liasse' })
      .getByRole('button', { name: nom })
      .click();
  await choisir('B · Résultat');
  const B = page.getByTestId('tableau-B');
  await expect(B.getByRole('button', { name: /^Case 318/ })).toContainText('2 340');
  const divers = B.getByRole('button', { name: /^Case 330/ });
  await expect(divers).toContainText('135');
  await capture(page, '5-tableau-b');

  // une case se corrige, et le calcul revient quand on veut
  await divers.click();
  await expect(fenetre).toContainText('Amendes et pénalités');
  await fenetre.getByLabel('Mettre un autre montant').fill('1 135,40');
  await capture(page, '6-case', false);
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Case corrigée');
  await expect(divers).toContainText('1 135');
  await expect(B.getByRole('row', { name: /À ajouter : divers/ })).toContainText('Corrigé par toi');
  await divers.click();
  await fenetre.getByRole('button', { name: /^Remettre le montant calculé/ }).click();
  await dit(page, 'Montant calculé remis');
  await expect(divers).not.toContainText('1 135');

  // un total renvoie à ses cases, une case reprise à son tableau, une case vide à sa question
  await B.getByRole('button', { name: /^Case 322/ }).click();
  await fenetre.getByRole('button', { name: 'Voir le tableau D' }).click();
  await expect(page.getByTestId('tableau-D')).toBeVisible();
  await choisir('B · Résultat');
  await B.getByRole('button', { name: /^Case 316/ }).click();
  await fenetre.getByRole('button', { name: 'Modifier la réponse' }).click();
  await expect(fenetre).toContainText('dépenses personnelles');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();

  // les autres tableaux
  await choisir('C · Immobilisations');
  await expect(
    page.getByTestId('tableau-C').getByRole('button', { name: /^Case 460/ }),
  ).toContainText('2 000');
  await capture(page, '7-tableau-c');
  await choisir('E · Effectifs et valeur ajoutée');
  await expect(page.getByTestId('tableau-E')).toContainText('À remplir seulement si');
  await choisir('G · Filiales');
  await expect(page.getByTestId('tableau-G')).toContainText('Néant');

  // le PDF des sept tableaux
  const attente = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger en PDF' }).click();
  const fichier = await attente;
  expect(fichier.suggestedFilename()).toBe(`liasse-2033-${an}.pdf`);
  const contenu = await readFile(await fichier.path());
  expect(contenu.subarray(0, 5).toString('latin1')).toBe('%PDF-');

  // une société détenue
  await page.getByRole('link', { name: 'Ce qu’il faut remplir' }).click();
  await page
    .getByTestId('point-question-filiales')
    .getByRole('button', { name: 'Modifier' })
    .click();
  await fenetre.getByLabel('Oui').check();
  await fenetre.getByRole('button', { name: 'Ajouter la société' }).click();
  await fenetre.getByLabel('Nom de la société').fill('Filiale Fictive');
  await fenetre.getByLabel('Part détenue (%)').fill('60');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Société enregistrée');
  await expect(page.getByTestId('liste-filiales')).toContainText('60 %');

  // Comptabilité montre la même liasse
  await ouvrirOnglet(page, 'Comptabilité');
  await page.getByTestId('liasse-b').locator('summary').click();
  await expect(page.getByTestId('liasse-b')).toContainText('2 340');

  // sur un téléphone : rien ne dépasse
  const mobile = await autreNavigateur(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  await connecter(mobile.page);
  await mobile.page.goto(`/s/${id}/societe/bilan-liasse/tableaux`);
  await pret(mobile.page);
  await expect(mobile.page.getByTestId('tableau-A')).toBeVisible();
  expect(await debordement(mobile.page)).toBe(0);
  await capture(mobile.page, '8-telephone-a');
  for (const nom of [
    'B · Résultat',
    'C · Immobilisations',
    'D · Provisions et pertes',
    'F · Associés',
  ]) {
    await mobile.page.getByRole('button', { name: nom }).click();
    expect(await debordement(mobile.page), nom).toBe(0);
    if (nom.startsWith('C')) await capture(mobile.page, '9-telephone-c');
  }
  await mobile.page.goto(`/s/${id}/societe/bilan-liasse`);
  await pret(mobile.page);
  expect(await debordement(mobile.page)).toBe(0);
  await capture(mobile.page, '10-telephone-questions');
  expect(mobile.erreurs).toEqual([]);
  await mobile.contexte.close();
});
