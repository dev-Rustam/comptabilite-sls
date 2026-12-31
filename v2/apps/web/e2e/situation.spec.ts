import type { Locator, Page } from '@playwright/test';
import {
  annee,
  appeler,
  aujourdhui,
  aujourdhuiFr,
  autreNavigateur,
  capturer,
  connecter,
  connecterComptable,
  debordement,
  deposer,
  dit,
  estPdf,
  expect,
  hasard,
  message,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  pdf,
  pret,
  releve,
  silence,
  telecharger,
  test,
} from './outils/parcours';

const MOT_DE_PASSE = 'Parapluie-Orange-3391';
const an = annee();
const onglets = (page: Page): Promise<string[]> =>
  page.getByRole('navigation', { name: 'Onglets' }).getByRole('link').allTextContents();
const lignes = (page: Page): Locator => page.getByTestId('liste-banque-bis').locator('tbody tr');
const ligne = (page: Page, nom: string | RegExp): Locator => lignes(page).filter({ hasText: nom });

async function creerCompte(page: Page, corps: object): Promise<void> {
  const r = await appeler(page, '/api/compta/comptes', {
    methode: 'POST',
    corps: { password: MOT_DE_PASSE, ...corps },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBe(200);
}

/** Le super administrateur ouvre le profil d'un comptable et choisit son onglet Situation. */
async function regler(page: Page, mail: string, nom: string, mode: string): Promise<void> {
  await page.goto('/admin');
  await page.getByRole('searchbox', { name: 'Chercher un compte ou une société' }).fill(mail);
  await expect(page.getByTestId('comptes').locator('tbody tr')).toHaveCount(1);
  await page.getByTestId('comptes').getByRole('link', { name: nom }).click();
  const carte = page.getByTestId('situation');
  await expect(carte.getByRole('radio', { name: 'Fermée' })).toBeChecked();
  await carte.getByRole('radio', { name: mode }).check();
  await dit(page, `Onglet Situation : ${mode.toLowerCase()}`);
  await expect(carte.getByRole('radio', { name: mode })).toBeChecked();
}

// personnes, cabinets et sociétés inventés
test('« Situation en plus » : Banque bis reprend Banque, le comptable ventile, et Comptabilité bis sort les mêmes documents', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const mail = `martin-${cle}@cabinet.example`;
  await connecter(page);
  const id = await nouvelleSociete(page, `Boulangerie ${cle}`);
  await creerCompte(page, {
    login: mail,
    nom: 'Cabinet Martin',
    role: 'comptable',
    societes: [id],
  });
  await creerCompte(page, {
    login: `camille-${cle}@exemple.example`,
    nom: 'Camille',
    role: 'client',
    societes: [id],
  });
  await page.goto(`/s/${id}/banque`);
  await pret(page);
  await page.getByTestId('import-banque').setInputFiles({
    name: 'releve.csv',
    mimeType: 'text/csv',
    buffer: releve([
      ['CB BRICOMAN MASSY', '-120,00'],
      ['CB BRICOMAN EVRY', '-60,00'],
      ['RESTAURANT LE PORT', '-46,00'],
      ['VIR ZORGLUB KX', '-300,00'],
      ['VIR CLIENT DUPONT', '1200,00'],
    ]),
  });
  await dit(page, '5 lignes ajoutées');

  // 1. fermée au début : ni l'onglet, ni l'adresse
  const { page: M, erreurs } = await autreNavigateur(browser);
  await connecterComptable(M, mail, MOT_DE_PASSE);
  await M.goto(`/s/${id}`);
  await pret(M);
  expect(await onglets(M)).not.toContain('Situation');
  await M.goto(`/s/${id}/situation`);
  await expect(M.getByText('L’onglet Situation n’est pas ouvert pour toi.')).toBeVisible();

  // 2. le super administrateur l'ouvre à ce comptable
  await regler(page, mail, 'Cabinet Martin', 'Situation en plus');
  await capturer(page, 'situation-1-super-admin');

  // 3. Banque bis se remplit toute seule avec Banque, dans l'ordre des dates, numéros compris
  await M.goto(`/s/${id}`);
  await pret(M);
  expect((await onglets(M)).slice(-2)).toEqual(['Situation', 'Société']);
  await ouvrirOnglet(M, 'Situation');
  await dit(M, '5 opérations reprises de Banque');
  await expect(lignes(M)).toHaveCount(5);
  for (let n = 1; n <= 5; n++) await expect(ligne(M, `BQ-${an}-000${n}`)).toHaveCount(1);
  await expect(ligne(M, 'BRICOMAN MASSY')).toContainText('Sûr');
  await expect(ligne(M, 'BRICOMAN MASSY')).toContainText('20,00 €');
  await expect(ligne(M, 'LE PORT')).toContainText('À vérifier');
  await expect(ligne(M, 'ZORGLUB')).toContainText('Inconnu');
  await expect(M.getByTestId('phrase-bis')).toHaveText('5 lignes à valider sur 5');
  await capturer(M, 'situation-2-banque-bis');

  // 4. les deux Bricoman d'un coup ; le nom inconnu se range en choisissant son compte
  await silence(M);
  await ligne(M, 'BRICOMAN MASSY')
    .getByRole('button', { name: 'Valider les 2 « BRICOMAN »' })
    .click();
  await dit(M, '2 lignes validées');
  await expect(ligne(M, 'BRICOMAN').filter({ hasText: 'Validée' })).toHaveCount(2);
  await silence(M);
  const compte = ligne(M, 'ZORGLUB').getByRole('combobox', { name: 'Compte de VIR ZORGLUB KX' });
  await compte.fill('6226');
  await compte.press('Enter');
  await dit(M, '1 ligne validée');
  await expect(ligne(M, 'ZORGLUB')).toContainText('50,00 €');

  // 5. le repas a de l'alcool : la ligne se partage entre deux taux
  await ligne(M, 'LE PORT').getByRole('button', { name: 'Ventiler' }).click();
  const F = M.getByRole('dialog', { name: 'Ventiler la ligne' });
  await expect(F.getByText('Proposition à valider')).toBeVisible();
  await F.getByRole('button', { name: 'Répartir sur un compte de plus' }).click();
  await F.getByLabel('Montant de la ligne 1').fill('34');
  await expect(F.getByTestId('reste-bis')).toHaveText('Il reste 12,00 € à répartir');
  await F.getByRole('combobox', { name: 'Compte de la ligne 2' }).fill('6256');
  await F.getByLabel('Montant de la ligne 2').fill('12');
  await F.getByLabel('Taux de TVA de la ligne 2').selectOption('20');
  await expect(F.getByLabel('TVA de la ligne 2', { exact: true })).toHaveValue('2,00');
  await expect(F.getByTestId('reste-bis')).toHaveText('46,00 € répartis');
  await expect(F.getByTestId('ecritures-bis').locator('tbody tr').last()).toContainText('46,00 €');
  await capturer(M, 'situation-3-ventiler');
  await F.getByRole('button', { name: 'Enregistrer et valider' }).click();
  await expect(F).toHaveCount(0);
  await expect(ligne(M, 'LE PORT')).toContainText('Réparti sur 2 comptes');
  await expect(ligne(M, 'LE PORT')).toContainText('5,09 €');

  // 6. Comptabilité bis : les mêmes documents, calculés avec Banque bis ; Banque n'a pas bougé
  await ouvrirPage(M, 'Situation', 'Comptabilité bis');
  await expect(M.getByRole('heading', { name: 'Comptabilité bis', level: 2 })).toBeVisible();
  await expect(M.getByTestId('reste-a-valider')).toContainText('1 ligne de la période à valider');
  const tva = M.getByTestId('tva-bis');
  await expect(tva.locator('tr', { hasText: 'Ventes à 20 %' })).toContainText('1 000,00 €');
  // 200 collectés, moins 20 + 10 + 50 + 5,09
  await expect(tva.locator('tr', { hasText: 'TVA à payer' })).toContainText('114,91 €');
  await capturer(M, 'situation-4-comptabilite-bis');
  const choix = M.getByTestId('telecharger');
  await choix.getByLabel('Document').selectOption('fec');
  const fec = await telecharger(M, () =>
    choix.getByRole('button', { name: 'Télécharger' }).click(),
  );
  const texte = fec.octets.toString('utf8');
  expect(fec.nom).not.toContain('situation');
  expect(texte).toContain(`BQ-${an}-0001`);
  expect(texte).toContain('44566');
  await choix.getByLabel('Document').selectOption('comptes');
  const comptes = await telecharger(M, () =>
    choix.getByRole('button', { name: 'Télécharger' }).click(),
  );
  expect(comptes.nom).toMatch(/^situation-/);
  expect(estPdf(comptes.octets)).toBe(true);
  // la page « Bilan et liasse » s'ouvre ici, avec les chiffres de Banque bis
  await M.getByTestId('etat-fiscal').getByRole('link').click();
  await M.waitForURL(/\/situation\/comptabilite\/bilan-liasse$/);
  await expect(M.getByText('Bilan et liasse, avec Banque bis')).toBeVisible();
  await expect(M.getByRole('main')).toContainText('Toutes classées');
  await M.goto(`/s/${id}/banque`);
  await pret(M);
  await expect(
    M.getByTestId('liste-banque').locator('tbody tr', { hasText: 'Rapproché' }),
  ).toHaveCount(0);

  // 7. ce client passe aux documents scannés : Banque reçoit les comptes validés
  await ouvrirOnglet(M, 'Situation');
  await M.getByRole('button', { name: 'Passer au dossier complet' }).click();
  const P = M.getByRole('dialog', { name: 'Passer au dossier complet' });
  await expect(P.getByTestId('resume-passage')).toContainText('1 à classer dans Banque');
  await capturer(M, 'situation-5-dossier-complet');
  await P.getByRole('button', { name: 'Copier dans Banque' }).click();
  await dit(M, 'Banque est à jour avec Banque bis');
  await ouvrirOnglet(M, 'Banque');
  await expect(
    M.getByTestId('liste-banque')
      .locator('tbody tr')
      .filter({ hasText: /^Rapproché|Rapproché/ }),
  ).toHaveCount(4);

  // 8. son client ne voit rien de tout ça
  const { page: C } = await autreNavigateur(browser);
  await connecter(C, `camille-${cle}@exemple.example`, MOT_DE_PASSE);
  await C.goto(`/s/${id}/situation`);
  await expect(C.getByText('Cette page n’est pas ouverte pour toi')).toBeVisible();
  expect(await onglets(C)).not.toContain('Situation');
  expect(erreurs).toEqual([]);
});

test('« Situation seule » : le comptable tape ses lignes au clavier, recopie les numéros et sort le bilan', async ({
  page,
  browser,
}) => {
  const cle = hasard();
  const mail = `durand-${cle}@cabinet.example`;
  await connecter(page);
  const id = await nouvelleSociete(page, `Menuiserie ${cle}`);
  await creerCompte(page, {
    login: mail,
    nom: 'Cabinet Durand',
    role: 'comptable',
    societes: [id],
  });
  await regler(page, mail, 'Cabinet Durand', 'Situation seule');

  // 1. il n'a que Situation et Société, et le reste est vraiment fermé
  const { page: D, erreurs } = await autreNavigateur(browser);
  await connecterComptable(D, mail, MOT_DE_PASSE);
  await D.goto(`/s/${id}`);
  await D.waitForURL(new RegExp(`/s/${id}/situation$`));
  await pret(D);
  expect(await onglets(D)).toEqual(['Situation', 'Société']);
  await D.goto(`/s/${id}/banque`);
  await expect(D.getByText('Cette page n’est pas ouverte pour toi')).toBeVisible();
  expect(
    (await appeler(D, `/api/compta/societes/${id}/exports/fec?format=txt&annee=${an}&trimestre=0`))
      .statut,
  ).toBe(403);
  await D.goto(`/s/${id}/situation`);
  await pret(D);

  // 2. au clavier : date, nom, montant, Entrée
  const S = D.getByTestId('saisie');
  const jour = aujourdhui().slice(8);
  const taper = async (suite: readonly string[]): Promise<void> => {
    for (const t of suite) {
      if (t) await D.keyboard.type(t);
      await D.keyboard.press('Tab');
    }
  };
  await S.getByLabel('Date').fill(aujourdhuiFr());
  await S.getByLabel('Nom').fill('Bricoman');
  await expect(S.getByTestId('proposition')).toContainText('Proposé');
  await S.getByLabel('Montant payé').fill('120');
  await expect(S.getByLabel('TVA', { exact: true })).toHaveValue('20,00');
  await capturer(D, 'situation-6-saisie');
  await D.keyboard.press('Enter');
  await expect(S.getByTestId('derniere-ligne')).toContainText(`BQ-${an}-0001`);
  // le curseur est revenu sur la date : la suivante se tape sans toucher à la souris
  await expect(S.getByLabel('Date')).toBeFocused();
  await taper([jour, 'Loyer atelier', '900', '', '6132']);
  await expect(S.getByLabel('Taux de TVA')).toHaveValue('0');
  await D.keyboard.press('Enter');
  await expect(S.getByTestId('derniere-ligne')).toContainText(`BQ-${an}-0002`);
  await taper(['', 'Dupont escalier', '+2400']);
  await D.keyboard.press('Enter');
  await expect(S.getByTestId('derniere-ligne')).toContainText(`BQ-${an}-0003`);
  await expect(ligne(D, 'Dupont escalier')).toContainText('2 400,00 €');

  // 3. la caisse a sa propre suite de numéros
  await S.getByRole('button', { name: 'Caisse' }).click();
  await S.getByLabel('Nom').fill('La Poste');
  await S.getByLabel('Montant payé').fill('14,31');
  await D.keyboard.press('Enter');
  await expect(S.getByTestId('derniere-ligne')).toContainText(`CA-${an}-0001`);

  // 4. un numéro à lui, déjà pris : prévenu, il peut le garder
  await S.getByRole('button', { name: 'Banque' }).click();
  await S.getByLabel('Nom').fill('Bricoman');
  await S.getByLabel('Montant payé').fill('60');
  await S.getByLabel('N° de pièce').fill(`bq-${an}-0001`);
  await D.keyboard.press('Enter');
  await expect(S.getByRole('alert')).toContainText('est déjà sur « Bricoman »');
  await D.keyboard.press('Enter');
  await expect(ligne(D, 'Bricoman')).toHaveCount(2);
  await expect(S.getByRole('alert')).toHaveCount(0);

  // 5. un papier introuvable ; un autre document joint quand même ; la liste du mois à imprimer
  await ligne(D, 'La Poste').getByRole('checkbox', { name: 'papier manquant' }).check();
  await dit(D, 'Papier noté manquant');
  await deposer(
    ligne(D, 'Loyer atelier').locator('input[type=file]'),
    'quittance.pdf',
    'application/pdf',
    pdf(['QUITTANCE DE LOYER', 'Total 900,00 €']),
  );
  await dit(D, 'Document joint');
  await expect(
    ligne(D, 'Loyer atelier').getByRole('link', { name: 'Voir le document' }),
  ).toBeVisible();
  await expect(D.getByRole('button', { name: 'Papiers manquants (1)' })).toBeVisible();
  const liste = await telecharger(D, () =>
    D.getByRole('button', { name: 'Imprimer la liste des pièces' }).click(),
  );
  expect(liste.nom).toBe(`pieces-${aujourdhui().slice(0, 7)}.pdf`);
  expect(estPdf(liste.octets)).toBe(true);

  // 6. une ligne retirée garde son numéro, et se remet
  await ligne(D, 'La Poste').getByRole('button', { name: 'Ventiler' }).click();
  await D.getByRole('dialog').getByRole('button', { name: 'Retirer la ligne' }).click();
  await D.getByRole('dialog').getByRole('button', { name: 'Confirmer : la retirer' }).click();
  await expect(lignes(D)).toHaveCount(4);
  await D.getByRole('button', { name: /^Retirées/ }).click();
  await silence(D);
  await D.getByRole('button', { name: 'Remettre' }).click();
  await dit(D, 'Ligne remise');
  await D.getByRole('button', { name: /^Toutes/ }).click();
  await expect(ligne(D, `CA-${an}-0001`)).toContainText('La Poste');
  await capturer(D, 'situation-7-lignes');

  // 7. le stock compté à la main et la société en règle : la liasse sort de Banque bis
  await ouvrirPage(D, 'Situation', 'Comptabilité bis');
  const stock = D.getByTestId('stock-compte');
  await stock.getByLabel(`Au 31 décembre ${an}`).fill('500');
  await stock.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(D, 'Stock enregistré');
  await expect(D.getByTestId('avant-envoi')).toContainText('500,00 € (compté à la main)');
  await expect(D.getByTestId('balance')).toContainText('530');
  const choix = D.getByTestId('telecharger');
  await choix.getByLabel('Document').selectOption('liasse');
  const liasse = await telecharger(D, () =>
    choix.getByRole('button', { name: 'Télécharger' }).click(),
  );
  expect(liasse.nom).toMatch(/^situation-/);
  expect(estPdf(liasse.octets)).toBe(true);
  await ouvrirOnglet(D, 'Société');
  await expect(
    D.getByRole('navigation', { name: 'Pages de Société' }).getByRole('link'),
  ).toHaveText([
    'Infos',
    'Bilan et liasse',
    'Comptes bancaires',
    'Connexions',
    'Utilisateurs et sécurité',
  ]);
  await ouvrirPage(D, 'Société', 'Bilan et liasse');
  await capturer(D, 'situation-8-societe');

  // 8. dans la liste de ses clients, les points à voir viennent de Banque bis
  await D.goto('/cabinet');
  await D.getByRole('button', { name: `Menuiserie ${cle}` }).click();
  await expect(D.getByTestId('points-client')).toContainText('1 papier manquant');
  await D.getByTestId('points-client').getByRole('link', { name: '1 papier manquant' }).click();
  await D.waitForURL(new RegExp(`/s/${id}/situation$`));

  // 9. sur téléphone, rien ne dépasse
  await D.setViewportSize({ width: 390, height: 844 });
  await pret(D);
  await expect(lignes(D).first()).toBeVisible();
  expect(await debordement(D)).toBe(0);
  await capturer(D, 'situation-9-telephone');
  await ouvrirPage(D, 'Situation', 'Comptabilité bis');
  await expect(D.getByTestId('tva-bis')).toBeVisible();
  expect(await debordement(D)).toBe(0);
  await expect(message(D)).toBeEmpty();
  expect(erreurs).toEqual([]);
});
