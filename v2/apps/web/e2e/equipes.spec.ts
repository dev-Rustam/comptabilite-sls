import path from 'node:path';
import type { Browser, Page } from '@playwright/test';
import {
  appeler,
  autreNavigateur,
  connecter,
  connecterComptable,
  debordement,
  dit,
  expect,
  hasard,
  pret,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

const MOT_DE_PASSE = 'Parapluie-Orange-3391';
const ORDINATEUR = { width: 1280, height: 800 };
const TELEPHONE = { width: 390, height: 844 };
const onglets = (page: Page): Promise<string[]> =>
  page.getByRole('navigation', { name: 'Onglets' }).getByRole('link').allInnerTexts();

/** Le lien que la fenêtre d'invitation vient d'afficher. */
async function lienCree(page: Page): Promise<string> {
  const champ = page.getByTestId('lien-neuf').getByLabel('Adresse du lien');
  await expect(champ).toHaveValue(/\/invitation#/);
  return champ.inputValue();
}

/** La personne invitée ouvre le lien sur son ordinateur, et crée son compte. */
async function accepter(
  browser: Browser,
  lien: string,
  mail: string,
  attendu: RegExp,
): Promise<Page> {
  const { page } = await autreNavigateur(browser);
  await page.goto(lien);
  await expect(page.getByText(attendu)).toBeVisible();
  await page.getByLabel('E-mail (ce sera ton identifiant)').fill(mail);
  await page.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
  await page.getByLabel('Confirme le mot de passe').fill(MOT_DE_PASSE);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  return page;
}

// personnes, cabinets et sociétés inventés
test('le comptable et le client ouvrent chacun des comptes à leur équipe', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const cle = hasard();
  const mail = `martin-${cle}@cabinet.example`;
  const societe = `Boulangerie ${cle}`;
  const autre = `Garage ${cle}`;
  await connecter(page);
  const cree = await appeler(page, '/api/compta/comptes', {
    methode: 'POST',
    corps: {
      login: mail,
      nom: 'Cabinet Martin',
      role: 'comptable',
      password: MOT_DE_PASSE,
      societes: [],
    },
  });
  expect(cree.statut, JSON.stringify(cree.corps)).toBe(200);
  const { page: M } = await autreNavigateur(browser);
  await connecterComptable(M, mail, MOT_DE_PASSE);
  const dossier = async (nom: string): Promise<string> =>
    (
      (await appeler(M, '/api/compta/cabinet/clients', { methode: 'POST', corps: { nom } }))
        .corps as { id: string }
    ).id;
  const id = await dossier(societe);
  await dossier(autre);

  // 1. le comptable invite une personne pour la paie
  await M.goto('/cabinet/equipe');
  await expect(M.getByText('Pas encore de collaborateur')).toBeVisible();
  await M.getByRole('button', { name: 'Inviter un collaborateur' }).click();
  const fenetre = M.getByRole('dialog');
  await fenetre.getByLabel(/Son nom/).fill('Alix Paie');
  await fenetre.getByRole('button', { name: /^Paie/ }).click();
  await capture(M, '1-inviter-collaborateur');
  await fenetre.getByRole('button', { name: 'Créer l’invitation' }).click();
  const lien = await lienCree(M);
  await fenetre.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(M.getByTestId('invitations-equipe')).toContainText('Alix Paie');

  // elle crée son compte, et ne voit encore aucun client
  const A = await accepter(
    browser,
    lien,
    `alix-${cle}@cabinet.example`,
    /Cabinet Martin t’invite dans son équipe/,
  );
  await A.waitForURL(/\/cabinet$/);
  await expect(A.getByText('Ton comptable ne t’a pas encore confié de client')).toBeVisible();
  await expect(A.getByRole('link', { name: 'Mon équipe' })).toHaveCount(0);

  // 2. il lui confie un dossier sur les deux
  await M.reload();
  const equipe = M.getByTestId('equipe');
  await expect(equipe).toContainText(/Alix Paie.*Paie.*aucun client pour l’instant/s);
  await equipe.getByRole('button', { name: 'Ses clients' }).click();
  await fenetre.getByRole('checkbox', { name: societe }).check();
  await capture(M, '2-confier-clients');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(M, 'Clients enregistrés');
  await expect(equipe).toContainText(societe);
  await silence(M);
  await capture(M, '3-equipe');
  await M.setViewportSize(TELEPHONE);
  expect(await debordement(M)).toBe(0);
  await capture(M, '4-equipe-telephone');
  await M.setViewportSize(ORDINATEUR);

  // elle ouvre ce dossier : la paie, et rien d'autre
  await A.reload();
  const liste = A.getByTestId('liste-clients-cabinet');
  await expect(liste).toContainText(societe);
  await expect(liste).not.toContainText(autre);
  await capture(A, '5-clients-du-collaborateur');
  await A.getByRole('link', { name: 'Ouvrir le dossier' }).click();
  await A.waitForURL(new RegExp(`/s/${id}/social$`));
  await pret(A);
  expect(await onglets(A)).toEqual(['Social']);
  await expect(A.getByRole('button', { name: 'Nouveau salarié' })).toBeVisible();
  await A.goto(`/s/${id}/banque`);
  await expect(A.getByText('Cette page n’est pas ouverte pour toi')).toBeVisible();

  // 3. le client ouvre un compte à son vendeur
  const invitation = await appeler(M, '/api/compta/cabinet/invitations', {
    methode: 'POST',
    corps: { societeId: id, nom: 'Camille Essai' },
  });
  const { jeton } = invitation.corps as { jeton: string };
  const C = await accepter(
    browser,
    `/invitation#${jeton}`,
    `camille-${cle}@essai.example`,
    /Cabinet Martin t’invite à ouvrir le dossier/,
  );
  await C.waitForURL(new RegExp(`/s/${id}$`));
  await pret(C);
  await C.getByRole('link', { name: 'Mon compte' }).click();
  const sienne = C.getByTestId('equipe-client');
  await sienne.getByRole('button', { name: 'Inviter quelqu’un' }).click();
  const choix = C.getByRole('dialog');
  await choix.getByLabel(/Son nom/).fill('Noa Vendeur');
  await choix.getByRole('button', { name: /^Vendeur/ }).click();
  await capture(C, '6-inviter-sous-compte');
  await choix.getByRole('button', { name: 'Créer l’invitation' }).click();
  const V = await accepter(
    browser,
    await lienCree(C),
    `noa-${cle}@essai.example`,
    /Camille Essai t’invite à ouvrir le dossier/,
  );
  await V.waitForURL(new RegExp(`/s/${id}/ventes$`));
  await pret(V);
  expect(await onglets(V)).toEqual(['Factures et devis']);
  await V.getByRole('link', { name: 'Mon compte' }).click();
  await expect(V.getByTestId('acces-donne')).toContainText('Camille Essai');
  await expect(V.getByTestId('equipe-client')).toHaveCount(0);
  await capture(V, '7-compte-du-vendeur');

  // le comptable voit ce compte chez son client, et qui l'a ouvert
  await M.goto('/cabinet');
  await M.getByRole('button', { name: societe }).click();
  await expect(M.getByTestId('comptes-client')).toContainText(
    'Compte ouvert par Camille Essai, qui choisit ses autorisations',
  );
  await capture(M, '8-comptes-du-client');

  // 4. le client le bloque : rien n'est effacé, et la porte se ferme tout de suite
  await C.reload();
  await expect(sienne.getByTestId('sous-comptes')).toContainText(/Noa Vendeur.*Vendeur/s);
  await sienne.getByRole('button', { name: 'Bloquer' }).click();
  await sienne.getByRole('button', { name: 'Confirmer' }).click();
  await dit(C, 'Accès bloqué');
  await expect(sienne.getByRole('button', { name: 'Débloquer' })).toBeVisible();
  await silence(C);
  await capture(C, '9-equipe-du-client');
  expect((await appeler(V, `/api/compta/societes/${id}/dossier`)).statut).toBe(403);
});
