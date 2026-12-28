import {
  aujourdhui,
  compteInvente,
  connecter,
  deposer,
  dit,
  estPdf,
  expect,
  inscrire,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  releve,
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

  // une DSN de trois personnes inventées : seule la deuxième a déjà son numéro de Sécurité
  // sociale, et chacune a sa fiche et son bulletin
  await page
    .getByRole('group', { name: 'Partie de Social' })
    .getByRole('button', { name: 'Paie' })
    .click();
  const personnes = [
    { nom: 'ALPHA', prenom: 'Bruno', nir: '', brut: '2100.00' },
    { nom: 'BRAVO', prenom: 'Marc', nir: '1000000000002', brut: '2200.00' },
    { nom: 'CHARLIE', prenom: 'Lina', nir: '', brut: '2300.00' },
  ];
  const dsn = [
    "S20.G00.05.005,'01032026'",
    ...personnes.flatMap((p) => [
      ...(p.nir ? [`S21.G00.30.001,'${p.nir}'`] : []),
      `S21.G00.30.002,'${p.nom}'`,
      `S21.G00.30.004,'${p.prenom}'`,
      `S21.G00.30.019,'PAIE-${p.nom}'`,
      "S21.G00.40.001,'01022026'",
      "S21.G00.40.007,'01'",
      "S21.G00.40.043,'2.50'",
      "S21.G00.50.001,'31032026'",
      ...['001', '010'].flatMap((type) => [
        "S21.G00.51.001,'01032026'",
        "S21.G00.51.002,'31032026'",
        `S21.G00.51.011,'${type}'`,
        `S21.G00.51.013,'${p.brut}'`,
      ]),
    ]),
  ].join('\r\n');
  const importer = (): Promise<void> =>
    page
      .getByTestId('import-dsn')
      .setInputFiles({ name: 'dsn.txt', mimeType: 'text/plain', buffer: Buffer.from(dsn) });
  await importer();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByTestId('resume-dsn')).toHaveText(
    '3 salariés dans la DSN : 3 fiches créées.',
  );
  await expect(fenetre.getByTestId('taux-at-dsn')).toContainText(
    /2,50.%, comme dans la DSN \(avant : 1,50.%/,
  );
  const lignes = fenetre.getByTestId('compte-rendu-dsn').locator('li');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.filter({ hasText: 'Pas encore de numéro' })).toHaveCount(2);
  if (process.env.CAPTURES)
    await page.screenshot({ path: `${process.env.CAPTURES}/dsn.png`, fullPage: true });
  await fenetre.getByRole('button', { name: 'Fermer' }).last().click();

  const fiches = page.getByTestId('liste-salaries').locator('tbody tr');
  await expect(fiches).toHaveCount(4);
  for (const p of personnes)
    await expect(fiches.filter({ hasText: `${p.nom} ${p.prenom}` })).toContainText(`PAIE-${p.nom}`);

  await expect(paie).toHaveCount(1);

  // la même DSN une seconde fois : les mêmes fiches
  await importer();
  await expect(fenetre.getByTestId('resume-dsn')).toHaveText(
    '3 salariés dans la DSN : 3 fiches mises à jour.',
  );
  await expect(fenetre.getByTestId('taux-at-dsn')).toHaveCount(0);
  await fenetre.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(fiches).toHaveCount(4);
});

test('fiche de paie complète : matricule, champs définitifs, congés, cumuls et virement cherché', async ({
  page,
}) => {
  const CAPTURES = process.env.CAPTURES;
  const capture = async (nom: string): Promise<void> => {
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/${nom}.png`, fullPage: true });
  };
  // un client, pas un administrateur : les champs définitifs sont fermés pour lui
  await inscrire(page, compteInvente('Atelier des Bulletins'));

  // le modèle des matricules, dans Société
  await ouvrirOnglet(page, 'Société');
  await ouvrirPage(page, 'Société', 'Paie');
  const modele = page.getByRole('form', { name: 'Matricules des salariés' });
  await expect(modele.getByTestId('exemple-matricule')).toContainText('EMP001, EMP002');
  await modele.getByRole('textbox', { name: 'Préfixe' }).fill('SAL-');
  await modele.getByLabel('Nombre de chiffres').selectOption('4');
  await expect(modele.getByTestId('exemple-matricule')).toContainText('SAL-0001, SAL-0002');
  await capture('matricules');
  await modele.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await dit(page, 'Modèle de matricule enregistré');

  // un salarié qui avait déjà des bulletins ailleurs
  await ouvrirOnglet(page, 'Social');
  await page.getByRole('button', { name: 'Nouveau salarié' }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByLabel('Matricule')).toHaveValue('SAL-0001');
  await fenetre.getByLabel('Nom et prénom').fill('Dupont Marie');
  await fenetre.getByLabel('Adresse').fill('12 rue des Essais');
  await fenetre.getByLabel('Code postal et ville').fill('75000 Paris');
  await fenetre.getByLabel("Date d'entrée").fill('2024-01-08');
  await fenetre.getByLabel("Date d'ancienneté").fill('2023-09-01');
  await fenetre.getByLabel('Statut').selectOption('noncadre');
  await fenetre.getByLabel('Salaire de base mensuel brut (€)').fill('295,44');
  await fenetre.getByLabel('Heures par mois').fill('24');
  await fenetre.getByLabel('Prévoyance part salarié (% du brut)').fill('0,248');
  await fenetre.getByLabel('Prévoyance part employeur (% du brut)').fill('0,372');
  await fenetre.getByLabel('Nombre de bulletins déjà faits').fill('14');
  await fenetre.getByLabel('Jours de congé restants').fill('10');
  await fenetre.getByLabel('Année des cumuls').fill(aujourdhui().slice(0, 4));
  await fenetre.getByLabel('Cumul brut (€)').fill('1000');
  await capture('fiche-salarie');
  await fenetre.getByRole('button', { name: /Créer|Enregistrer/ }).click();
  await dit(page, 'Salarié créé');

  // rouverte, la fiche garde le matricule et la date d'entrée ; l'adresse se modifie
  const salarie = page
    .getByTestId('liste-salaries')
    .locator('tbody tr', { hasText: 'Dupont Marie' });
  await expect(salarie).toContainText('SAL-0001');
  await salarie.getByRole('button', { name: 'Modifier' }).click();
  await expect(fenetre.getByLabel('Matricule')).toBeDisabled();
  await expect(fenetre.getByLabel("Date d'entrée")).toBeDisabled();
  await expect(fenetre.getByLabel('Date de naissance')).toBeEnabled();
  await expect(fenetre.getByRole('button', { name: 'Corriger une faute de frappe' })).toHaveCount(
    0,
  );
  await fenetre.getByLabel('Adresse').fill('14 rue des Essais');
  await capture('fiche-definitive');
  await fenetre.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(fenetre).toHaveCount(0);

  // le bulletin : 15e, congés et cumuls partent de ce qui a été recopié
  await salarie.getByRole('button', { name: 'Faire le bulletin' }).click();
  const suivi = fenetre.getByTestId('suivi-bulletin');
  await expect(fenetre.getByLabel('Congés acquis (jours)')).toHaveValue('2,5');
  await fenetre.getByLabel('Congés pris (jours)').fill('1');
  await expect(suivi).toContainText('15');
  await expect(suivi).toContainText('11,5');
  await expect(suivi).toContainText(/1.295,44.€/);
  await capture('bulletin');
  const fichier = await telecharger(page, () =>
    fenetre.getByRole('button', { name: 'Enregistrer et télécharger le bulletin' }).click(),
  );
  expect(fichier.octets.toString('latin1')).toContain('Bulletin n\xb0 15');
  expect(fichier.octets.toString('latin1')).toContain('14 rue des Essais');

  // le salaire a été viré en deux fois : rien n'est trouvé tout seul
  await ouvrirOnglet(page, 'Banque');
  await deposer(
    page.getByTestId('import-banque'),
    'releve.csv',
    'text/csv',
    releve([
      ['VIR SEPA DUPONT MARIE ACOMPTE', '-100,00'],
      ['VIR SEPA DUPONT MARIE SOLDE', '-133,00'],
      ['CB PAPETERIE EXEMPLE', '-12,00'],
    ]),
  );
  await dit(page, /3 lignes? ajoutées?/);
  await ouvrirOnglet(page, 'Social');
  const paie = page.getByTestId('liste-paie').locator('tbody tr', { hasText: 'Dupont Marie' });
  await expect(paie).toContainText('Pas trouvé');
  await paie.getByRole('button', { name: 'Chercher le virement' }).click();
  const choix = fenetre.getByTestId('choix-paiements').locator('li');
  await expect(choix).toHaveCount(2);
  await expect(choix.first()).toContainText('nom du salarié');
  await choix.filter({ hasText: 'ACOMPTE' }).getByRole('checkbox').check();
  await expect(fenetre.getByTestId('ecart-paiements')).toContainText(/Il manque 133,03.€/);
  await choix.filter({ hasText: 'SOLDE' }).getByRole('checkbox').check();
  await expect(fenetre.getByTestId('ecart-paiements')).toContainText(/Il manque 0,03.€/);
  await capture('virement');
  // la recherche porte sur tous les paiements
  await fenetre.getByLabel(/Chercher un paiement/).fill('papeterie');
  await expect(choix).toHaveCount(1);
  await fenetre.getByLabel(/Chercher un paiement/).fill('');
  await fenetre.getByRole('button', { name: 'Relier malgré l’écart' }).click();
  await dit(page, 'Virements reliés au bulletin');
  await expect(paie).toContainText(/2 virements · il manque 0,03.€/);
  await capture('paie');

  // le lien se retire
  await paie.getByRole('button', { name: 'Changer le virement' }).click();
  await fenetre.getByRole('button', { name: 'Retirer le lien' }).click();
  await dit(page, 'Lien retiré');
  await expect(paie).toContainText('Pas trouvé');
});
