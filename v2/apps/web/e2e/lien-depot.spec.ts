import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  appeler,
  aujourdhui,
  aujourdhuiFr,
  autreNavigateur,
  connecter,
  debordement,
  deposer,
  dit,
  expect,
  message,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  pdf,
  silence,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

const TELEPHONE = { viewport: { width: 390, height: 844 }, hasTouch: true };

/** La photo d'un ticket inventé, dessinée par le navigateur. */
const photo = async (page: Page, lignes: string[]): Promise<Buffer> =>
  Buffer.from(
    await page.evaluate((lignes) => {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 1600;
      const x = c.getContext('2d') as CanvasRenderingContext2D;
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = '#111';
      x.font = '48px sans-serif';
      lignes.forEach((l, i) => x.fillText(l, 120, 200 + i * 110));
      return c.toDataURL('image/jpeg').split(',')[1] as string;
    }, lignes),
    'base64',
  );

// personnes, commerces et montants inventés
test('un salarié envoie ses tickets par un lien : carte rapprochée, son argent en note de frais', async ({
  page,
  browser,
}) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours Lien');
  const r = await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        {
          op: 'remplacer',
          collection: 'salaries',
          id: 's1',
          donnees: { nom: 'Camille Essai', entree: '2024-01-08' },
        },
        {
          op: 'ajouter',
          collection: 'banque',
          donnees: { date: aujourdhui(), libelle: 'CB BRASSERIE DU PORT', montant: -24.5 },
        },
        {
          op: 'ajouter',
          collection: 'banque',
          donnees: { date: aujourdhui(), libelle: 'CB PARKING INVENTE', montant: -18 },
        },
      ],
    },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300);
  await page.reload();
  await ouvrirOnglet(page, 'Justificatifs');

  // le lien est créé pour Camille, et montré une seule fois
  await page.getByRole('button', { name: 'Créer un lien de 24 h' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Lien pour un salarié' });
  await fenetre.getByLabel('Pour qui ?').selectOption({ label: 'Camille Essai' });
  await fenetre.getByRole('button', { name: 'Créer le lien' }).click();
  const neuf = fenetre.getByTestId('lien-neuf');
  await expect(neuf).toContainText('Lien prêt pour Camille Essai');
  await expect(neuf.getByRole('img', { name: /Code à scanner/ })).toBeVisible();
  const lien = await neuf.getByLabel('Adresse du lien').inputValue();
  // le jeton est après le « # » : il ne part dans aucun journal
  expect(lien).toMatch(/\/depot#[\w-]{43}$/);
  await capture(page, '1-lien');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBe(0);
  await capture(page, '2-lien-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });

  // le téléphone du salarié : aucun compte, aucune session
  const salarie = await autreNavigateur(browser, TELEPHONE);
  const tel = salarie.page;
  await tel.goto(lien);
  await expect(tel.getByText('Bonjour Camille Essai.')).toBeVisible();
  await expect(tel.getByText('Parcours Lien')).toBeVisible();
  await expect(tel.getByLabel('Ton prénom et ton nom')).toHaveCount(0);
  await tel.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(tel.getByRole('alert').first()).toContainText('Ajoute la photo');
  await deposer(
    tel.getByTestId('ticket'),
    'restaurant.jpg',
    'image/jpeg',
    await photo(tel, [
      'BRASSERIE DU PORT',
      `Date : ${aujourdhuiFr()}`,
      'Total HT 22,27 EUR',
      'TVA 10 % 2,23 EUR',
      'Total TTC 24,50 EUR',
    ]),
  );
  await tel.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(tel.getByText('Dis qui a payé')).toBeVisible();
  await tel.getByLabel('Montant payé, TTC (€)').fill('24,50');
  await tel.getByRole('button', { name: 'La carte de la société' }).click();
  await tel.getByLabel('Pour quoi ? (facultatif)').fill('repas avec un client');
  await expect(tel.getByText('Dis qui a payé')).toHaveCount(0);
  expect(await debordement(tel)).toBe(0);
  await capture(tel, '3-depot');
  await tel.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(tel.getByRole('heading', { name: 'Bien reçu, merci' })).toBeVisible();
  await expect(tel.getByTestId('recus')).toContainText('repas avec un client · 24,50 €');
  await capture(tel, '4-recu');

  // un second ticket, payé avec son argent, où aucun montant ne se lit
  await tel.getByRole('button', { name: 'Envoyer un autre justificatif' }).click();
  await deposer(
    tel.getByTestId('ticket'),
    'parking.pdf',
    'application/pdf',
    pdf(['PARKING INVENTE', 'Merci de votre visite', 'A bientot sur le chantier']),
  );
  await tel.getByLabel('Montant payé, TTC (€)').fill('18');
  await tel.getByRole('button', { name: 'Mon argent' }).click();
  await expect(tel.getByText('est à te rembourser')).toBeVisible();
  await tel.getByLabel('Pour quoi ? (facultatif)').fill('parking du chantier');
  await tel.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(tel.getByTestId('recus').getByRole('listitem')).toHaveCount(2);

  // le lien n'ouvre rien d'autre
  await tel.goto(`/s/${societe}`);
  await expect(tel).toHaveURL(/\/connexion$/);

  // chez le dirigeant : la carte a retrouvé son paiement, l'autre attend une validation
  await fenetre.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  const pieces = page.getByTestId('liste-pieces').locator('tbody tr');
  await expect(async () => {
    await page.reload();
    await expect(pieces).toHaveCount(2);
    await expect(page.getByTestId('liste-pieces')).not.toContainText('Lecture…', {
      timeout: 1_000,
    });
  }).toPass({ timeout: 40_000 });
  const carte = pieces.filter({ hasText: 'repas avec un client' });
  const perso = pieces.filter({ hasText: 'parking du chantier' });
  await expect(carte).toContainText('Déposé par Camille Essai · payé avec la carte de la société');
  await expect(perso).toContainText('Note de frais à valider · Camille Essai');
  await capture(page, '5-justificatifs');
  await carte.getByRole('link').first().click();
  await expect(page.getByTestId('depot-par-lien')).toContainText('repas avec un client');
  await expect(page.getByText('CB BRASSERIE DU PORT').first()).toBeVisible();
  await capture(page, '6-carte');

  // Social montre ce qui est à valider : rien n'est dû avant
  await ouvrirOnglet(page, 'Social');
  await page
    .getByRole('group', { name: 'Partie de Social' })
    .getByRole('button', { name: 'Notes de frais' })
    .click();
  const aValider = page.getByTestId('notes-a-valider');
  await expect(aValider).toContainText('Camille Essai · parking du chantier');
  await expect(page.getByTestId('compte-frais')).toHaveCount(0);
  await capture(page, '7-social');

  // la même note se valide depuis « À vérifier »
  await ouvrirOnglet(page, 'Justificatifs');
  await ouvrirPage(page, 'Justificatifs', 'À vérifier');
  await page.getByRole('button', { name: /1 note de frais à valider, envoyée par lien/ }).click();
  const controle = page.getByRole('dialog', { name: /note de frais à valider/ });
  await expect(controle.getByTestId('que-faire')).toBeVisible();
  await capture(page, '8-a-verifier');
  await controle.getByRole('button', { name: 'Valider la note' }).click();
  const note = page.getByRole('dialog', { name: 'Nouvelle note de frais' });
  await expect(note.getByLabel('Qui a payé ?')).toHaveValue('salarie:s1');
  await expect(note.getByLabel('Montant payé, TTC (€)')).toHaveValue('18');
  await expect(note.getByLabel('Pour quoi ?')).toHaveValue('parking du chantier');
  await note.getByLabel('Payé chez').fill('Parking Inventé');
  const compte = note.getByRole('combobox', { name: 'Compte de charge' });
  await compte.fill('6251');
  await compte.press('ArrowDown');
  await compte.press('Enter');
  await silence(page);
  await note.getByRole('button', { name: 'Créer la note de frais' }).click();
  await dit(page, /18,00\s€ à rembourser à Camille Essai/);
  await expect(controle.getByTestId('controle-regle')).toBeVisible();
  await controle.getByRole('button', { name: 'Fermer', exact: true }).last().click();

  // le lien s'arrête quand on veut
  await ouvrirPage(page, 'Justificatifs', 'Factures déposées');
  await page.getByRole('button', { name: 'Créer un lien de 24 h' }).click();
  const ouverts = fenetre.getByTestId('liens-ouverts').getByRole('listitem');
  await expect(ouverts).toHaveCount(1);
  await expect(ouverts).toContainText('2 justificatifs reçus');
  await silence(page);
  await ouverts.getByRole('button', { name: 'Arrêter' }).click();
  await ouverts.getByRole('button', { name: 'Confirmer' }).click();
  await expect(message(page)).toContainText('Lien arrêté');
  await expect(ouverts).toHaveCount(0);
  await tel.goto('about:blank');
  await tel.goto(lien);
  await expect(tel.getByRole('heading', { name: 'Lien terminé' })).toBeVisible();
  await expect(tel.getByText('Ce lien ne marche plus')).toBeVisible();
  await capture(tel, '9-fini');

  expect(salarie.erreurs).toEqual([]);
  await salarie.contexte.close();
});
