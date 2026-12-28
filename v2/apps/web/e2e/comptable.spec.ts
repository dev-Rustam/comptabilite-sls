import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  appeler,
  autreNavigateur,
  choixSociete,
  compteInvente,
  connecter,
  connecterComptable,
  debordement,
  dit,
  expect,
  hasard,
  identifier,
  inscrire,
  ouvrirOnglet,
  ouvrirPage,
  pret,
  societeOuverte,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

const MOT_DE_PASSE = 'Parapluie-Orange-3391';
const clients = (page: Page) => page.getByTestId('liste-clients-cabinet').locator('tbody tr');

/** Le lien que la fenêtre d'invitation vient de montrer. */
async function lienNeuf(page: Page): Promise<string> {
  const lien = await page.getByTestId('lien-neuf').getByLabel('Adresse du lien').inputValue();
  // le jeton est après le « # » : il ne part dans aucun journal
  expect(lien).toMatch(/\/invitation#[\w-]{43}$/);
  return lien;
}

async function remplir(page: Page, saisie: Record<string, string>): Promise<void> {
  for (const [champ, valeur] of Object.entries(saisie)) await page.getByLabel(champ).fill(valeur);
  await page.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
  await page.getByLabel('Confirme le mot de passe').fill(MOT_DE_PASSE);
}

// personnes, cabinets et sociétés inventés
test('un comptable invité crée un dossier, invite son client, suit ce qui manque, puis la société change de comptable', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const mailMartin = `martin-${cle}@cabinet.example`;
  const mailDurand = `durand-${cle}@cabinet.example`;
  const mailCamille = `camille-${cle}@essai.example`;
  const boulangerie = `Boulangerie ${cle}`;

  // 1. le super administrateur invite un comptable
  await connecter(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Inviter un comptable' }).click();
  const invite = page.getByRole('dialog', { name: 'Inviter un comptable' });
  await invite.getByLabel('Nom du comptable ou du cabinet').fill('Cabinet Martin');
  await invite.getByRole('button', { name: 'Créer l’invitation' }).click();
  await expect(invite.getByTestId('lien-neuf')).toContainText(
    'Invitation prête pour Cabinet Martin',
  );
  await expect(invite.getByTestId('liens-ouverts')).toContainText('Cabinet Martin');
  await capture(page, '1-inviter-comptable');
  const lienComptable = await lienNeuf(page);
  await invite.getByRole('button', { name: 'Fermer' }).click();

  // 2. il crée son compte : son nom est déjà là, il choisit son mot de passe
  const martin = await autreNavigateur(browser);
  const M = martin.page;
  await M.goto(lienComptable);
  await expect(M.getByRole('heading', { name: 'Ton compte comptable' })).toBeVisible();
  await expect(M.getByLabel('Ton nom')).toHaveValue('Cabinet Martin');
  await expect(M.getByLabel('Nom de ta société')).toHaveCount(0);
  await capture(M, '2-compte-comptable');
  await remplir(M, { 'E-mail (ce sera ton identifiant)': mailMartin });
  await M.getByRole('button', { name: 'Créer mon compte' }).click();
  await M.waitForURL(/\/cabinet$/);
  await expect(M.getByText('Pas encore de client')).toBeVisible();
  await capture(M, '3-sans-client');

  // 3. il crée un dossier ; l'invitation du client s'ouvre dans la foulée
  await M.getByRole('button', { name: 'Nouveau client' }).click();
  await M.getByRole('dialog').getByLabel('Nom de la société').fill(boulangerie);
  await M.getByRole('dialog').getByRole('button', { name: 'Créer le dossier' }).click();
  await dit(M, 'Dossier créé');
  const inviter = M.getByRole('dialog', { name: `Inviter ${boulangerie}` });
  await inviter.getByLabel('Pour qui ?').fill('Camille Essai');
  await inviter.getByRole('button', { name: 'Créer l’invitation' }).click();
  await expect(inviter.getByTestId('lien-neuf')).toContainText('Camille Essai');
  await capture(M, '4-inviter-client');
  const lienClient = await lienNeuf(M);
  await inviter.getByRole('button', { name: 'Fermer' }).click();
  await expect(clients(M)).toHaveCount(1);
  await expect(clients(M)).toContainText('invitation envoyée');
  await expect(clients(M)).toContainText('Rien à voir');

  // 4. le client, sur son téléphone : il choisit son mot de passe et ouvre son dossier
  const camille = await autreNavigateur(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const C = camille.page;
  await C.goto(lienClient);
  await expect(
    C.getByText(`Cabinet Martin t’invite à ouvrir le dossier « ${boulangerie} »`),
  ).toBeVisible();
  expect(await debordement(C)).toBe(0);
  await capture(C, '5-compte-client-telephone');
  await remplir(C, { 'E-mail (ce sera ton identifiant)': mailCamille });
  await C.getByRole('button', { name: 'Créer mon compte' }).click();
  await C.waitForURL(/\/s\/[a-z0-9]+$/);
  await pret(C);
  const societe = societeOuverte(C);
  await expect(C.getByTestId('nom-societe')).toContainText(boulangerie);
  await expect(C.getByRole('link', { name: 'Mes clients' })).toHaveCount(0);
  await C.getByRole('link', { name: 'Mon compte' }).click();
  await expect(C.getByTestId('mon-comptable')).toContainText('Ton comptable : Cabinet Martin');
  await capture(C, '6-ton-comptable-telephone');
  // les pages du comptable n'existent pas pour lui, et l'API les lui refuse
  await C.goto('/cabinet');
  await expect(C.getByText(/introuvable|n’existe pas/i).first()).toBeVisible();
  expect((await appeler(C, '/api/compta/cabinet')).statut).toBe(403);
  // le lien a servi : il ne marche plus
  const curieux = await autreNavigateur(browser);
  await curieux.page.goto(lienClient);
  await expect(curieux.page.getByRole('alert').first()).toContainText('Ce lien ne marche plus');
  await capture(curieux.page, '7-lien-fini');
  expect(curieux.erreurs).toEqual([]);
  await curieux.contexte.close();

  // 5. une dépense sans facture arrive : le comptable la voit dans sa liste, et l'ouvre d'un clic
  const jour = new Date().toISOString().slice(0, 10);
  const r = await appeler(M, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        {
          op: 'ajouter',
          collection: 'banque',
          donnees: { date: jour, libelle: 'CB FARINE INVENTEE', montant: -120 },
        },
      ],
    },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300);
  await M.reload();
  await expect(clients(M)).toContainText('Camille Essai');
  await expect(clients(M)).toContainText(/\d points?/);
  await capture(M, '8-mes-clients');
  await M.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(M)).toBe(0);
  await capture(M, '9-mes-clients-telephone');
  await M.setViewportSize({ width: 1280, height: 800 });
  await clients(M).getByRole('button', { name: boulangerie }).click();
  const detail = M.getByRole('dialog', { name: boulangerie });
  await expect(detail.getByTestId('comptes-client')).toContainText(mailCamille);
  await capture(M, '10-detail-client');
  await detail.getByRole('link', { name: /1 dépense sans facture/ }).click();
  await expect(M).toHaveURL(new RegExp(`/s/${societe}/justificatifs`));
  await pret(M);
  await M.getByRole('link', { name: 'Mes clients' }).click();
  await expect(M).toHaveURL(/\/cabinet$/);

  // 6. le super administrateur confie la société à un autre comptable
  const cree = await appeler(page, '/api/compta/comptes', {
    methode: 'POST',
    corps: {
      login: mailDurand,
      nom: 'Cabinet Durand',
      role: 'comptable',
      password: MOT_DE_PASSE,
      societes: [],
    },
  });
  expect(cree.statut, JSON.stringify(cree.corps)).toBe(200);
  await page.goto(`/admin/societes/${societe}`);
  const carte = page.getByTestId('comptable');
  await expect(carte).toContainText('Cabinet Martin');
  await capture(page, '11-profil-societe');
  await carte.getByRole('button', { name: 'Changer de comptable' }).click();
  const choix = page.getByRole('dialog');
  await choix
    .getByRole('combobox', { name: 'Comptable' })
    .selectOption({ label: `Cabinet Durand · ${mailDurand}` });
  await expect(choix.getByTestId('perdent-acces')).toContainText(
    'Cabinet Martin n’ouvrira plus ce dossier',
  );
  await capture(page, '12-changer-comptable');
  await choix.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Comptable enregistré');
  await expect(carte).toContainText('Cabinet Durand');

  await M.reload();
  await expect(M.getByText('Pas encore de client')).toBeVisible();
  expect((await appeler(M, `/api/compta/societes/${societe}/dossier`)).statut).toBe(403);
  const durand = await autreNavigateur(browser);
  await connecterComptable(durand.page, mailDurand, MOT_DE_PASSE);
  await expect(clients(durand.page)).toContainText(boulangerie);
  // le client garde son dossier
  await C.goto(`/s/${societe}`);
  await pret(C);
  await expect(C.getByTestId('nom-societe')).toContainText(boulangerie);

  for (const v of [martin, camille, durand]) {
    expect(v.erreurs).toEqual([]);
    await v.contexte.close();
  }
});

test('une entreprise déjà inscrite se connecte depuis l’invitation et confie son dossier', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const mail = `leroy-${cle}@cabinet.example`;
  await connecter(page);
  const cree = await appeler(page, '/api/compta/comptes', {
    methode: 'POST',
    corps: {
      login: mail,
      nom: 'Cabinet Leroy',
      role: 'comptable',
      password: MOT_DE_PASSE,
      societes: [],
    },
  });
  expect(cree.statut, JSON.stringify(cree.corps)).toBe(200);

  // l'entreprise existe déjà, sans comptable
  const compte = compteInvente(`Menuiserie ${cle}`);
  const patron = await autreNavigateur(browser);
  const P = patron.page;
  const societe = await inscrire(P, compte);
  await P.getByRole('button', { name: 'Se déconnecter' }).click();
  await P.waitForURL(/\/connexion$/);

  const leroy = await autreNavigateur(browser);
  const L = leroy.page;
  await connecterComptable(L, mail, MOT_DE_PASSE);
  await L.getByRole('button', { name: 'Inviter un client déjà inscrit' }).click();
  await L.getByRole('dialog').getByLabel('Pour qui ?').fill(compte.nom);
  await L.getByRole('dialog').getByRole('button', { name: 'Créer l’invitation' }).click();
  const lien = await lienNeuf(L);
  await L.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
  await expect(L.getByTestId('invitations-libres')).toContainText(compte.nom);

  // il ouvre le lien, se connecte sur place, et choisit de confier sa société
  await P.goto(lien);
  await expect(P.getByLabel('Nom de ta société')).toBeVisible();
  await P.getByRole('button', { name: 'J’ai déjà un compte' }).click();
  await identifier(P, compte.mail, compte.motDePasse);
  await expect(P.getByText(`Tu es connecté avec ${compte.nom}.`)).toBeVisible();
  await expect(P.getByText('Cabinet Leroy verra tout le dossier de ta société')).toBeVisible();
  await capture(P, '20-confier');
  await P.getByRole('button', { name: 'Confier cette société à Cabinet Leroy' }).click();
  await P.waitForURL(new RegExp(`/s/${societe}$`));
  await pret(P);
  await ouvrirOnglet(P, 'Société');
  await ouvrirPage(P, 'Société', 'Utilisateurs et sécurité');
  await expect(P.getByTestId('mon-comptable')).toContainText('Cabinet Leroy');

  await L.reload();
  await expect(L.getByTestId('invitations-libres')).toHaveCount(0);
  await expect(clients(L)).toContainText(compte.societe);
  // il retire l'accès du compte client, puis l'invite de nouveau : le dossier n'a pas bougé
  await clients(L).getByRole('button', { name: compte.societe }).click();
  const detail = L.getByRole('dialog');
  await detail.getByRole('button', { name: 'Retirer l’accès' }).click();
  await detail.getByRole('button', { name: 'Confirmer' }).click();
  await dit(L, 'Accès retiré');
  await expect(detail).toContainText('Ton client n’a pas encore de compte');
  expect((await appeler(P, `/api/compta/societes/${societe}/dossier`)).statut).toBe(403);
  await silence(L);
  await detail.getByRole('button', { name: 'Inviter' }).click();
  await L.getByRole('dialog').getByRole('button', { name: 'Créer l’invitation' }).click();
  const retour = await lienNeuf(L);
  await P.goto(retour);
  await P.getByRole('button', { name: 'Ouvrir ce dossier avec mon compte' }).click();
  await P.waitForURL(new RegExp(`/s/${societe}$`));
  await pret(P);
  // une seule société : rien à choisir
  await expect(choixSociete(P)).toHaveCount(0);
  await expect(P.getByTestId('nom-societe')).toContainText(compte.societe);

  for (const v of [patron, leroy]) {
    expect(v.erreurs).toEqual([]);
    await v.contexte.close();
  }
});
