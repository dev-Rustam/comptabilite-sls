import {
  afficherMontants,
  annee,
  connecter,
  creerFacture,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  telecharger,
  test,
} from './outils/parcours';

/** Lit un montant du FEC (« 361,20 »). */
const montant = (texte: string | undefined): number => Number((texte ?? '').replace(',', '.'));

test('TVA, résultat et comptabilité : une vente se retrouve partout, au centime près', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Compta');

  // la fiche de la société (un SIRET inventé : son SIREN donne le nom du FEC)
  await ouvrirOnglet(page, 'Société');
  await page.getByLabel('Nom de la société').fill('Atelier des Parcours');
  await page.getByLabel('SIRET', { exact: true }).fill('12345678900012');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await dit(page, /Informations/);
  await expect(page.getByTestId('nom-societe')).toHaveText(
    'Atelier des Parcours · SIRET 12345678900012',
  );

  // une vente : 301,00 € HT, 60,20 € de TVA, 361,20 € TTC
  await ouvrirOnglet(page, 'Ventes');
  await creerFacture(page, {
    client: 'Menuiserie Exemple',
    designation: 'Pose de parquet',
    quantite: '2',
    prix: '150,50',
  });

  // accueil : la TVA de la période
  await ouvrirOnglet(page, 'Accueil');
  await afficherMontants(page);
  await expect(page.getByTestId('tva-montant')).toHaveText('60,20 €');

  // TVA : le mois, puis la déclaration CA3 de la période
  await ouvrirOnglet(page, 'TVA');
  await expect(page.getByTestId('tableau-tva')).toContainText('60,20 €');
  await expect(page.getByTestId('titre-ca3')).toContainText('CA3');
  await expect(page.getByTestId('ca3')).toContainText('301');

  // résultat : 301,00 € de bénéfice, impôt estimé à 15 %
  await ouvrirOnglet(page, 'Résultat');
  await expect(page.getByTestId('resultat-montant')).toHaveText('301,00 €');
  await expect(page.getByTestId('resultat-impot')).toContainText('45,15 €');

  // comptabilité : le FEC porte les trois lignes de la vente, et il est équilibré
  await ouvrirOnglet(page, 'Comptabilité');
  const choix = page.getByTestId('telecharger');
  await choix.getByRole('combobox', { name: 'Document' }).selectOption('fec');
  await expect(choix.getByRole('combobox', { name: 'Format' })).toBeDisabled();
  const fec = await telecharger(page, () =>
    choix.getByRole('button', { name: 'Télécharger' }).click(),
  );
  expect(fec.nom).toBe(`123456789FEC${annee()}1231.txt`);
  const lignes = fec.octets
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => l.split('\t'));
  expect(lignes[0]).toEqual([
    'JournalCode',
    'JournalLib',
    'EcritureNum',
    'EcritureDate',
    'CompteNum',
    'CompteLib',
    'CompAuxNum',
    'CompAuxLib',
    'PieceRef',
    'PieceDate',
    'EcritureLib',
    'Debit',
    'Credit',
    'EcritureLet',
    'DateLet',
    'ValidDate',
    'Montantdevise',
    'Idevise',
  ]);
  const ecritures = lignes.slice(1);
  expect(ecritures.every((l) => l.length === 18)).toBe(true);
  const ligne = (compte: string) => ecritures.find((l) => (l[4] ?? '').startsWith(compte));
  expect(ligne('411')?.[0]).toBe('VT');
  expect(montant(ligne('411')?.[11])).toBe(361.2);
  expect(montant(ligne('707')?.[12])).toBe(301);
  expect(montant(ligne('44571')?.[12])).toBe(60.2);
  const total = (colonne: number) =>
    Math.round(ecritures.reduce((s, l) => s + montant(l[colonne]), 0) * 100) / 100;
  expect(total(11)).toBe(total(12));

  // la balance affichée dit la même chose
  const balance = page.getByTestId('balance');
  await expect(balance).toContainText('Équilibrée');
  await expect(balance.locator('tr', { hasText: '707' })).toContainText('301,00 €');

  // bilan : avec un bilan d'ouverture équilibré, l'actif égale le passif
  const bilan = page.getByTestId('bilan');
  await bilan.getByRole('button', { name: "Bilan d'ouverture" }).click();
  const ouverture = page.getByRole('dialog');
  await ouverture.getByLabel('Capital social (101)').fill('1000');
  await expect(ouverture.getByTestId('controle-ouverture')).toHaveClass(/alerte/);
  await ouverture.getByLabel("Banque au début de l'exercice (512)").fill('1000');
  await expect(ouverture.getByTestId('controle-ouverture')).not.toHaveClass(/alerte/);
  await ouverture.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, "Bilan d'ouverture enregistré");
  await expect(page.getByTestId('etat-bilan')).toContainText('Le bilan est équilibré');
  await expect(page.getByTestId('etat-bilan')).not.toHaveClass(/alerte/);
  await expect(page.getByTestId('bilan-actif')).toContainText('361,20 €');
  await expect(page.getByTestId('liasse-a')).toBeVisible();
  await expect(page.getByTestId('liasse-b')).toBeVisible();
});
