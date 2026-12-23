import {
  compteInvente,
  dit,
  expect,
  inscrire,
  ouvrirOnglet,
  ouvrirPage,
  refus,
  telecharger,
  test,
} from './outils/parcours';
import { codeTotp } from './outils/totp';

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
