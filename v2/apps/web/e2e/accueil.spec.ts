import type { Page } from '@playwright/test';
import {
  afficherMontants,
  appeler,
  aujourdhui,
  capturer,
  connecter,
  debordement,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  pret,
  test,
} from './outils/parcours';

const TELEPHONE = { width: 390, height: 844 };
const JOUR = aujourdhui();
/** Le 1er du mois, et un jour du mois d'avant. */
const PREMIER = `${JOUR.slice(0, 8)}01`;
const AVANT = new Date(Date.parse(PREMIER) - 5 * 86_400_000).toISOString().slice(0, 10);

/** Une société inventée : un loyer et un abonnement habituels, un salaire, des repas, du stock. */
async function remplir(page: Page, id: string, solde: number): Promise<void> {
  const ligne = (n: number, date: string, montant: number, cle: string, libelle: string) => ({
    op: 'remplacer',
    collection: 'banque',
    id: `b${n}`,
    donnees: { date, montant, libelle, lien: cle ? { type: 'other', id: cle } : null },
  });
  const r = await appeler(page, `/api/compta/societes/${id}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        {
          op: 'regler',
          reglage: 'societe',
          donnees: { nom: 'Atelier Camembert', soldeBanque: solde, soldeDate: JOUR },
        },
        ligne(1, AVANT, -900, 'loyer', 'LOYER ATELIER'),
        ligne(2, AVANT, -100, 'abo', 'LOGICIEL INVENTE'),
        ligne(3, AVANT, -260, 'deplac', 'HOTEL INVENTE'),
        ligne(4, PREMIER, 9000, 'autre', 'ENCAISSEMENT'),
        ligne(5, PREMIER, -900, 'loyer', 'LOYER ATELIER'),
        ligne(6, PREMIER, -2000, 'salaire', 'SALAIRE'),
        ligne(7, PREMIER, -60, 'repas', 'RESTAURANT INVENTE'),
        ligne(8, PREMIER, -1500, 'marchandises', 'USINE INVENTEE'),
        ligne(9, PREMIER, -40, '', 'PAIEMENT INCONNU'),
      ],
    },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300);
}

test('l’argent du mois : caché à l’arrivée, en trois couleurs, avec ce qui reste', async ({
  page,
}) => {
  await connecter(page);
  const id = await nouvelleSociete(page, 'Atelier Camembert');
  const accueil = page.getByRole('region', { name: 'Accueil' });
  const bloc = page.getByRole('region', { name: 'Argent du mois' });
  const parts = page.getByTestId('cashflow-parts');
  const surplus = page.getByTestId('cashflow-surplus');

  // sans solde en banque, il dit quoi faire
  await afficherMontants(page);
  await expect(bloc).toContainText('il faut ton solde en banque');

  await remplir(page, id, 6000);
  await page.reload();
  await pret(page);

  // 1. à l'arrivée, aucun montant n'est dans la page, ni à l'écran ni pour un lecteur d'écran
  await expect(surplus).toHaveText('•••• €');
  await expect(parts.getByRole('listitem')).toHaveCount(3);
  await expect(accueil).not.toContainText(/\d\s?€/);
  await expect(accueil).not.toContainText('%');
  await expect(page.getByTestId('camembert')).toHaveCount(0);
  await capturer(page, 'accueil-1-cache');

  // 2. un seul bloc : la TVA se montre, le reste non
  await page.getByRole('button', { name: 'Afficher : la TVA de la période' }).click();
  await expect(page.getByTestId('tva-montant')).toHaveText(/\d,\d\d\s€/);
  await expect(surplus).toHaveText('•••• €');
  // un geste cache tout, même s'il n'y avait qu'un bloc de visible
  await page.getByRole('button', { name: 'Masquer les montants' }).click();
  await expect(accueil).not.toContainText(/\d\s?€/);

  // 3. tout afficher : 6 000 € en banque, moins l'abonnement (100 €) et les déplacements (200 €) à venir
  await afficherMontants(page);
  await expect(surplus).toHaveText('5 700,00 €');
  await expect(page.getByTestId('camembert')).toBeVisible();
  const lignes = parts.locator(':scope > li');
  await expect(lignes).toHaveCount(5);
  await expect(lignes.nth(0)).toContainText(/Charges fixes3\s000,00\s€/);
  await expect(lignes.nth(1)).toContainText(/Charges flexibles260,00\s€/);
  await expect(lignes.nth(2)).toContainText(/Stock et investissements1\s500,00\s€/);
  await expect(lignes.nth(3)).toContainText(/À classer40,00\s€/);
  await expect(lignes.nth(4)).toContainText(/Surplus5\s700,00\s€/);
  await expect(bloc).toContainText('Argent du mois : 10 500,00 €');

  // 4. le détail d'une couleur, et une dépense qui en change
  await lignes.nth(0).locator('summary').click();
  await expect(lignes.nth(0)).toContainText(/Logiciels et abonnements\s*à venir \(estimation\)/);
  await capturer(page, 'accueil-2-montants');
  await lignes.nth(1).locator('summary').click();
  await lignes
    .nth(1)
    .getByRole('button', { name: 'Passer « Repas et restaurants » dans « Charges fixes »' })
    .click();
  await dit(page, 'Repas et restaurants : maintenant dans « Charges fixes »');
  await expect(lignes.nth(0)).toContainText(/Charges fixes3\s060,00\s€/);
  await expect(lignes.nth(1)).toContainText(/Charges flexibles260,00\s€/);

  // 5. le mois d'avant : ce qui s'est passé, sans estimation
  await bloc.getByRole('button', { name: 'Mois précédent' }).click();
  await expect(lignes.nth(0)).toContainText(/Charges fixes1\s000,00\s€/);
  await expect(bloc).not.toContainText('à venir');
  await expect(bloc.getByRole('button', { name: 'Mois précédent' })).toBeDisabled();
  await bloc.getByRole('button', { name: 'Mois suivant' }).click();
  await expect(lignes.nth(0)).toContainText(/Charges fixes3\s060,00\s€/);

  // 6. en revenant sur l'accueil, tout est de nouveau caché ; la couleur choisie est gardée
  await ouvrirOnglet(page, 'Banque');
  await ouvrirOnglet(page, 'Accueil');
  await expect(surplus).toHaveText('•••• €');
  await afficherMontants(page);
  await expect(lignes.nth(0)).toContainText(/Charges fixes3\s060,00\s€/);
});

test('quand l’argent ne suffit pas, l’accueil dit combien il manque ; il tient sur un téléphone', async ({
  page,
}) => {
  await connecter(page);
  const id = await nouvelleSociete(page, 'Atelier Camembert');
  await remplir(page, id, 50);
  await page.setViewportSize(TELEPHONE);
  await page.reload();
  await pret(page);
  expect(await debordement(page)).toBe(0);
  await capturer(page, 'accueil-3-telephone-cache');
  await afficherMontants(page);
  const bloc = page.getByRole('region', { name: 'Argent du mois' });
  await expect(bloc).toContainText('Il manque');
  await expect(page.getByTestId('cashflow-surplus')).toHaveText('250,00 €');
  await expect(bloc).not.toContainText('Surplus');
  await page.getByTestId('cashflow-parts').locator('summary').first().click();
  expect(await debordement(page)).toBe(0);
  // dans une ligne, le nom, le montant et le pourcentage ne se chevauchent pas
  const chevauchements = await page
    .getByTestId('cashflow-parts')
    .locator('summary')
    .evaluateAll((lignes) =>
      lignes.flatMap((ligne) => {
        const textes = [...ligne.querySelectorAll('span')].filter((s) => s.textContent);
        const cadres = textes.map((s) => {
          const r = document.createRange();
          r.selectNodeContents(s);
          return r.getBoundingClientRect();
        });
        return cadres.some((c, i) => i > 0 && c.left < cadres[i - 1]!.right - 0.5)
          ? [ligne.textContent]
          : [];
      }),
    );
  expect(chevauchements).toEqual([]);
  await page.emulateMedia({ colorScheme: 'dark' });
  await capturer(page, 'accueil-4-telephone-sombre');
});
