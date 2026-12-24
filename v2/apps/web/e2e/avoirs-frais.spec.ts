import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  annee,
  appeler,
  connecter,
  debordement,
  deposer,
  dit,
  expect,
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

/** Enregistre des fiches inventées par l'API, puis recharge la page. */
async function remplir(page: Page, societe: string, modifications: object[]): Promise<void> {
  const r = await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: { modifications },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300);
  await page.reload();
}

const deposerPdf = async (page: Page, nom: string, lignes: string[]): Promise<void> => {
  await deposer(page.getByTestId('depot-justificatifs'), nom, 'application/pdf', pdf(lignes));
  await expect(
    page.getByTestId('liste-pieces').locator('tbody tr').filter({ hasText: nom }),
  ).not.toContainText('Lecture', { timeout: 30_000 });
};

// fournisseurs, personnes et montants inventés
test('un avoir se relie au virement qui le rembourse, ou annule sa facture', async ({ page }) => {
  const an = annee();
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours Avoirs');
  await remplir(page, societe, [
    {
      op: 'ajouter',
      collection: 'banque',
      donnees: { date: `${an}-01-22`, libelle: 'VIR OUTILLAGE DURAND', montant: 120 },
    },
    {
      op: 'ajouter',
      collection: 'banque',
      donnees: { date: `${an}-01-20`, libelle: 'VIR CLIENT EXEMPLE', montant: 120 },
    },
  ]);
  await ouvrirOnglet(page, 'Justificatifs');
  await deposerPdf(page, 'avoir-rembourse.pdf', [
    'OUTILLAGE DURAND',
    "Facture d'avoir n° AV-12",
    `Date : 12/01/${an}`,
    'Total HT 100,00 €',
    'TVA 20 % 20,00 €',
    'Total TTC 120,00 €',
  ]);
  await deposerPdf(page, 'facture-vannes.pdf', [
    'VANNES MARTIN',
    'Facture n° VM-310',
    `Date : 05/01/${an}`,
    'Total HT 200,00 €',
    'TVA 20 % 40,00 €',
    'Total TTC 240,00 €',
  ]);
  await deposerPdf(page, 'avoir-vannes.pdf', [
    'VANNES MARTIN',
    'AVOIR n° AV-77',
    `Date : 15/01/${an}`,
    'Annulation de la facture VM-310',
    'Total HT 200,00 €',
    'TVA 20 % 40,00 €',
    'Total TTC 240,00 €',
  ]);
  const pieces = page.getByTestId('liste-pieces').locator('tbody tr');
  await expect(pieces.filter({ hasText: 'avoir-rembourse.pdf' })).toContainText('Avoir à relier');
  await capture(page, '1-liste');

  // « À vérifier » dit ce qui est un avoir, et conseille quoi en faire
  await ouvrirPage(page, 'Justificatifs', 'À vérifier');
  await page
    .getByTestId('controles')
    .getByRole('button', { name: /3 factures reçues sans paiement.*dont 2 avoirs/ })
    .click();
  const fenetre = page.getByRole('dialog', { name: /factures? reçues? sans paiement/ });
  const elements = fenetre.getByTestId('elements-a-corriger').getByRole('listitem');
  await expect(elements).toHaveCount(3);
  const rembourse = elements.filter({ hasText: 'OUTILLAGE DURAND' });
  await expect(rembourse).toContainText('Avoir');
  await expect(rembourse.getByTestId('conseil-avoir')).toContainText(
    /Conseillé : le virement reçu le 22\/01\/\d{4}, 120,00\s€, « VIR OUTILLAGE DURAND »/,
  );
  const annule = elements.filter({ hasText: 'AV-77' });
  await expect(annule.getByTestId('conseil-avoir')).toContainText('il annule la facture');
  await expect(annule.getByTestId('conseil-avoir')).toContainText('VM-310');
  const facture = elements.filter({
    has: page.getByRole('button', { name: 'Chercher le paiement' }),
  });
  await expect(facture).toHaveCount(1);
  await expect(facture).toContainText('Facture');
  await capture(page, '2-a-verifier');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBe(0);
  await capture(page, '3-a-verifier-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });

  // tous les choix : le bon virement est conseillé, l'autre est montré
  await rembourse.getByRole('button', { name: 'Autre choix' }).click();
  const choix = page.getByRole('dialog', { name: /^Avoir · / });
  const virements = choix.getByTestId('remboursements').getByRole('listitem');
  await expect(virements).toHaveCount(2);
  await expect(virements.first()).toContainText('VIR OUTILLAGE DURAND');
  await expect(virements.first()).toContainText('Conseillé');
  await expect(virements.last()).not.toContainText('Conseillé');
  await expect(choix.getByTestId('aucune-facture')).toBeVisible();
  await capture(page, '4-choix');
  await silence(page);
  await virements.first().getByRole('button', { name: 'Relier ce virement' }).click();
  await dit(page, /Remboursement du 22\/01\/\d{4} relié à l'avoir/);
  await expect(choix).toHaveCount(0);
  await expect(elements).toHaveCount(2);

  // l'autre avoir annule sa facture d'un clic : il ne reste rien à corriger
  await silence(page);
  await annule.getByRole('button', { name: 'Annuler cette facture' }).click();
  await dit(page, 'La facture et son avoir s’annulent');
  await expect(fenetre.getByTestId('controle-regle')).toBeVisible();
  await fenetre.getByRole('button', { name: 'Fermer', exact: true }).last().click();

  await ouvrirPage(page, 'Justificatifs', 'Factures déposées');
  await expect(pieces.filter({ hasText: 'avoir-rembourse.pdf' })).toContainText('Remboursé le');
  await expect(pieces.filter({ hasText: 'facture-vannes.pdf' })).toContainText(
    'Annulée par un avoir',
  );
  await expect(pieces.filter({ hasText: 'avoir-vannes.pdf' })).toContainText(
    'Annule la facture VM-310',
  );
  await page.getByRole('link', { name: 'facture-vannes.pdf' }).click();
  await expect(page.getByText("Il n'y a rien à payer.")).toBeVisible();
  await page.getByRole('link', { name: "Voir l'avoir AV-77" }).click();
  await expect(page.getByTestId('bloc-avoir')).toContainText('Annule la facture VM-310');

  // l'avoir remboursé est un achat en moins ; le lien se retire
  await ouvrirOnglet(page, 'Achats et imports');
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  const achats = page.getByTestId('liste-achats').locator('tbody tr');
  await expect(achats).toHaveCount(1);
  await expect(achats.first()).toContainText(/-100,00\s€/);
  await expect(achats.first()).toContainText('Remboursé le');
  await achats.first().getByRole('link', { name: 'OUTILLAGE DURAND' }).click();
  const bloc = page.getByTestId('bloc-avoir');
  await expect(bloc).toContainText('Remboursé le');
  await capture(page, '5-achat-avoir');
  await silence(page);
  await bloc.getByRole('button', { name: 'Retirer le lien' }).click();
  await dit(page, 'Lien retiré');
});

test('une facture payée par un salarié devient une note de frais, puis son virement la rembourse', async ({
  page,
}) => {
  const an = annee();
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Robinetterie Parcours');
  await remplir(page, societe, [
    {
      op: 'remplacer',
      collection: 'salaries',
      id: 's1',
      donnees: { nom: 'Karim Blanc', entree: '2024-01-08' },
    },
    {
      op: 'regler',
      reglage: 'societe',
      donnees: { nom: 'Robinetterie Parcours', dirigeant: 'Paul Lenoir, Gérant' },
    },
    {
      op: 'regler',
      reglage: 'fiscal',
      donnees: { associes: [{ cle: 'a1', genre: 'personne', prenom: 'Marie', nom: 'Martin' }] },
    },
    {
      op: 'ajouter',
      collection: 'banque',
      donnees: { date: `${an}-01-31`, libelle: 'VIR KARIM BLANC', montant: -67.5 },
    },
  ]);
  await ouvrirOnglet(page, 'Justificatifs');
  await deposerPdf(page, 'restaurant.pdf', [
    'BRASSERIE DU PORT',
    'Facture n° R-12',
    `Date : 10/01/${an}`,
    'Client : Robinetterie Parcours',
    'Total HT 50,00 €',
    'TVA 10 % 5,00 €',
    'Total TTC 55,00 €',
  ]);
  await ouvrirPage(page, 'Justificatifs', 'À vérifier');
  await page.getByRole('button', { name: /1 facture reçue sans paiement/ }).click();
  await page.getByRole('button', { name: 'Créer une note de frais' }).click();
  const note = page.getByRole('dialog', { name: 'Nouvelle note de frais' });
  const qui = note.getByLabel('Qui a payé ?');
  await expect(qui.locator('optgroup')).toHaveCount(3);
  await expect(qui.locator('option')).toHaveText([
    'Choisir…',
    'Karim Blanc',
    'Paul Lenoir',
    'Marie Martin',
    'Autre personne…',
  ]);
  await qui.selectOption({ label: 'Karim Blanc' });
  await expect(note.getByLabel('Montant payé, TTC (€)')).toHaveValue('55');
  await expect(note.getByRole('checkbox')).toBeChecked();
  await expect(note.getByLabel('Dont TVA (€)')).toHaveValue('5');
  const compte = note.getByRole('combobox', { name: 'Compte de charge' });
  await compte.fill('6256');
  await compte.press('ArrowDown');
  await compte.press('Enter');
  await expect(note.getByTestId('resume-note')).toContainText(
    /Dépense de la société : 50,00\s€ \+ TVA récupérée : 5,00\s€\. À rembourser à Karim Blanc : 55,00\s€\./,
  );
  await capture(page, '6-note');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBe(0);
  await capture(page, '7-note-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });
  await silence(page);
  await note.getByRole('button', { name: 'Créer la note de frais' }).click();
  await dit(page, /Note de frais enregistrée · 55,00\s€ à rembourser à Karim Blanc/);
  await expect(page.getByTestId('controle-regle')).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Fermer', exact: true })
    .last()
    .click();

  // Social › Notes de frais : une seconde note, tapée à la main, sans TVA
  await ouvrirOnglet(page, 'Social');
  await page
    .getByRole('group', { name: 'Partie de Social' })
    .getByRole('button', { name: 'Notes de frais' })
    .click();
  await expect(page.getByTestId('total-frais')).toContainText(/55,00\s€/);
  await page.getByRole('button', { name: 'Nouvelle note de frais' }).click();
  await qui.selectOption({ label: 'Karim Blanc' });
  await note.getByLabel('Date de la dépense').fill(`${an}-01-15`);
  await note.getByLabel('Payé chez').fill('Boutique Inventée');
  await note.getByLabel('Montant payé, TTC (€)').fill('12,50');
  await silence(page);
  await note.getByRole('button', { name: 'Créer la note de frais' }).click();
  await dit(page, 'Choisis le compte de charge');
  await compte.fill('6063');
  await compte.press('ArrowDown');
  await compte.press('Enter');
  await silence(page);
  await note.getByRole('button', { name: 'Créer la note de frais' }).click();
  await dit(page, /12,50\s€ à rembourser à Karim Blanc/);

  // le virement de 67,50 € rembourse les deux notes : il est conseillé
  const karim = page.getByTestId('compte-frais').filter({ hasText: 'Karim Blanc' });
  await expect(karim).toContainText('Salarié · compte 4286');
  await expect(karim).toContainText(/À rembourser : 67,50\s€/);
  await expect(karim.locator('tbody tr')).toHaveCount(2);
  const conseil = karim.getByTestId('remboursement-conseille');
  await expect(conseil).toContainText('VIR KARIM BLANC');
  await capture(page, '8-social');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBe(0);
  await capture(page, '9-social-telephone');
  await page.setViewportSize({ width: 1280, height: 800 });
  await silence(page);
  await conseil.getByRole('button', { name: 'Relier ce virement' }).click();
  await dit(page, 'tout est remboursé à Karim Blanc');
  await expect(karim).toContainText('Tout est remboursé');
  await expect(karim.getByTestId('remboursements-frais')).toContainText('VIR KARIM BLANC');
  await expect(page.getByTestId('total-frais')).toHaveText('Tout est remboursé.');
  await capture(page, '10-rembourse');

  // en banque et dans les achats, on lit à qui l'argent est allé
  await ouvrirOnglet(page, 'Achats et imports');
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  const achats = page.getByTestId('liste-achats').locator('tbody tr');
  await expect(achats.filter({ hasText: 'BRASSERIE DU PORT' })).toContainText(
    'Note de frais · Karim Blanc',
  );
  await achats.first().getByRole('link', { name: 'Boutique Inventée' }).click();
  await expect(page.getByTestId('bloc-note')).toContainText('payée par Karim Blanc');
  await expect(page.getByTestId('bloc-note')).toContainText('Remboursée');
  await page.getByRole('link', { name: 'Voir les notes de frais' }).click();
  await expect(karim).toBeVisible();
  await ouvrirOnglet(page, 'Banque');
  await expect(page.getByTestId('liste-banque')).toContainText('Note de frais · Karim Blanc');
});
