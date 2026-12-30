import type { Browser, Locator, Page } from '@playwright/test';
import {
  appeler,
  autreNavigateur,
  capturer,
  connecter,
  debordement,
  dit,
  expect,
  hasard,
  identifier,
  nouvelleSociete,
  pret,
  test,
} from './outils/parcours';

// personnes et sociétés inventées
const MOT_DE_PASSE = 'Parapluie-Orange-3391';
const SUPPORT = '/api/compta/administration/support';
/** Une vraie petite image : un carré vert. */
const CAPTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAFklEQVR42mPY8fXCf0oww6gBowYMFwMAPS8PEJkNSmkAAAAASUVORK5CYII=',
  'base64',
);

const aide = (page: Page): Locator => page.getByRole('dialog', { name: 'Aide' });
const bouton = (page: Page): Locator => page.getByTestId('bouton-aide');
const bulles = (cadre: Page | Locator): Locator => cadre.getByTestId('message-support');
const questions = (page: Page): Locator => page.getByTestId('conversations').getByRole('listitem');

async function creerCompte(page: Page, corps: object): Promise<void> {
  const r = await appeler(page, '/api/compta/comptes', {
    methode: 'POST',
    corps: { password: MOT_DE_PASSE, ...corps },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBe(200);
}

/** Des réglages où quelqu'un répond toujours (ou jamais) : le parcours ne dépend pas de l'heure. */
async function horaires(page: Page, absent: boolean, message = ''): Promise<void> {
  const r = await appeler(page, `${SUPPORT}/reglages`, {
    methode: 'PUT',
    corps: {
      horaires: { jours: [1, 2, 3, 4, 5, 6, 7], de: '00:00', a: '23:59' },
      absent,
      message,
      adresses: [],
      site: '',
    },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBe(200);
}

/** Une personne de l'équipe du super administrateur, connectée sur son ordinateur. */
async function membre(
  page: Page,
  browser: Browser,
  nom: string,
  droits: Record<string, boolean>,
): Promise<Page> {
  const r = await appeler(page, '/api/compta/administration/equipe/invitations', {
    methode: 'POST',
    corps: {
      nom,
      droits: {
        support: false,
        voirComme: false,
        inviter: false,
        bloquer: false,
        journal: false,
        ...droits,
      },
    },
  });
  const { jeton } = r.corps as { jeton: string };
  const { page: sienne } = await autreNavigateur(browser);
  await sienne.goto(`/invitation#${jeton}`);
  await sienne.getByLabel('Ton nom').fill(nom);
  await sienne
    .getByLabel('E-mail (ce sera ton identifiant)')
    .fill(`equipe-${hasard()}@exemple.example`);
  await sienne.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
  await sienne.getByLabel('Confirme le mot de passe').fill(MOT_DE_PASSE);
  await sienne.getByRole('button', { name: 'Créer mon compte' }).click();
  await sienne.waitForURL(/\/admin$/);
  return sienne;
}

test('un client demande de l’aide avec une capture, le super admin répond, puis c’est réglé', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const client = `camille-${cle}@exemple.example`;
  await connecter(page);
  await horaires(page, false);
  const societe = await nouvelleSociete(page, `Boulangerie ${cle}`);
  await creerCompte(page, {
    login: `martin-${cle}@cabinet.example`,
    nom: 'Cabinet Martin',
    role: 'comptable',
    societes: [societe],
  });
  await creerCompte(page, { login: client, nom: 'Camille', role: 'client', societes: [societe] });
  // le super administrateur répond : il n'a pas de bouton « Aide »
  await expect(bouton(page)).toHaveCount(0);

  // 1. Camille écrit depuis ses ventes ; le chat la renvoie vers son comptable pour la comptabilité
  const { page: camille } = await autreNavigateur(browser);
  await connecter(camille, client, MOT_DE_PASSE);
  await camille.goto(`/s/${societe}/ventes`);
  await pret(camille);
  await bouton(camille).click();
  await expect(aide(camille)).toContainText('Nous sommes là.');
  await expect(aide(camille).getByTestId('rappel-comptable')).toContainText(
    'écris plutôt à ton comptable, Cabinet Martin',
  );
  await capturer(camille, 'support-1-aide');
  const champ = aide(camille).getByLabel('Ta question');
  await expect(aide(camille).getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await champ.fill('Bonjour, je ne retrouve plus la facture de mars. Où est-elle ?');
  await aide(camille).getByLabel('Capture à joindre').setInputFiles({
    name: 'écran.png',
    mimeType: 'image/png',
    buffer: CAPTURE,
  });
  await expect(aide(camille).getByTestId('capture-jointe')).toContainText('écran.png');
  // ce qui est écrit reste là si on ferme le panneau
  await camille.keyboard.press('Escape');
  await expect(aide(camille)).toHaveCount(0);
  await expect(bouton(camille)).toBeFocused();
  await bouton(camille).click();
  await expect(champ).toHaveValue(/facture de mars/);
  await aide(camille).getByLabel('Capture à joindre').setInputFiles({
    name: 'écran.png',
    mimeType: 'image/png',
    buffer: CAPTURE,
  });
  await expect(aide(camille).getByTestId('capture-jointe')).toBeVisible();
  await champ.press('Enter');
  await expect(bulles(aide(camille))).toHaveCount(1);
  await expect(bulles(aide(camille)).getByRole('img', { name: 'écran.png' })).toBeVisible();
  await camille.keyboard.press('Escape');

  // 2. côté super admin : le chiffre, la question, et d'où elle vient
  await page.goto('/admin');
  const onglet = page.getByRole('link', { name: /^Support/ });
  await expect(onglet.getByTestId('compteur-support')).toContainText('1');
  await onglet.click();
  await page.waitForURL(/\/admin\/support$/);
  await expect(onglet).toHaveAttribute('aria-current', 'page');
  await expect(questions(page)).toHaveCount(1);
  await expect(questions(page).first()).toContainText('attend depuis');
  await questions(page).first().getByRole('link').click();
  await page.waitForURL(/\/admin\/support\/[a-z0-9]+$/);
  await expect(page.getByTestId('qui-ecrit')).toHaveText('Camille');
  await expect(page.getByTestId('contexte')).toHaveText(
    // (toHaveText traite l'espace insécable comme un espace)
    `Client · Boulangerie ${cle} · écrit depuis « Ventes »`,
  );
  const image = bulles(page).getByRole('img', { name: 'écran.png' });
  await expect(image).toBeVisible();
  expect(await image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Voir comme' })).toBeVisible();
  await page.getByLabel('Ta réponse').fill('Bonjour Camille.\nElle est dans Ventes, année 2025.');
  await capturer(page, 'support-2-super-admin');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(page)).toHaveCount(2);
  await expect(page.getByLabel('Ta réponse')).toHaveValue('');
  await expect(onglet.getByTestId('compteur-support')).toHaveCount(0);
  await expect(page.getByText('Personne n’attend')).toBeVisible();

  // 3. Camille voit le chiffre, lit, et répond
  await expect(bouton(camille)).toHaveAccessibleName('Aide, 1 réponse à lire');
  await capturer(camille, 'support-3-chiffre');
  await bouton(camille).click();
  const mienne = aide(camille).getByTestId('mes-questions').getByRole('listitem');
  await expect(mienne).toContainText('Nouvelle réponse');
  await mienne.getByRole('button').click();
  await expect(bulles(aide(camille)).last()).toContainText('année 2025');
  await expect(bulles(aide(camille)).last()).toContainText('Support, ');
  await capturer(camille, 'support-4-reponse');
  await aide(camille).getByLabel('Ton message').fill('Trouvée, merci !');
  await aide(camille).getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(aide(camille))).toHaveCount(3);
  await aide(camille).getByRole('button', { name: 'Fermer' }).click();
  await expect(bouton(camille)).toHaveAccessibleName('Aide');

  // 4. sa réponse arrive toute seule dans la conversation ouverte ; c'est réglé
  await expect(bulles(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'C’est réglé' }).click();
  await expect(page.getByRole('button', { name: 'Rouvrir' })).toBeVisible();
  await page.getByRole('button', { name: /^Réglées/ }).click();
  await expect(questions(page).first()).toContainText('Trouvée, merci !');
  await bouton(camille).click();
  await expect(aide(camille).getByText('Cette question est réglée.')).toBeVisible();
  await aide(camille).getByRole('button', { name: 'Mes questions' }).click();
  await expect(mienne).toContainText('Réglée');

  // 5. « Voir comme » montre ses questions, sans pouvoir écrire à sa place ni les marquer comme lues
  await page.getByRole('button', { name: 'Voir comme' }).click();
  await expect(page.getByTestId('bandeau-vue')).toContainText('Camille');
  await bouton(page).click();
  await expect(aide(page).getByTestId('mes-questions')).toContainText('Trouvée, merci !');
  await expect(aide(page).getByRole('button', { name: /nouvelle question/ })).toHaveCount(0);
  await aide(page).getByTestId('mes-questions').getByRole('button').click();
  await expect(bulles(aide(page))).toHaveCount(3);
  await expect(aide(page).getByLabel('Ton message')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('bandeau-vue').getByRole('button', { name: 'Quitter' }).click();
  await page.waitForURL(/\/admin$/);

  // 6. son comptable ne voit rien de tout cela
  const { page: martin } = await autreNavigateur(browser);
  await martin.goto('/connexion');
  await identifier(martin, `martin-${cle}@cabinet.example`, MOT_DE_PASSE);
  await martin.waitForURL(/\/cabinet$/);
  await bouton(martin).click();
  await expect(aide(martin).getByLabel('Ta question')).toBeVisible();
  await expect(aide(martin)).not.toContainText('facture');
  await expect(aide(martin).getByTestId('rappel-comptable')).toHaveCount(0);
});

test('en direct : chaque message arrive tout de suite des deux côtés, sans actualiser', async ({
  page,
  browser,
}) => {
  // bien avant la première relecture régulière (4 s dans une conversation, 30 s pour les chiffres)
  const vite = { timeout: 2500 };
  const cle = hasard();
  const client = `ines-${cle}@exemple.example`;
  await connecter(page);
  await horaires(page, false);
  const societe = await nouvelleSociete(page, `Librairie ${cle}`);
  await creerCompte(page, { login: client, nom: 'Inès', role: 'client', societes: [societe] });
  const { page: ines } = await autreNavigateur(browser);
  await connecter(ines, client, MOT_DE_PASSE);
  const annonce = (p: Page): Locator => p.getByTestId('message-arrive');

  // 1. le super admin travaille ailleurs dans le logiciel : la question s'annonce en bas à droite
  const liaison = page.waitForResponse((r) => r.url().endsWith('/support/direct'));
  await page.goto(`/s/${societe}/ventes`);
  await pret(page);
  // sans cet en-tête, le proxy de Coolify garderait les messages en réserve pour les compresser
  expect((await liaison).headers()['content-encoding']).toBe('identity');
  await expect(annonce(page)).toHaveCount(0);
  await bouton(ines).click();
  await aide(ines).getByLabel('Ta question').fill('Bonjour, comment ajouter un client ?');
  await aide(ines).getByRole('button', { name: 'Envoyer' }).click();
  await expect(annonce(page)).toContainText('Inès', vite);
  await expect(annonce(page)).toContainText('comment ajouter un client ?');
  await expect(page.getByTestId('compteur-support')).toBeVisible();
  await capturer(page, 'support-12-annonce-super-admin');
  await annonce(page).getByRole('button', { name: /Inès/ }).click();
  await page.waitForURL(/\/admin\/support\/[a-z0-9]+$/);
  await expect(page.getByTestId('qui-ecrit')).toHaveText('Inès');
  await expect(annonce(page)).toHaveCount(0);

  // 2. les deux conversations ouvertes : les messages s'y ajoutent d'eux-mêmes, dans les deux sens
  await page.getByLabel('Ta réponse').fill('Bonjour Inès, dans Ventes.');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(aide(ines)).last()).toContainText('dans Ventes', vite);
  await aide(ines).getByLabel('Ton message').fill('Trouvé !');
  await aide(ines).getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(page).last()).toContainText('Trouvé !', vite);
  // on peut continuer d'écrire sans recliquer dans la case
  await page.getByLabel('Ta réponse').fill('Parfait.');
  await page.getByLabel('Ta réponse').press('Enter');
  await expect(bulles(aide(ines)).last()).toContainText('Parfait.', vite);
  await expect(page.getByLabel('Ta réponse')).toBeFocused();
  await expect(page.getByLabel('Ta réponse')).toHaveValue('');

  // 3. « Aide » fermée : le chiffre et l'annonce arrivent tout seuls, un clic mène à la conversation
  await aide(ines).getByRole('button', { name: 'Fermer' }).click();
  await expect(bouton(ines)).toHaveAccessibleName('Aide');
  await expect(annonce(ines)).toHaveCount(0);
  await page.getByLabel('Ta réponse').fill('Avec plaisir. Bonne journée !');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bouton(ines)).toHaveAccessibleName('Aide, 1 réponse à lire', vite);
  await expect(annonce(ines)).toContainText('Bonne journée !');
  await capturer(ines, 'support-13-annonce-client');
  await annonce(ines)
    .getByRole('button', { name: /Bonne journée/ })
    .click();
  await expect(bulles(aide(ines)).last()).toContainText('Bonne journée !');
  await aide(ines).getByRole('button', { name: 'Fermer' }).click();
  await expect(bouton(ines)).toHaveAccessibleName('Aide');
  await expect(annonce(ines)).toHaveCount(0);

  // 4. refermée sans la lire, l'annonce ne revient pas ; le chiffre reste
  await page.getByLabel('Ta réponse').fill('Une dernière chose.');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(annonce(ines)).toContainText('Une dernière chose.', vite);
  await annonce(ines).getByRole('button', { name: 'Fermer l’annonce' }).click();
  await expect(annonce(ines)).toHaveCount(0);
  await ines.reload();
  await expect(bouton(ines)).toHaveAccessibleName('Aide, 1 réponse à lire');
  await expect(annonce(ines)).toHaveCount(0);

  // 5. la liaison ne passe pas (un réseau qui la bloque) : les messages arrivent quand même
  const { page: bloquee } = await autreNavigateur(browser);
  await bloquee.route(/\/support\/direct$/, (r) => r.abort());
  await connecter(bloquee, client, MOT_DE_PASSE);
  await bouton(bloquee).click();
  await aide(bloquee).getByTestId('mes-questions').getByRole('button').click();
  await expect(bulles(aide(bloquee)).last()).toContainText('Une dernière chose.');
  await page.getByLabel('Ta réponse').fill('Et voilà.');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(aide(bloquee)).last()).toContainText('Et voilà.');
  // (l'erreur du réseau coupé est voulue)
  await bloquee.unroute(/\/support\/direct$/);
  await bloquee.close();
});

test('l’équipe : on voit qui s’en occupe, et seul qui a le droit entre', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const client = `lou-${cle}@exemple.example`;
  await connecter(page);
  await horaires(page, true, 'Je suis en congé, je te réponds lundi.');
  const societe = await nouvelleSociete(page, `Fleuriste ${cle}`);
  await creerCompte(page, { login: client, nom: 'Lou', role: 'client', societes: [societe] });

  // 1. personne n'est là : la réponse automatique le dit
  const { page: lou } = await autreNavigateur(browser);
  await connecter(lou, client, MOT_DE_PASSE);
  await bouton(lou).click();
  await expect(aide(lou)).toContainText('Nous ne sommes pas là pour l’instant.');
  await aide(lou).getByLabel('Ta question').fill(`Question ${cle}`);
  await aide(lou).getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(aide(lou)).last()).toContainText('je te réponds lundi');
  await expect(bulles(aide(lou)).last()).toContainText('Réponse automatique');

  // 2. Léa a le droit de répondre, Noa non
  const noa = await membre(page, browser, 'Noa', { journal: true });
  await expect(noa.getByRole('link', { name: /^Support/ })).toHaveCount(0);
  const refus = await noa.goto('/admin/support');
  expect(refus?.status()).toBe(404);
  const lea = await membre(page, browser, 'Léa', { support: true });
  await lea.getByRole('link', { name: /^Support/ }).click();
  await questions(lea)
    .filter({ hasText: `Question ${cle}` })
    .getByRole('link')
    .click();
  await expect(lea.getByTestId('qui-ecrit')).toHaveText('Lou');
  await expect(lea.getByRole('button', { name: 'Voir comme' })).toHaveCount(0);
  await expect(lea.getByRole('button', { name: 'Réglages' })).toHaveCount(0);
  await lea.getByRole('button', { name: 'Je m’en occupe' }).click();
  await expect(lea.getByLabel('Ta réponse')).toBeVisible();

  // 3. le super admin le voit, et prend la main s'il veut répondre
  await page.goto('/admin/support');
  await questions(page)
    .filter({ hasText: `Question ${cle}` })
    .getByRole('link')
    .click();
  await expect(page.getByTestId('pris-par')).toHaveText('Léa s’en occupe.');
  await expect(page.getByLabel('Ta réponse')).toHaveCount(0);
  await capturer(page, 'support-5-pris-par');
  // Léa écrivait déjà : elle voit aussitôt qu'on a pris la main, et garde ce qu'elle avait écrit
  await lea.getByLabel('Ta réponse').fill('Bonjour');
  await page.getByRole('button', { name: 'Prendre la main' }).click();
  await expect(lea.getByLabel('Ta réponse')).toHaveCount(0);
  await page.getByLabel('Ta réponse').fill('Bonjour Lou');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(page)).toHaveCount(3);
  await expect(lea.getByTestId('pris-par')).toContainText('s’en occupe.');
  await lea.getByRole('button', { name: 'Prendre la main' }).click();
  await expect(lea.getByLabel('Ta réponse')).toHaveValue('Bonjour');
  await horaires(page, false);
});

test('les réglages : horaires, absence, et ce qui manque pour les mails', async ({ page }) => {
  await connecter(page);
  await horaires(page, false);
  await page.goto('/admin/support');
  await expect(page.getByTestId('alerte-mail')).toContainText('pas encore prévenu par mail');
  await page.getByRole('button', { name: 'Régler les mails' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Réglages du support' });
  await expect(fenetre.getByTestId('mail-a-regler')).toContainText('COMPTA_MAIL_MOT_DE_PASSE');
  await expect(fenetre.getByRole('button', { name: /mail d’essai/ })).toHaveCount(0);
  await expect(fenetre.getByLabel(/^Adresse du site/)).toHaveValue('http://localhost:3200');
  for (const jour of ['samedi', 'dimanche']) await fenetre.getByLabel(jour).uncheck();
  await fenetre.getByLabel('De', { exact: true }).fill('08:30');
  await fenetre.getByLabel('À', { exact: true }).fill('12:00');
  await expect(fenetre.getByLabel(/^Réponse automatique/)).toHaveAttribute(
    'placeholder',
    /du lundi au vendredi, de 8\sh\s30 à 12\sh\./,
  );
  await fenetre.getByLabel(/^Adresses à prévenir/).fill('rustine@exemple.example, faux');
  await capturer(page, 'support-6-reglages');
  await fenetre.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(fenetre.getByRole('alert')).toHaveText('« faux » n’est pas une adresse mail.');
  await fenetre.getByLabel(/^Adresses à prévenir/).fill('rustine@exemple.example');
  await fenetre.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await dit(page, 'Réglages enregistrés');
  await expect(fenetre).toHaveCount(0);
  const r = await appeler(page, `${SUPPORT}/reglages`);
  expect(r.corps).toMatchObject({
    horaires: { jours: [1, 2, 3, 4, 5], de: '08:30', a: '12:00' },
    destinataires: ['rustine@exemple.example'],
    site: 'http://localhost:3200',
  });
  await horaires(page, false);
});

test('le lien d’un mail mène à la bonne page, même s’il faut d’abord se connecter', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const client = `sam-${cle}@exemple.example`;
  await connecter(page);
  await horaires(page, false);
  const societe = await nouvelleSociete(page, `Garage ${cle}`);
  await creerCompte(page, { login: client, nom: 'Sam', role: 'client', societes: [societe] });
  const r = await appeler(page, SUPPORT + '?statut=reglee');
  expect(r.statut).toBe(200);

  // le super admin, connecté puis déconnecté
  await page.goto('/ouvrir#/admin/support');
  await page.waitForURL(/\/admin\/support$/);
  const { page: ailleurs } = await autreNavigateur(browser);
  await ailleurs.goto('/ouvrir#/admin/support');
  await ailleurs.waitForURL(/\/connexion$/);
  await identifier(ailleurs, '', 'administrateur-des-parcours');
  await ailleurs.waitForURL(/\/admin\/support$/);

  // le client : « Aide » s'ouvre toute seule, une seule fois
  const { page: sam } = await autreNavigateur(browser);
  await sam.goto('/ouvrir#aide');
  await sam.waitForURL(/\/connexion$/);
  await identifier(sam, client, MOT_DE_PASSE);
  await sam.waitForURL(new RegExp(`/s/${societe}$`));
  await expect(aide(sam)).toBeVisible();
  await sam.reload();
  await pret(sam);
  await expect(bouton(sam)).toBeVisible();

  // un lien trafiqué ne sort jamais du site
  for (const faux of ['https://ailleurs.example/', '//ailleurs.example', '/admin/support/../x']) {
    await sam.goto('about:blank');
    await sam.goto(`/ouvrir#${faux}`);
    await sam.waitForURL(new RegExp(`/s/${societe}$`));
  }
});

test('sur un téléphone, tout tient dans la largeur', async ({ page, browser }) => {
  const cle = hasard();
  const client = `noe-${cle}@exemple.example`;
  await connecter(page);
  await horaires(page, false);
  const societe = await nouvelleSociete(page, `Traiteur ${cle}`);
  await creerCompte(page, { login: client, nom: 'Noé', role: 'client', societes: [societe] });
  const telephone = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
  const { page: noe } = await autreNavigateur(browser, telephone);
  await connecter(noe, client, MOT_DE_PASSE);
  await capturer(noe, 'support-7-telephone-bouton');
  await bouton(noe).click();
  await aide(noe)
    .getByLabel('Ta question')
    .fill(`Un mot très long : ${'anticonstitutionnellement'.repeat(4)}`);
  await capturer(noe, 'support-8-telephone-question');
  await aide(noe).getByRole('button', { name: 'Envoyer' }).click();
  await expect(bulles(aide(noe))).toHaveCount(1);
  expect(await debordement(noe)).toBeLessThanOrEqual(0);
  await capturer(noe, 'support-9-telephone-conversation');

  const { page: patron } = await autreNavigateur(browser, telephone);
  await connecter(patron);
  await patron.goto('/admin/support');
  await expect(questions(patron).first()).toBeVisible();
  expect(await debordement(patron)).toBeLessThanOrEqual(0);
  await capturer(patron, 'support-10-telephone-liste');
  await questions(patron).filter({ hasText: 'Un mot très long' }).getByRole('link').click();
  await expect(patron.getByLabel('Ta réponse')).toBeVisible();
  await expect(patron.getByTestId('conversations')).toBeHidden();
  expect(await debordement(patron)).toBeLessThanOrEqual(0);
  await capturer(patron, 'support-11-telephone-reponse');
  await patron.getByRole('link', { name: 'Toutes les questions' }).click();
  await expect(patron.getByTestId('conversations')).toBeVisible();
});
