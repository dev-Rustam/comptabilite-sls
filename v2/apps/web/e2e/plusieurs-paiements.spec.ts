import {
  aujourdhui,
  aujourdhuiFr,
  appeler,
  connecter,
  deposer,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  pdf,
  silence,
  test,
} from './outils/parcours';

const facture = (nom: string, numero: string, ht: string, tva: string, ttc: string): Buffer =>
  pdf([
    nom,
    `Facture n° ${numero}`,
    `Date : ${aujourdhuiFr()}`,
    `Total HT ${ht} €`,
    `TVA 20 % ${tva} €`,
    `Total TTC ${ttc} €`,
  ]);

test('une facture payée en plusieurs fois : reliée toute seule si le total est exact, sinon l’écart est dit', async ({
  page,
}) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours Plusieurs Paiements');
  const paiement = (libelle: string, montant: number): object => ({
    op: 'ajouter',
    collection: 'banque',
    donnees: { date: aujourdhui(), libelle, montant },
  });
  const r = await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        paiement('PRLV SEPA TELEPHONIE INVENTEE', -70),
        paiement('PRLV SEPA TELEPHONIE INVENTEE SOLDE', -50),
        paiement('PRLV SEPA MENUISERIE EXEMPLE ACOMPTE', -60),
        paiement('PRLV SEPA MENUISERIE EXEMPLE SOLDE', -40),
        paiement('CB RESTAURANT ESSAI', -23.5),
      ],
    },
  });
  expect(r.statut).toBeLessThan(300);
  await page.reload();
  await ouvrirOnglet(page, 'Justificatifs');
  const pieces = page.getByTestId('liste-pieces').locator('tbody tr');

  // 70 + 50 = 120 : les deux paiements se relient à la lecture de la facture
  const depot = page.getByTestId('depot-justificatifs');
  await deposer(
    depot,
    'telephonie.pdf',
    'application/pdf',
    facture('TELEPHONIE INVENTEE', 'T-1', '100,00', '20,00', '120,00'),
  );
  const telephonie = pieces.filter({ hasText: 'telephonie.pdf' });
  await expect(telephonie).toContainText('Payé en 2 fois', { timeout: 30_000 });
  await expect(telephonie).toContainText('Achat créé');

  // 60 + 40 pour 100,03 € : rien ne se relie tout seul, le groupe est proposé avec son écart
  await deposer(
    depot,
    'menuiserie.pdf',
    'application/pdf',
    facture('MENUISERIE EXEMPLE', 'M-7', '83,36', '16,67', '100,03'),
  );
  const menuiserie = pieces.filter({ hasText: 'menuiserie.pdf' });
  await expect(menuiserie).toContainText(/100,03\s€/, { timeout: 30_000 });
  await expect(menuiserie).not.toContainText('Payé');
  await menuiserie.getByRole('button', { name: 'Chercher', exact: true }).click();
  const choix = page.getByRole('dialog', { name: /Paiement de la facture/ });
  await expect(choix.getByTestId('groupe-propose')).toContainText(
    /Ces 2 paiements font 100,00\s€ : il manque 0,03\s€\./,
  );
  await choix.getByRole('button', { name: 'Les cocher' }).click();
  await expect(choix.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await silence(page);
  await choix.getByRole('button', { name: 'Relier malgré l’écart' }).click();
  await dit(page, /Paiements reliés à la facture · il manque 0,03\s€/);
  await expect(menuiserie).toContainText(/Payé en 2 fois · il manque 0,03\s€/);

  // la page de l'achat montre ses deux paiements ; un paiement décoché, l'autre « complète le total »
  await ouvrirOnglet(page, 'Achats et imports');
  const achats = page.getByTestId('liste-achats').locator('tbody tr');
  await expect(achats).toHaveCount(2);
  const achat = achats.filter({ hasText: /telephonie/i }).first();
  await expect(achat).toContainText('Payé en 2 fois');
  await achat.getByRole('link').first().click();
  const bloc = page.getByTestId('paiement-relie');
  await expect(bloc.getByRole('listitem')).toHaveCount(2);
  await bloc.getByRole('button', { name: 'Changer' }).click();
  const change = page.getByRole('dialog', { name: /Paiement de la facture/ });
  const solde = change.getByRole('listitem').filter({ hasText: 'SOLDE' });
  await solde.getByRole('checkbox').uncheck();
  await expect(change.getByTestId('ecart-paiements')).toContainText(/Il manque 50,00\s€/);
  await expect(solde).toContainText('complète le total');
  await silence(page);
  await change.getByRole('button', { name: 'Relier malgré l’écart' }).click();
  await dit(page, /il manque 50,00\s€/);
  await expect(bloc).toContainText(/Payé en partie · il manque 50,00\s€/);

  // décoché à la main, il ne revient pas tout seul : même après un rapprochement
  const encore = await appeler(page, `/api/compta/societes/${societe}/rapprocher`, {
    methode: 'POST',
  });
  expect(encore.statut).toBe(200);
  await page.reload();
  await expect(bloc).toContainText(/Payé en partie · il manque 50,00\s€/);
});
