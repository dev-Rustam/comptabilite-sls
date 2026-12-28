import type { Browser, Page } from '@playwright/test';
import {
  appeler,
  autreNavigateur,
  capturer,
  connecter,
  debordement,
  dit,
  expect,
  hasard,
  message,
  nouvelleSociete,
  pret,
  silence,
  test,
} from './outils/parcours';

const MOT_DE_PASSE = 'Parapluie-Orange-3391';
const bandeau = (page: Page) => page.getByTestId('bandeau-vue');
const recherche = (page: Page) =>
  page.getByRole('searchbox', { name: 'Chercher un compte ou une société' });

/** Ouvre le profil d'un compte depuis le tableau de bord. */
async function profil(page: Page, mail: string, nom: string): Promise<void> {
  await page.goto('/admin');
  await recherche(page).fill(mail);
  const comptes = page.getByTestId('comptes');
  await expect(comptes.locator('tbody tr')).toHaveCount(1);
  await comptes.getByRole('link', { name: nom }).click();
  await expect(page.getByTestId('titre-profil')).toHaveText(nom);
}

async function creerCompte(page: Page, corps: object): Promise<void> {
  const r = await appeler(page, '/api/compta/comptes', {
    methode: 'POST',
    corps: { password: MOT_DE_PASSE, ...corps },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBe(200);
}

/** La personne invitée ouvre le lien sur son ordinateur, et crée son compte. */
async function accepter(browser: Browser, lien: string, mail: string): Promise<Page> {
  const { page } = await autreNavigateur(browser);
  await page.goto(lien);
  await expect(page.getByText(/Tu es invité dans l’équipe/)).toBeVisible();
  await page.getByLabel('E-mail (ce sera ton identifiant)').fill(mail);
  await page.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
  await page.getByLabel('Confirme le mot de passe').fill(MOT_DE_PASSE);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await page.waitForURL(/\/admin$/);
  return page;
}

// personnes, cabinets et sociétés inventés
test('« Voir comme » montre l’écran d’un client ou d’un comptable, sans rien pouvoir modifier', async ({
  page,
}) => {
  const cle = hasard();
  const societe = `Boulangerie ${cle}`;
  const client = `camille-${cle}@exemple.example`;
  const comptable = `martin-${cle}@cabinet.example`;
  await connecter(page);
  const id = await nouvelleSociete(page, societe);
  await creerCompte(page, { login: client, nom: 'Camille', role: 'client', societes: [id] });
  await creerCompte(page, {
    login: comptable,
    nom: 'Cabinet Martin',
    role: 'comptable',
    societes: [id],
  });

  // 1. depuis le profil du client, son écran exact
  await profil(page, client, 'Camille');
  await capturer(page, 'vue-1-profil');
  await page.getByRole('button', { name: 'Voir comme' }).click();
  await page.waitForURL(new RegExp(`/s/${id}$`));
  await pret(page);
  await expect(bandeau(page)).toContainText(`Tu vois l’écran de : ${societe}`);
  await expect(bandeau(page)).toContainText('Camille · client de Cabinet Martin, en lecture seule');
  await expect(page.getByRole('link', { name: 'Super admin' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toHaveCount(0);
  await capturer(page, 'vue-2-client');

  // 2. un enregistrement est refusé, avec la raison
  await page.goto(`/s/${id}/ventes`);
  await pret(page);
  await page.getByRole('button', { name: 'Nouvelle facture' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByPlaceholder('nom du client').fill('Essai');
  await fenetre.getByLabel('Désignation').fill('Pain');
  await fenetre.getByLabel('Prix unit. HT').fill('10');
  await fenetre.getByRole('button', { name: 'Créer la facture' }).click();
  await dit(page, 'Tu regardes. Pour corriger, tu ouvres le dossier avec ton propre compte.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await pret(page);
  expect(await debordement(page)).toBe(0);
  await capturer(page, 'vue-3-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });

  // 3. dans un autre onglet, l'espace du super admin reste le sien
  const autre = await page.context().newPage();
  await autre.goto('/admin');
  await expect(autre.getByTestId('chiffres')).toBeVisible();

  // 4. « Quitter » dans un onglet : l'autre, resté sur l'écran du client, ne peut plus rien faire
  const reste = await page.context().newPage();
  await reste.goto(`/s/${id}`);
  await pret(reste);
  await bandeau(page).getByRole('button', { name: 'Quitter' }).click();
  await page.waitForURL(/\/admin$/);
  await reste.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await reste.waitForURL(/\/admin$/, { timeout: 30_000 });
  await reste.close();
  await autre.close();

  // rien n'a été enregistré
  const factures = await appeler(page, `/api/compta/societes/${id}/donnees/factures`);
  expect(factures).toMatchObject({ statut: 200, corps: [] });

  // 5. le comptable : la liste de ses clients
  await profil(page, comptable, 'Cabinet Martin');
  await page.getByRole('button', { name: 'Voir comme' }).click();
  await page.waitForURL(/\/cabinet$/);
  await expect(bandeau(page)).toContainText('Tu vois l’écran de : Cabinet Martin');
  await expect(page.getByTestId('liste-clients-cabinet')).toContainText(societe);
  await capturer(page, 'vue-4-comptable');

  // 6. l'écran se referme tout seul (ici, le compte est bloqué entre-temps)
  const chef = await page.context().newPage();
  await profil(chef, comptable, 'Cabinet Martin');
  await chef.getByRole('button', { name: 'Bloquer' }).click();
  await chef.getByRole('button', { name: 'Confirmer' }).click();
  await dit(chef, 'Accès bloqué');
  await expect(chef.getByRole('button', { name: 'Voir comme' })).toHaveCount(0);
  await page.goto('/cabinet');
  await page.waitForURL(/\/admin$/);
  await expect(bandeau(page)).toHaveCount(0);

  // 7. il se retrouve parmi les bloqués, et chaque passage est au journal
  await page
    .getByRole('group', { name: 'Comptes à montrer' })
    .getByRole('button', { name: /^Bloqués/ })
    .click();
  await expect(page.getByTestId('comptes')).toContainText(comptable);
  await expect(page.getByTestId('comptes')).not.toContainText(client);
  await capturer(page, 'vue-5-bloques');
  await page.goto('/admin/securite');
  await page.getByRole('button', { name: 'Journal des connexions' }).click();
  await expect(page.getByRole('dialog')).toContainText(`écran de ${client} regardé`);
  await expect(page.getByRole('dialog')).toContainText(`écran de ${comptable} regardé`);
});

test('le super admin invite quelqu’un dans son équipe, et lui confie un geste après l’autre', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const client = `camille-${cle}@exemple.example`;
  await connecter(page);
  const id = await nouvelleSociete(page, `Fleuriste ${cle}`);
  await creerCompte(page, { login: client, nom: 'Camille', role: 'client', societes: [id] });

  await page.goto('/admin/equipe');
  await page.getByRole('button', { name: 'Inviter quelqu’un' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel(/Son nom/).fill('Noa');
  await fenetre.getByRole('checkbox', { name: /^Bloquer un compte/ }).check();
  await capturer(page, 'equipe-1-inviter');
  await fenetre.getByRole('button', { name: 'Créer l’invitation' }).click();
  const champ = fenetre.getByLabel('Adresse du lien');
  await expect(champ).toHaveValue(/\/invitation#/);
  const lien = await champ.inputValue();
  await fenetre.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(page.getByTestId('invitations-equipe')).toContainText('Noa');

  // 1. Noa voit le tableau de bord, sans les comptes du super admin ni ses boutons
  const N = await accepter(browser, lien, `noa-${cle}@equipe.example`);
  await expect(N.getByTestId('compte-espace')).toContainText('Équipe du super admin');
  await expect(N.getByTestId('chiffres')).toBeVisible();
  for (const nom of ['Créer un compte', 'Inviter un comptable', 'Ajouter une société'])
    await expect(N.getByRole('button', { name: nom })).toHaveCount(0);
  await expect(N.getByRole('link', { name: 'Mon équipe' })).toHaveCount(0);
  await capturer(N, 'equipe-2-tableau');
  await recherche(N).fill('admin');
  await expect(N.getByTestId('comptes')).toContainText('Aucun compte trouvé');
  await profil(N, client, 'Camille');
  await expect(N.getByRole('button', { name: 'Voir comme' })).toHaveCount(0);
  await expect(N.getByRole('button', { name: 'Modifier l’accès' })).toHaveCount(0);
  await expect(N.getByRole('button', { name: 'Bloquer' })).toBeVisible();
  await expect(N.getByTestId('journal')).toHaveCount(0);
  await N.getByTestId('societes').getByRole('link').click();
  await expect(N.getByRole('link', { name: 'Ouvrir la comptabilité' })).toHaveCount(0);
  await N.goto(`/s/${id}`);
  await expect(N.getByText('Page introuvable')).toBeVisible();

  // 2. un geste de plus, tout de suite
  await page.reload();
  const equipe = page.getByTestId('equipe');
  const ligne = equipe.locator('li', { hasText: `noa-${cle}@equipe.example` });
  await expect(ligne).toContainText('Bloquer un compte');
  await ligne.getByRole('button', { name: 'Ses droits' }).click();
  await fenetre.getByRole('checkbox', { name: /^Voir comme/ }).check();
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Droits enregistrés');
  await expect(ligne).toContainText('Voir comme, Bloquer un compte');
  await silence(page);
  await capturer(page, 'equipe-3-liste');

  await profil(N, client, 'Camille');
  await N.getByRole('button', { name: 'Voir comme' }).click();
  await N.waitForURL(new RegExp(`/s/${id}$`));
  await expect(bandeau(N)).toContainText(`Fleuriste ${cle}`);
  await bandeau(N).getByRole('button', { name: 'Quitter' }).click();
  await N.waitForURL(/\/admin$/);

  // 3. bloquée, elle ne revient plus
  await ligne.getByRole('button', { name: 'Bloquer', exact: true }).click();
  await ligne.getByRole('button', { name: 'Confirmer' }).click();
  await expect(message(page)).toContainText('Accès bloqué');
  await N.goto('/admin');
  await expect(N).toHaveURL(/\/connexion/);
});
