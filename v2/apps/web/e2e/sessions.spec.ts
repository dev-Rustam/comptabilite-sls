import {
  appeler,
  autreNavigateur,
  compteInvente,
  connecter,
  dit,
  expect,
  inscrire,
  ouvrirOnglet,
  ouvrirPage,
  refus,
  silence,
  test,
} from './outils/parcours';

test('sessions : déconnecter les autres appareils, changer de mot de passe, journal des connexions', async ({
  page,
  browser,
}) => {
  // un compte créé pour ce parcours, connecté sur deux appareils
  const compte = compteInvente('Atelier Deux Appareils');
  await inscrire(page, compte);
  const autre = await autreNavigateur(browser);
  await connecter(autre.page, compte.mail, compte.motDePasse);

  // « Déconnecter tous mes autres appareils » : l'autre appareil tombe, celui-ci reste connecté
  await ouvrirOnglet(page, 'Société');
  await ouvrirPage(page, 'Société', 'Utilisateurs et sécurité');
  const securite = page.getByTestId('securite');
  await securite.getByRole('button', { name: 'Déconnecter tous mes autres appareils' }).click();
  await dit(page, 'Tous tes autres appareils sont déconnectés');
  expect((await appeler(autre.page, '/api/compta/moi')).statut).toBe(401);
  await autre.page.reload();
  await expect(autre.page).toHaveURL(/\/connexion/);
  expect((await appeler(page, '/api/compta/moi')).statut).toBe(200);

  // l'autre appareil se reconnecte, puis le mot de passe change ici
  await connecter(autre.page, compte.mail, compte.motDePasse);
  await silence(page);
  await securite.getByRole('button', { name: 'Changer mon mot de passe' }).click();
  const fenetre = page.getByRole('dialog');
  const nouveau = 'Girafe-Violette-7254';
  await fenetre.getByLabel('Mot de passe actuel').fill('pas-le-bon-mot-de-passe');
  await fenetre.getByLabel('Nouveau mot de passe (10 caractères au moins)').fill(nouveau);
  await fenetre.getByLabel('Nouveau mot de passe, une seconde fois').fill(nouveau);
  await fenetre.getByRole('button', { name: /Changer|Enregistrer/ }).click();
  await expect(refus(fenetre)).toHaveText('Ton mot de passe actuel est incorrect.');

  await fenetre.getByLabel('Mot de passe actuel').fill(compte.motDePasse);
  await fenetre.getByLabel('Nouveau mot de passe, une seconde fois').fill('Girafe-Violette-7255');
  await fenetre.getByRole('button', { name: /Changer|Enregistrer/ }).click();
  await expect(refus(fenetre)).toHaveText('Les deux mots de passe ne sont pas identiques.');

  await fenetre.getByLabel('Nouveau mot de passe (10 caractères au moins)').fill('motdepasse1234');
  await fenetre.getByLabel('Nouveau mot de passe, une seconde fois').fill('motdepasse1234');
  await fenetre.getByRole('button', { name: /Changer|Enregistrer/ }).click();
  await expect(refus(fenetre)).toHaveText('Mot de passe trop facile à deviner.');

  await fenetre.getByLabel('Nouveau mot de passe (10 caractères au moins)').fill(nouveau);
  await fenetre.getByLabel('Nouveau mot de passe, une seconde fois').fill(nouveau);
  await fenetre.getByRole('button', { name: /Changer|Enregistrer/ }).click();
  await dit(page, 'Mot de passe changé. Tes autres appareils sont déconnectés.');
  await expect(fenetre).toHaveCount(0);

  // l'autre appareil est déconnecté ; l'ancien mot de passe ne marche plus, le nouveau oui
  await autre.page.reload();
  await expect(autre.page).toHaveURL(/\/connexion/);
  await autre.page.getByLabel(/E-mail ou identifiant/).fill(compte.mail);
  await autre.page.getByLabel('Mot de passe').fill(compte.motDePasse);
  await autre.page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(refus(autre.page)).toHaveText('Identifiant ou mot de passe incorrect.');
  await connecter(autre.page, compte.mail, nouveau);
  await autre.page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(autre.page).toHaveURL(/\/connexion/);

  // le journal, réservé aux super administrateurs, garde la trace de tout cela
  expect((await appeler(page, '/api/compta/securite/journal')).statut).toBe(403);
  await expect(securite.getByRole('button', { name: 'Journal des connexions' })).toHaveCount(0);
  await connecter(autre.page);
  await ouvrirOnglet(autre.page, 'Société');
  await ouvrirPage(autre.page, 'Société', 'Utilisateurs et sécurité');
  await autre.page
    .getByTestId('securite')
    .getByRole('button', { name: 'Journal des connexions' })
    .click();
  const journal = autre.page.getByRole('dialog');
  const lignes = journal.locator('tbody tr', { hasText: compte.mail });
  await expect(lignes.filter({ hasText: 'compte créé (Atelier Deux Appareils)' })).toHaveCount(1);
  await expect(lignes.filter({ hasText: 'tous les appareils déconnectés' })).toHaveCount(1);
  await expect(lignes.filter({ hasText: 'mot de passe changé' })).toHaveCount(1);
  // deux échecs : le mot de passe actuel faux, puis l'ancien mot de passe à la connexion
  await expect(lignes.filter({ hasText: 'échec : mot de passe actuel faux' })).toHaveCount(1);
  await expect(lignes.filter({ hasText: 'échec :' })).toHaveCount(2);
  await expect(journal).toContainText(/\d+ échecs? de connexion/);
  expect(autre.erreurs).toEqual([]);
  await autre.contexte.close();
});
