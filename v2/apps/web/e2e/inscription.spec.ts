import {
  appeler,
  autreNavigateur,
  choixSociete,
  compteInvente,
  connecter,
  deposerFichier,
  dit,
  expect,
  inscrire,
  nouvelleSociete,
  ouvrirPage,
  pdf,
  refus,
  remplirInscription,
  test,
} from './outils/parcours';

test.describe('création de compte', () => {
  test('les mots de passe fragiles ou mal recopiés sont refusés', async ({ page }) => {
    const compte = compteInvente('Menuiserie des Parcours');
    await page.goto('/connexion');
    await page.getByRole('link', { name: 'Créer un compte' }).click();
    await expect(page).toHaveURL(/\/inscription$/);

    await remplirInscription(page, compte, 'Parapluie-Orange-3392');
    await expect(refus(page)).toHaveText('Les deux mots de passe ne sont pas identiques.');

    await remplirInscription(page, { ...compte, motDePasse: 'motdepasse1234' });
    await expect(refus(page)).toHaveText('Mot de passe trop facile à deviner.');
    await expect(page).toHaveURL(/\/inscription$/);
  });

  test('un nouveau client ne voit que sa société, jamais celle des autres ni leurs fichiers', async ({
    page,
    browser,
  }) => {
    // une société voisine, avec un fichier, tenue par l'administrateur
    await connecter(page);
    const voisine = await nouvelleSociete(page, 'Société Voisine');
    const fichier = await deposerFichier(
      page,
      voisine,
      'contrat-confidentiel.pdf',
      'application/pdf',
      pdf(['Contrat confidentiel de la société voisine']),
    );
    expect((await appeler(page, `/api/compta/fichiers/${fichier}`)).statut).toBe(200);

    // une autre personne crée son compte : sa société est créée avec lui et s'ouvre
    const client = await autreNavigateur(browser);
    const compte = compteInvente('Menuiserie des Parcours');
    const sienne = await inscrire(client.page, compte);
    expect(sienne).not.toBe(voisine);
    await expect(client.page.getByTestId('nom-societe')).toContainText('Menuiserie des Parcours');
    await expect(choixSociete(client.page).locator('option')).toHaveText([
      'Menuiserie des Parcours',
    ]);

    // l'API lui refuse tout ce qui n'est pas à lui
    const chez = (chemin: string) => appeler(client.page, '/api/compta' + chemin);
    expect((await chez(`/societes/${sienne}/dossier`)).statut).toBe(200);
    expect((await chez(`/societes/${voisine}/dossier`)).statut).toBe(403);
    expect((await chez('/societes/main/dossier')).statut).toBe(403);
    expect((await chez(`/societes/${voisine}/exports/journal?format=csv`)).statut).toBe(403);
    expect((await chez(`/societes/${voisine}/calculs`)).statut).toBe(403);
    expect((await chez(`/fichiers/${fichier}`)).statut).toBe(404);
    expect((await chez('/comptes')).statut).toBe(403);
    expect((await chez('/securite/journal')).statut).toBe(403);
    const ecriture = await appeler(
      client.page,
      `/api/compta/societes/${voisine}/reglages/societe`,
      {
        methode: 'PUT',
        corps: { nom: 'Prise par le voisin' },
      },
    );
    expect(ecriture.statut).toBe(403);
    const siennes = await chez('/societes');
    expect(siennes.statut).toBe(200);
    expect(JSON.stringify(siennes.corps)).toContain(sienne);
    expect(JSON.stringify(siennes.corps)).not.toContain(voisine);

    // le site aussi : la page de la société voisine n'existe pas pour lui
    await client.page.goto(`/s/${voisine}`);
    await expect(client.page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();
    await client.page.goto(`/s/${sienne}/societe`);
    await expect(client.page.getByRole('form', { name: 'Infos de la société' })).toBeVisible();
    await expect(
      client.page.getByRole('button', { name: 'Ajouter une autre société' }),
    ).toHaveCount(0);
    await ouvrirPage(client.page, 'Société', 'Utilisateurs et sécurité');
    await expect(client.page.getByTestId('securite')).toBeVisible();
    await expect(client.page.getByTestId('comptes')).toHaveCount(0);

    // le même e-mail ne peut pas servir deux fois
    const troisieme = await autreNavigateur(browser);
    await troisieme.page.goto('/inscription');
    await remplirInscription(troisieme.page, compte);
    await expect(refus(troisieme.page)).toHaveText('Un compte existe déjà avec cet e-mail.');
    await troisieme.contexte.close();

    // l'administrateur voit ce compte créé tout seul, et peut le retirer : sa session tombe aussitôt
    await page.goto('/admin');
    const recherche = page.getByRole('searchbox', { name: 'Chercher un compte ou une société' });
    await recherche.fill(compte.mail);
    const lignes = page.getByTestId('comptes').locator('tbody tr');
    await expect(lignes).toHaveCount(1);
    await expect(lignes).toContainText('inscrit lui-même');
    await expect(lignes).toContainText('Client');
    await expect(lignes).toContainText('Menuiserie des Parcours');
    await lignes.getByRole('link').first().click();
    await expect(page.getByTestId('infos')).toContainText(compte.mail);
    await page.getByRole('button', { name: "Modifier l'accès" }).click();
    await page.getByRole('dialog').getByRole('button', { name: "Retirer l'accès" }).click();
    await dit(page, 'Accès retiré');
    await expect(page).toHaveURL(/\/admin$/);
    await recherche.fill(compte.mail);
    await expect(page.getByTestId('comptes')).toContainText('Aucun compte trouvé');

    await client.page.reload();
    await expect(client.page).toHaveURL(/\/connexion/);
    expect(client.erreurs).toEqual([]);
    await client.contexte.close();
  });
});
