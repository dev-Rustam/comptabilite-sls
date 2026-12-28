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
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

// société, fournisseurs, personnes et montants inventés
test('le schéma montre ce qui n’est pas relié, et chaque document montre sa chaîne', async ({
  page,
}) => {
  const an = annee();
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours Connexions');
  const fiche = (collection: string, id: string, donnees: object): object => ({
    op: 'remplacer',
    collection,
    id,
    donnees,
  });
  const r = await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        fiche('produits', 'foret', { nom: 'Foret 8 mm', prixVente: 20 }),
        fiche('achats', 'forets', {
          type: 'france',
          date: `${an}-01-10`,
          fournisseur: 'Outillage Durand',
          libelle: 'Forets',
          ht: 100,
          tva: 20,
          produits: [{ pid: 'foret', qte: 10, montant: 100 }],
        }),
        fiche('factures', 'vente1', {
          numero: 'V-001',
          client: 'Menuiserie Exemple',
          date: `${an}-01-12`,
          echeance: `${an}-02-12`,
          payee: true,
          datePaiement: `${an}-01-20`,
          lignes: [{ desc: 'Foret 8 mm', qte: 2, pu: 20, pid: 'foret' }],
        }),
        fiche('banque', 'b-achat', {
          date: `${an}-01-15`,
          libelle: 'CB OUTILLAGE DURAND',
          montant: -120,
          lien: { type: 'buy', id: 'forets' },
        }),
        fiche('banque', 'b-vente', {
          date: `${an}-01-20`,
          libelle: 'VIR MENUISERIE EXEMPLE',
          montant: 48,
          lien: { type: 'inv', id: 'vente1' },
        }),
        fiche('banque', 'b-seule', {
          date: `${an}-01-25`,
          libelle: 'CB PAPETERIE INVENTEE',
          montant: -36,
        }),
      ],
    },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300);
  await page.reload();

  // le schéma, depuis Accueil
  await ouvrirPage(page, 'Accueil', 'Schéma des connexions');
  await expect(
    page.getByRole('navigation', { name: 'Onglets' }).getByRole('link', { name: 'Accueil' }),
  ).toHaveAttribute('aria-current', 'page');
  const trait = (cle: string) => page.getByTestId(`trait-${cle}`);
  await expect(page.getByTestId('resume-connexions')).toHaveText(`3 liens à compléter en ${an}`);
  await expect(trait('achats-banque')).toHaveText('Tout est relié');
  await expect(trait('achats-stock')).toHaveText('Tout est relié');
  await expect(trait('ventes-banque')).toHaveText('Tout est relié');
  await expect(trait('salaires-banque')).toHaveText('Rien à relier');
  await expect(trait('factures-achats')).toHaveText('1 à relier');
  await expect(trait('banque-comptabilite')).toHaveText('1 à relier');
  await expect(page.getByTestId('bloc-banque')).toContainText('3 opérations');

  // un trait en rouge dit ce qui manque, et mène à l'opération
  await trait('factures-banque').click();
  const detail = page.getByTestId('detail-liaison').filter({ visible: true });
  await expect(detail).toContainText('Dépenses avec leur facture');
  await expect(detail.getByTestId('compte-vue').last()).toHaveText(`0 sur 2 en ${an}`);
  await capture(page, '1-schema');
  await detail.getByRole('link', { name: 'CB PAPETERIE INVENTEE' }).click();

  // la page de l'opération : ce qui manque est en rouge
  const etape = (cle: string) => page.getByTestId('relie-a').getByTestId(`etape-${cle}`);
  await expect(etape('paiement')).toHaveAttribute('aria-current', 'true');
  await expect(etape('justificatif')).toHaveAttribute('data-niveau', 'alerte');
  await expect(etape('comptabilite')).toContainText('Pas encore classé');
  await capture(page, '2-operation');

  // on joint la facture : la chaîne se complète toute seule
  await deposer(
    page.getByTestId('joindre-facture'),
    'papeterie.pdf',
    'application/pdf',
    pdf([
      'PAPETERIE INVENTEE',
      'Facture n° PI-9',
      `Date : 25/01/${an}`,
      'Total HT 30,00 €',
      'TVA 20 % 6,00 €',
      'Total TTC 36,00 €',
    ]),
  );
  await dit(page, /1 rattachée/);
  await expect(etape('justificatif')).toHaveAttribute('data-niveau', 'ok');
  await expect(etape('justificatif')).toContainText('PI-9');
  await etape('justificatif').getByRole('link').click();
  await expect(page).toHaveURL(/\/justificatifs\/piece\//);
  await expect(etape('justificatif')).toHaveAttribute('aria-current', 'true');
  await etape('paiement').getByRole('link', { name: 'CB PAPETERIE INVENTEE' }).click();
  await expect(page).toHaveURL(/\/banque\/operation\/b-seule/);

  // un achat : son paiement, son produit et sa TVA ; il lui manque sa facture
  await ouvrirOnglet(page, 'Achats et imports');
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  await page.getByTestId('liste-achats').getByRole('link', { name: 'Outillage Durand' }).click();
  await expect(etape('achat')).toHaveAttribute('aria-current', 'true');
  await expect(etape('justificatif')).toHaveAttribute('data-niveau', 'alerte');
  await expect(etape('paiement')).toContainText('CB OUTILLAGE DURAND');
  await expect(etape('comptabilite')).toContainText(/TVA déduite 20,00\s€ en janvier/);
  await capture(page, '3-achat');
  await etape('stock').getByRole('link', { name: 'Foret 8 mm' }).click();
  await expect(page).toHaveURL(/\/stock\/produit\/foret/);

  // une vente, du client jusqu'à la TVA collectée, ouverte depuis la banque
  await ouvrirOnglet(page, 'Banque');
  await page
    .getByTestId('liste-banque')
    .getByRole('link', { name: 'VIR MENUISERIE EXEMPLE' })
    .click();
  await expect(etape('vente')).toContainText('Facture V-001');
  await expect(etape('comptabilite')).toContainText(/TVA collectée 8,00\s€ en janvier/);
  await etape('vente').getByRole('link', { name: 'Facture V-001' }).click();
  await expect(etape('vente')).toHaveAttribute('aria-current', 'true');
  await capture(page, '4-vente');

  // sur téléphone : une chaîne de haut en bas, et le schéma devient une liste
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await debordement(page)).toBe(0);
  await capture(page, '5-vente-telephone');
  await ouvrirOnglet(page, 'Accueil');
  await ouvrirPage(page, 'Accueil', 'Schéma des connexions');
  await expect(page.getByTestId('dessin')).toBeHidden();
  await page
    .getByTestId('liste-liaisons')
    .getByRole('button', { name: /Achats et leurs factures/ })
    .click();
  await expect(detail.getByRole('link', { name: 'Outillage Durand' })).toBeVisible();
  expect(await debordement(page)).toBe(0);
  await capture(page, '6-schema-telephone');
});
