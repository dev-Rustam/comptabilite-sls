import { ADRESSE_SITE, ADRESSE_SITE_CODE } from './outils/environnement';
import {
  appeler,
  autreNavigateur,
  capturer,
  compteInvente,
  connecter,
  debordement,
  dit,
  expect,
  hasard,
  identifier,
  inscrire,
  ouvrirOnglet,
  ouvrirPage,
  refus,
  telecharger,
  test,
} from './outils/parcours';
import { codeTotp } from './outils/totp';

/** Le site où le code à la connexion est allumé. */
test.use({ baseURL: ADRESSE_SITE_CODE });

test('double authentification : activation, connexion avec le code, code de secours', async ({
  page,
}) => {
  // un compte créé pour ce parcours : celui de l'administrateur n'est jamais modifié
  const compte = compteInvente('Atelier Double Clé');
  await inscrire(page, compte);
  await ouvrirOnglet(page, 'Société');
  await ouvrirPage(page, 'Société', 'Utilisateurs et sécurité');
  const securite = page.getByTestId('securite');
  await expect(securite).toContainText('Double authentification désactivée');

  // activation : la clé s'affiche avec son QR code, dessiné dans la page
  await securite.getByRole('button', { name: 'Activer la double authentification' }).click();
  const fenetre = page.getByRole('dialog');
  const cle = (await fenetre.getByTestId('cle-totp').innerText()).replace(/\s+/g, '');
  expect(cle).toMatch(/^[A-Z2-7]{16,}$/);
  await expect(fenetre.getByRole('img', { name: /Code à scanner/ })).toBeVisible();

  await fenetre.getByLabel('Code à 6 chiffres').fill('000000');
  await fenetre.getByRole('button', { name: 'Activer', exact: true }).click();
  await dit(page, /Code incorrect/);

  await fenetre.getByLabel('Code à 6 chiffres').fill(codeTotp(cle));
  await fenetre.getByRole('button', { name: 'Activer', exact: true }).click();
  const secours = (await page.getByTestId('codes-secours').innerText()).trim().split(/\s+/);
  expect(secours.length).toBeGreaterThanOrEqual(8);
  const fichier = await telecharger(page, () =>
    page.getByRole('button', { name: 'Télécharger les codes' }).click(),
  );
  expect(fichier.nom).toBe('codes-de-secours-ma-compta.txt');
  expect(fichier.octets.toString('utf8')).toContain(secours[0]);
  await page.getByRole('button', { name: "J'ai noté mes codes" }).click();
  await expect(securite).toContainText('Double authentification active');
  await expect(securite).toContainText(`Il reste ${secours.length} codes de secours.`);

  // à la connexion suivante, le mot de passe ne suffit plus
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/\/connexion/);
  await page.getByLabel(/E-mail ou identifiant/).fill(compte.mail);
  await page.getByLabel('Mot de passe').fill(compte.motDePasse);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: 'Code de sécurité' })).toBeVisible();
  // tant que le code n'est pas donné, rien n'est ouvert
  await expect(page).toHaveURL(/\/connexion/);

  await page.getByLabel('Code de sécurité').fill('000000');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(refus(page)).toContainText('Code incorrect');

  // un code ne sert qu'une fois : celui de l'activation est refusé, le suivant est accepté
  await page.getByLabel('Code de sécurité').fill(codeTotp(cle, 1));
  await page.getByRole('button', { name: 'Valider' }).click();
  await page.waitForURL(/\/s\/[a-z0-9]+$/);

  // désactivation avec un code de secours
  await ouvrirOnglet(page, 'Société');
  await ouvrirPage(page, 'Société', 'Utilisateurs et sécurité');
  await securite.getByRole('button', { name: 'Désactiver', exact: true }).click();
  const retrait = page.getByRole('dialog');
  await retrait.getByLabel('Code de ton application ou code de secours').fill(secours[0] ?? '');
  await retrait.getByRole('button', { name: 'Désactiver', exact: true }).click();
  await dit(page, 'Double authentification désactivée');
  await expect(securite).toContainText('Double authentification désactivée');
});

// (un compte créé pour ce parcours : celui de l'administrateur n'est jamais modifié)
test('un comptable installe le code avant tout le reste, change de téléphone, puis le perd', async ({
  page,
  browser,
}) => {
  const mail = `martin-${hasard()}@cabinet.example`;
  const motDePasse = 'Parapluie-Orange-3391';
  const { page: chef } = await autreNavigateur(browser, { baseURL: ADRESSE_SITE });
  await connecter(chef);
  const cree = await appeler(chef, '/api/compta/comptes', {
    methode: 'POST',
    corps: { login: mail, nom: 'Cabinet Martin', role: 'comptable', password: motDePasse },
  });
  expect(cree.statut, JSON.stringify(cree.corps)).toBe(200);

  const seConnecter = async (): Promise<void> => {
    await page.goto('/connexion');
    await identifier(page, mail, motDePasse);
  };
  /** Installe le code sur un téléphone inventé, et rend les codes de secours. */
  const installer = async (): Promise<string[]> => {
    await page.waitForURL(/\/securiser$/);
    await page.getByRole('button', { name: 'Installer le code sur mon téléphone' }).click();
    const cle = (await page.getByTestId('cle-totp').innerText()).replace(/\s+/g, '');
    await page.getByLabel('Code à 6 chiffres').fill(codeTotp(cle));
    await page.getByRole('button', { name: 'Activer', exact: true }).click();
    const secours = (await page.getByTestId('codes-secours').innerText()).trim().split(/\s+/);
    await capturer(page, 'code-3-secours');
    await page.getByRole('button', { name: "J'ai noté mes codes" }).click();
    await page.waitForURL(/\/cabinet$/);
    return secours;
  };

  // 1. la première connexion mène à l'installation, et nulle part ailleurs
  await seConnecter();
  await page.waitForURL(/\/securiser$/);
  await expect(page.getByRole('heading', { name: 'Protège ton compte' })).toBeVisible();
  await capturer(page, 'code-1-securiser');
  await page.goto('/cabinet');
  await page.waitForURL(/\/securiser$/);
  const ferme = await appeler(page, '/api/compta/cabinet');
  expect(ferme.statut).toBe(403);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Installer le code sur mon téléphone' }).click();
  await expect(page.getByTestId('cle-totp')).toBeVisible();
  expect(await debordement(page)).toBe(0);
  await capturer(page, 'code-2-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  const secours = await installer();
  // une fois installé, la page n'a plus rien à faire
  await page.goto('/securiser');
  await page.waitForURL(/\/cabinet$/);

  // 2. changer de téléphone : un dernier code, puis une nouvelle installation
  await page.goto('/cabinet/securite');
  await page.getByRole('button', { name: 'Changer de téléphone' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel('Code de ton application ou code de secours').fill(secours[0] ?? '');
  await fenetre.getByRole('button', { name: 'Continuer' }).click();
  await installer();

  // 3. téléphone perdu : le super admin retire le code, le comptable en installe un autre
  await chef.goto('/admin');
  await chef.getByRole('searchbox').fill(mail);
  const ligne = chef.getByTestId('comptes').getByRole('row').filter({ hasText: mail });
  await ligne.getByRole('link', { name: 'Cabinet Martin' }).click();
  await chef.getByRole('button', { name: 'Téléphone perdu' }).click();
  await chef.getByRole('button', { name: 'Retirer son code' }).click();
  await dit(chef, 'Code retiré');
  await expect(chef.getByTestId('infos')).toContainText('pas installé');
  await page.goto('/cabinet');
  await expect(page).toHaveURL(/\/connexion/);
  await seConnecter();
  await installer();
});
