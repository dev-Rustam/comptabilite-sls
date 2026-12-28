import path from 'node:path';
import type { Page } from '@playwright/test';
import { ENTREPRISE_INVENTEE, connaitre } from './outils/annuaire';
import {
  appeler,
  autreNavigateur,
  choixSociete,
  connecter,
  debordement,
  dit,
  expect,
  hasard,
  nouvelleSociete,
  ouvrirOnglet,
  silence,
  test,
} from './outils/parcours';

const MOT_DE_PASSE = 'Tournesol-Bleu-4812';
/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;

const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

const recherche = (page: Page) =>
  page.getByRole('searchbox', { name: 'Chercher un compte ou une société' });

/** Le nombre d'une tuile du tableau de bord. */
const tuile = async (page: Page, libelle: string): Promise<number> =>
  Number(
    await page
      .getByTestId('chiffres')
      .locator('div:has(> small)')
      .filter({ has: page.getByText(libelle, { exact: true }) })
      .locator('.num')
      .innerText(),
  );

test('le super admin se sépare du compte « admin », retrouve tout, et « admin » devient l’administrateur test', async ({
  page,
  browser,
}) => {
  await connaitre(ENTREPRISE_INVENTEE);
  const cle = hasard();
  const mailChef = `chef-${cle}@essai.example`;
  const mailClient = `helene-${cle}@essai.example`;

  // deux sociétés : une pour les essais, une pour une cliente
  await connecter(page);
  const essai = await nouvelleSociete(page, `Essais ${cle}`);
  const boutique = await nouvelleSociete(page, `Épicerie ${cle}`);
  await ouvrirOnglet(page, 'Société');
  await page
    .getByLabel('Retrouver ta société par son SIRET ou SIREN')
    .fill(ENTREPRISE_INVENTEE.siret);
  await expect(page.getByText("Rempli d'après le registre officiel des entreprises")).toBeVisible();
  await page.getByLabel('Nom de la société').fill(`Épicerie ${cle}`);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await dit(page, 'Informations enregistrées');

  // 1. depuis « admin », on crée le compte super admin séparé
  await page.getByRole('link', { name: 'Super admin' }).click();
  await expect(page.getByTestId('etape')).toContainText('Crée ton compte super admin');
  await capture(page, '1-tableau-admin');
  await page.getByRole('button', { name: 'Créer mon compte super admin' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel('Nom', { exact: true }).fill('Le Chef');
  await fenetre.getByLabel('E-mail ou identifiant').fill(mailChef);
  await fenetre.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
  await expect(fenetre.getByRole('combobox', { name: 'Rôle' })).toHaveValue('superadmin');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Accès enregistré');
  await expect(page.getByTestId('etape')).toContainText(`Le compte ${mailChef} est prêt`);

  // 2. il se connecte : il arrive sur son tableau de bord, dans aucune société
  const chef = await autreNavigateur(browser);
  const ecran = chef.page;
  let converti = false;
  try {
    await ecran.goto('/connexion');
    await ecran.getByLabel(/E-mail ou identifiant/).fill(mailChef);
    await ecran.getByLabel('Mot de passe').fill(MOT_DE_PASSE);
    await ecran.getByRole('button', { name: 'Se connecter' }).click();
    await expect(ecran).toHaveURL(/\/admin$/);
    await expect(ecran.getByTestId('compte-espace')).toContainText(mailChef);
    await expect(ecran.getByTestId('conseil-double-auth')).toBeVisible();
    const comptesAvant = await tuile(ecran, 'Comptes');
    const actives = await tuile(ecran, 'Sociétés actives');
    expect(comptesAvant).toBeGreaterThanOrEqual(2);
    expect(actives).toBeGreaterThanOrEqual(3);

    // 3. un compte classique, créé pour la boutique
    await recherche(ecran).fill(`epicerie ${cle}`);
    const societes = ecran.getByTestId('societes');
    await expect(societes.locator('tbody tr')).toHaveCount(1);
    await societes.getByRole('link', { name: `Épicerie ${cle}` }).click();
    await expect(ecran.getByTestId('titre-profil')).toHaveText(`Épicerie ${cle}`);
    await ecran.getByRole('button', { name: 'Créer un compte pour elle' }).click();
    const saisie = ecran.getByRole('dialog');
    await saisie.getByLabel('Nom', { exact: true }).fill('Hélène Dupré');
    await saisie.getByLabel('E-mail ou identifiant').fill(mailClient);
    await saisie.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
    await saisie.getByRole('button', { name: 'Enregistrer' }).click();
    await dit(ecran, 'Accès enregistré');
    await expect(ecran.getByTestId('comptes')).toContainText('Hélène Dupré');
    await capture(ecran, '3-profil-societe');

    // 4. « admin » devient l'administrateur test : la société de la cliente n'est pas proposée
    await ecran.getByRole('link', { name: '← Tableau de bord' }).click();
    expect(await tuile(ecran, 'Comptes')).toBe(comptesAvant + 1);
    await silence(ecran);
    await ecran.getByRole('button', { name: "En faire l'administrateur test" }).click();
    await expect(saisie.getByRole('combobox', { name: 'Rôle' })).toHaveValue('admintest');
    await expect(saisie.getByLabel(/mot de passe/i)).toHaveCount(0);
    await expect(saisie.getByRole('checkbox', { name: `Essais ${cle}` })).toBeChecked();
    await expect(saisie.getByRole('checkbox', { name: `Épicerie ${cle}` })).not.toBeChecked();
    if (CAPTURES) await ecran.screenshot({ path: path.join(CAPTURES, '4-admin-test.png') });
    converti = true;
    await saisie.getByRole('button', { name: 'Enregistrer' }).click();
    await dit(ecran, 'Accès enregistré');
    await expect(ecran.getByTestId('etape')).toHaveCount(0);

    // 5. la recherche : par e-mail, par nom, par SIREN avec des espaces
    await recherche(ecran).fill(mailClient);
    const comptes = ecran.getByTestId('comptes');
    await expect(comptes.locator('tbody tr')).toHaveCount(1);
    await expect(comptes).toContainText(`Épicerie ${cle}`);
    await recherche(ecran).fill('helene dupre');
    await expect(comptes).toContainText(mailClient);
    const siren = ENTREPRISE_INVENTEE.siret.replace(/\s/g, '').slice(0, 9);
    await recherche(ecran).fill(siren.replace(/(...)(?=.)/g, '$1 '));
    await expect(societes).toContainText(`Épicerie ${cle}`);
    await expect(comptes).toContainText(mailClient);
    await capture(ecran, '5-recherche');
    await recherche(ecran).fill('introuvable-' + cle);
    await expect(comptes).toContainText('Aucun compte trouvé');
    await expect(societes).toContainText('Aucune société trouvée');

    // 6. d'un profil à l'autre : la personne, sa société, puis la comptabilité
    await recherche(ecran).fill(mailClient);
    await comptes.locator('tbody tr').getByRole('link', { name: 'Hélène Dupré' }).click();
    await expect(ecran.getByTestId('infos')).toContainText(mailClient);
    await expect(ecran.getByTestId('infos')).toContainText('jamais');
    await capture(ecran, '6-profil-compte');
    await ecran
      .getByTestId('societes')
      .getByRole('link', { name: `Épicerie ${cle}` })
      .click();
    await expect(ecran.getByTestId('infos')).toContainText(ENTREPRISE_INVENTEE.siret);
    await ecran.getByRole('link', { name: 'Ouvrir la comptabilité' }).click();
    await expect(ecran).toHaveURL(new RegExp(`/s/${boutique}$`));
    await ecran.getByRole('link', { name: 'Super admin' }).click();
    await expect(ecran).toHaveURL(/\/admin$/);

    // 7. l'administrateur test : ses sociétés seulement, avec toutes les fonctions
    await page.reload();
    await expect(page).toHaveURL(/\/connexion/);
    await connecter(page);
    await expect(page.getByText('Administrateur test')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Super admin' })).toHaveCount(0);
    await expect(choixSociete(page).locator('option', { hasText: `Essais ${cle}` })).toHaveCount(1);
    await expect(choixSociete(page).locator('option', { hasText: `Épicerie ${cle}` })).toHaveCount(
      0,
    );
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();
    await page.goto(`/s/${boutique}`);
    await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();
    expect((await appeler(page, `/api/compta/societes/${boutique}/dossier`)).statut).toBe(403);
    expect((await appeler(page, '/api/compta/administration')).statut).toBe(403);
    await page.goto(`/s/${essai}`);
    const neuve = await nouvelleSociete(page, `Neuve ${cle}`);
    expect((await appeler(page, `/api/compta/societes/${neuve}/dossier`)).statut).toBe(200);
    await capture(page, '7-administrateur-test');

    // 8. sur téléphone, rien ne dépasse
    await ecran.setViewportSize({ width: 390, height: 844 });
    const { corps } = await appeler(ecran, '/api/compta/administration/recherche', {
      methode: 'POST',
      corps: { q: mailClient },
    });
    const client = (corps as { comptes: { id: string }[] }).comptes[0]?.id ?? '';
    for (const [nom, adresse, bloc] of [
      ['tableau', '/admin', 'comptes'],
      ['profil-compte', `/admin/comptes/${client}`, 'journal'],
      ['profil-societe', `/admin/societes/${boutique}`, 'comptes'],
      ['securite', '/admin/securite', 'securite'],
    ] as const) {
      await ecran.goto(adresse);
      await expect(ecran.getByTestId(bloc)).toBeVisible();
      expect(await debordement(ecran), `sur téléphone, ${adresse} dépasse en largeur`).toBe(0);
      await capture(ecran, `8-telephone-${nom}`);
    }
    expect(chef.erreurs).toEqual([]);
  } finally {
    // les autres parcours se servent du compte « admin » : il retrouve ses droits
    if (converti) {
      const rendu = await appeler(ecran, '/api/compta/comptes', {
        methode: 'POST',
        corps: { login: 'admin', nom: '', role: 'superadmin', societes: [] },
      });
      expect(rendu.statut).toBe(200);
    }
    await chef.contexte.close();
  }

  // et retire le super admin de ce parcours
  await connecter(page);
  for (const mail of [mailChef, mailClient]) {
    const r = await appeler(page, '/api/compta/comptes/' + encodeURIComponent(mail), {
      methode: 'DELETE',
    });
    expect(r.statut).toBe(200);
  }
});
