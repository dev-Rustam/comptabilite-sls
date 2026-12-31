import type { Locator, Page } from '@playwright/test';
import {
  afficherMontants,
  appeler,
  aujourdhui,
  aujourdhuiFr,
  connecter,
  creerFacture,
  deposer,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  pdf,
  releve,
  silence,
  test,
} from './outils/parcours';

/** Choisit un compte par son numéro dans un champ de recherche. */
async function choisirCompte(page: Page, champ: Locator, numero: string): Promise<void> {
  await champ.fill(numero);
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(numero);
  await champ.press('ArrowDown');
  await champ.press('Enter');
}

const boite = (page: Page, nom: string): Locator =>
  page.getByRole('group', { name: 'Afficher' }).getByRole('button', { name: nom });

test('une facture de vente : sa page, sa ventilation, sa note, son rangement et son historique', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Ventilation');
  await ouvrirOnglet(page, 'Ventes');
  await creerFacture(page, { client: 'Menuiserie Exemple', designation: 'Pose', prix: '1000' });
  await creerFacture(page, { client: 'Boulangerie Essai', designation: 'Étagères', prix: '80' });

  // un clic sur la ligne ouvre la page de la facture, avec son PDF dessiné dans la page
  const lignes = page.getByTestId('liste-factures').locator('tbody tr');
  const ligne = lignes.filter({ hasText: 'Menuiserie Exemple' });
  await ligne.getByText('1 200,00 €').click();
  await expect(page).toHaveURL(/\/ventes\/facture\/[a-f0-9]+$/);
  await expect(page.getByTestId('page-pdf')).toHaveAttribute('data-dessinee', 'oui');

  // la ventilation est remplie d'avance ; les écritures suivent
  const V = page.getByTestId('ventilation');
  const ecritures = V.getByTestId('ecritures');
  await expect(V.getByRole('combobox', { name: 'Compte de la ligne 1' })).toHaveValue(/^707 /);
  await expect(ecritures).toContainText('1 000,00 €');

  // en deux lignes : la seconde reçoit ce qui reste
  await V.getByRole('button', { name: 'Ajouter une ligne' }).click();
  await V.getByLabel('Montant HT').first().fill('600');
  await expect(V.getByTestId('reste-ventilation')).toContainText('Il reste 400,00 € à ventiler');
  await V.getByLabel('Montant HT').nth(1).fill('400');
  await choisirCompte(page, V.getByRole('combobox', { name: 'Compte de la ligne 2' }), '706');
  await expect(ecritures.locator('tr', { hasText: '706' })).toContainText('400,00 €');
  await expect(ecritures.locator('tr', { hasText: '44571' })).toContainText('200,00 €');
  await V.getByRole('button', { name: 'Enregistrer la ventilation' }).click();
  await dit(page, 'Ventilation enregistrée');

  // une note, puis l'historique dit qui a fait quoi
  await page.getByRole('tab', { name: 'Note' }).click();
  await page.getByLabel(/Note sur ce document/).fill('Relancer en janvier');
  await page.getByRole('button', { name: 'Enregistrer la note' }).click();
  await dit(page, 'Note enregistrée');
  await page.getByRole('tab', { name: 'Historique' }).click();
  await expect(page.getByTestId('historique').locator('li')).toHaveText([
    /Modifié : note/,
    /Modifié : ventilation/,
    /Créé/,
  ]);

  // tout est encore là après rechargement
  await page.reload();
  await expect(page.getByTestId('ligne-ventilation')).toHaveCount(2);

  // de document en document, puis archivée : elle quitte la boîte sans quitter la comptabilité
  await page.getByRole('link', { name: 'Précédent' }).click();
  await expect(page.getByRole('heading', { name: /^Facture / })).toContainText('-0002');
  await page.getByRole('link', { name: 'Suivant' }).click();
  await expect(page.getByRole('heading', { name: /^Facture / })).toContainText('-0001');
  await page.getByRole('button', { name: 'Archiver' }).first().click();
  await dit(page, '1 document archivé');
  await page.getByRole('link', { name: 'Retour' }).click();
  await expect(lignes).toHaveCount(1);
  await boite(page, 'Archives').click();
  await expect(ligne).toContainText('Ventilé sur 2 comptes');
  await ouvrirOnglet(page, 'Accueil');
  await afficherMontants(page);
  await expect(page.getByTestId('tva-montant')).toHaveText('216,00 €');

  // plusieurs documents à la fois, avec les cases à cocher
  await ouvrirOnglet(page, 'Ventes');
  await boite(page, 'Boîte de réception').click();
  await page.getByLabel('Tout cocher').check();
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Envoyer à la validation' }).click();
  await dit(page, '1 document envoyé à la validation');
  await expect(boite(page, 'À valider')).toContainText('(1)');
});

test('un justificatif et une opération bancaire se ventilent, avec leur TVA', async ({ page }) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours Ventilation Banque');

  // une facture déposée sans paiement : enregistrer sa ventilation crée l'achat
  await ouvrirOnglet(page, 'Justificatifs');
  await deposer(
    page.getByTestId('depot-justificatifs'),
    'facture-essai.pdf',
    'application/pdf',
    pdf([
      'FOURNITURES EXEMPLE',
      'Facture n° FX-7',
      `Date : ${aujourdhuiFr()}`,
      'Total HT 100,00 €',
      'TVA 20 % 20,00 €',
      'Total TTC 120,00 €',
    ]),
  );
  const piece = page.getByTestId('liste-pieces').locator('tr', { hasText: 'facture-essai.pdf' });
  await expect(piece).toContainText('120,00 €', { timeout: 60_000 });
  await piece.getByRole('link', { name: 'facture-essai.pdf' }).click();
  await expect(page.getByTestId('page-pdf')).toHaveAttribute('data-dessinee', 'oui');
  const V = page.getByTestId('ventilation');
  await choisirCompte(page, V.getByRole('combobox', { name: 'Compte de la ligne 1' }), '6063');
  await V.getByRole('button', { name: 'Enregistrer la ventilation' }).click();
  await dit(page, 'Achat créé avec sa facture');
  await ouvrirOnglet(page, 'Achats et imports');
  const achat = page.getByTestId('liste-achats').locator('tbody tr').first();
  await expect(achat).toContainText('100,00 €');
  await expect(achat.getByRole('combobox')).toHaveValue(/^6063 /);
  await ouvrirPage(page, 'Achats et imports', 'Fournisseurs');
  await expect(page.getByTestId('liste-fournisseurs')).toContainText('120,00 €');

  // une règle : elle propose son compte dans Transactions
  await ouvrirOnglet(page, 'Banque');
  await ouvrirPage(page, 'Banque', 'Règles');
  await page.getByLabel('Mot du libellé bancaire').fill('papeterie');
  await choisirCompte(page, page.getByRole('combobox', { name: 'Compte à proposer' }), '6064');
  await page.getByRole('button', { name: 'Ajouter la règle' }).click();
  await dit(page, 'Règle enregistrée');
  await ouvrirPage(page, 'Banque', 'Transactions');
  await deposer(
    page.getByTestId('import-banque'),
    'releve.csv',
    'text/csv',
    releve([
      ['CB PAPETERIE ESSAI', '-60,00'],
      ['REMISE CB TERMINAL', '117,00'],
    ]),
  );
  await dit(page, /2 lignes? ajoutées?/);
  const papeterie = page.getByTestId('liste-banque').locator('tr', { hasText: 'PAPETERIE' });
  await expect(papeterie).toContainText('ta règle');
  await expect(papeterie).toContainText('Correspondance');
  await papeterie.getByRole('button', { name: 'OK' }).click();
  await expect(papeterie).toContainText('Rapproché');

  // un encaissement net de commission : 120,00 € de vente TTC, 3,00 € de frais
  const remise = page.getByTestId('liste-banque').locator('tr', { hasText: 'REMISE CB' });
  await remise.getByRole('button', { name: 'Ventiler' }).click();
  const fenetre = page.getByRole('dialog');
  await choisirCompte(page, fenetre.getByRole('combobox', { name: 'Compte de la ligne 1' }), '707');
  await fenetre.getByLabel('Montant HT').fill('100');
  await fenetre.getByLabel('TVA', { exact: true }).fill('20');
  await fenetre.getByRole('button', { name: 'Ajouter une ligne' }).click();
  await expect(fenetre.getByLabel('Montant HT').nth(1)).toHaveValue('-3,00');
  // à la souris cette fois : la liste se laisse cliquer par-dessus la fenêtre
  await fenetre.getByRole('combobox', { name: 'Compte de la ligne 2' }).fill('627');
  await page.getByRole('option', { name: /627/ }).first().click();
  await expect(fenetre.getByTestId('ecritures')).toContainText('117,00 €');
  await silence(page);
  await fenetre.getByRole('button', { name: 'Enregistrer la ventilation' }).click();
  await dit(page, 'Ventilation enregistrée');
  await page.keyboard.press('Escape');
  await expect(remise).toContainText('Ventilé sur 2 comptes');
  await expect(remise).toContainText('20,00 €');

  // la TVA du mois : 20 € collectés, 20 € déduits
  await ouvrirOnglet(page, 'Accueil');
  await afficherMontants(page);
  await expect(page.getByTestId('tva-montant')).toHaveText('0,00 €');
});

/** Garde une image de l'écran, seulement quand on la demande (`CAPTURES=dossier`). */
const capture = async (page: Page, nom: string): Promise<void> => {
  const dossier = process.env.CAPTURES;
  if (dossier) await page.screenshot({ path: `${dossier}/${nom}`, fullPage: true });
};

test('un plein et un billet de train ne récupèrent pas toute leur TVA, sauf si on le décide', async ({
  page,
}) => {
  await connecter(page);
  await nouvelleSociete(page, 'Parcours TVA Récupérée');
  await ouvrirOnglet(page, 'Banque');
  await deposer(
    page.getByTestId('import-banque'),
    'releve.csv',
    'text/csv',
    releve([
      ['CB STATION DU LAC', '-60,00'],
      ['CB SNCF VOYAGEURS', '-110,00'],
    ]),
  );
  await dit(page, /2 lignes? ajoutées?/);
  const ligne = (nom: string): Locator =>
    page.getByTestId('liste-banque').locator('tbody tr', { hasText: nom });
  for (const [nom, ht, taux, tva, ttc] of [
    ['STATION DU LAC', '50,00', '20', '10,00', '60,00'],
    ['SNCF VOYAGEURS', '100,00', '10', '10,00', '110,00'],
  ] as const) {
    await deposer(
      ligne(nom).locator('input[type=file]'),
      `${nom.toLowerCase().replaceAll(' ', '-')}.pdf`,
      'application/pdf',
      pdf([
        nom,
        `Facture n° ${taux}-1`,
        `Date : ${aujourdhuiFr()}`,
        `Total HT ${ht} €`,
        `Montant TVA : ${tva} €`,
        `Total TTC ${ttc} €`,
      ]),
    );
    await expect(ligne(nom)).toContainText('Voir la facture', { timeout: 60_000 });
    await ligne(nom).getByRole('button', { name: 'OK' }).click();
    await expect(ligne(nom)).toContainText('Rapproché');
  }

  // 80 % sur le plein, rien sur le train, et la raison est écrite
  await expect(ligne('STATION')).toContainText('8,00 €');
  await expect(ligne('SNCF')).toContainText('non récupérable');
  await capture(page, 'tva-1-liste.png');

  await ligne('SNCF').getByRole('link', { name: /SNCF/ }).click();
  const encart = page.getByTestId('tva-recuperee');
  await expect(encart).toContainText('TVA de la facture : 10,00 € · déduite : 0,00 €');
  await expect(encart).toContainText('Transport de personnes : TVA non récupérable.');
  await capture(page, 'tva-2-train.png');

  // des utilitaires : toute la TVA des pleins
  await ouvrirPage(page, 'Banque', 'Règles');
  await page.getByLabel('Les véhicules de la société').selectOption('100');
  await dit(page, 'Carburant : 100 % de la TVA récupérée');
  await capture(page, 'tva-3-regles.png');
  await ouvrirPage(page, 'Banque', 'Transactions');
  await expect(ligne('STATION')).toContainText('10,00 €');
  await ouvrirPage(page, 'Banque', 'Règles');
  await page.getByLabel('Les véhicules de la société').selectOption('80');
  await dit(page, 'Carburant : 80 % de la TVA récupérée');

  // un véhicule à part : on décide pour une seule opération, et on peut revenir à la règle
  await ouvrirPage(page, 'Banque', 'Transactions');
  await ligne('STATION').getByRole('button', { name: 'Ventiler' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('button', { name: 'Tout récupérer (10,00 €)' }).click();
  await expect(fenetre.getByTestId('tva-recuperee')).toContainText('Tu as choisi ce montant');
  await expect(fenetre.getByTestId('ecritures')).toContainText('50,00 €');
  await capture(page, 'tva-4-ventiler.png');
  await fenetre.getByRole('button', { name: 'Suivre la règle (8,00 €)' }).click();
  await expect(fenetre.getByTestId('tva-recuperee')).toContainText('déduite : 8,00 €');
  await page.keyboard.press('Escape');
  await expect(ligne('STATION')).toContainText('8,00 €');

  // la déclaration ne compte que les 8 € du plein
  await ouvrirOnglet(page, 'TVA');
  await expect(page.getByTestId('ca3')).toContainText('8,00 €');
});

// personnes, commerces et montants inventés
test('les achats et les notes de frais suivent la même règle de TVA', async ({ page }) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours TVA Achats');
  // des achats d'avant la règle, et un salarié
  const ancien = (fournisseur: string, cat: string): object => ({
    op: 'ajouter',
    collection: 'achats',
    donnees: {
      type: 'france',
      date: aujourdhui(),
      fournisseur,
      cat,
      ht: 100,
      tva: 20,
      produits: [],
    },
  });
  const r = await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        ancien('Rail Ancien SNCF', 'deplac'),
        ancien('Station Ancienne', 'carbu'),
        ancien('Hôtel Ancien', 'deplac'),
        {
          op: 'remplacer',
          collection: 'salaries',
          id: 's1',
          donnees: { nom: 'Camille Essai', entree: '2024-01-08' },
        },
      ],
    },
  });
  expect(r.statut).toBe(200);
  await page.reload();
  await ouvrirOnglet(page, 'Achats et imports');
  const ligne = (nom: string): Locator =>
    page.getByTestId('liste-achats').locator('tbody tr', { hasText: nom });

  // ils ne changent pas tout seuls : la liste le propose
  const trop = page.getByTestId('achats-trop-deduits');
  await expect(trop).toContainText('3 achats récupèrent trop de TVA');
  await capture(page, 'tva-5-achats-anciens.png');
  await trop
    .getByRole('listitem')
    .filter({ hasText: 'Hôtel' })
    .getByRole('button', { name: 'Garder' })
    .click();
  await expect(trop).toContainText('2 achats récupèrent trop de TVA');
  await trop.getByRole('button', { name: 'Corriger les 2' }).click();
  await dit(page, '2 achats corrigés');
  await expect(trop).toBeHidden();
  await expect(ligne('Rail Ancien')).toContainText('0,00 €');
  await expect(ligne('Station Ancienne')).toContainText(/16,00\s€\s*sur 20,00\s€/);
  await expect(ligne('Hôtel Ancien')).toContainText('20,00 €');

  // un nouvel achat : on tape la facture, la TVA à déduire suit
  await page.getByRole('button', { name: 'Nouvel achat' }).click();
  const fiche = page.getByRole('dialog', { name: 'Nouvel achat' });
  await fiche.getByRole('button', { name: 'Achat France / UE' }).click();
  await fiche.getByLabel('Fournisseur').fill('SNCF Voyageurs');
  await fiche.getByLabel('Montant HT (€)').fill('100');
  await fiche.getByLabel('TVA payée (€)').fill('10');
  await expect(fiche.getByLabel('TVA à déduire (€)')).toHaveValue('0,00');
  await expect(fiche).toContainText('Transport de personnes : TVA non récupérable.');
  await capture(page, 'tva-6-achat.png');
  await fiche.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await dit(page, 'Achat ajouté');
  await ligne('SNCF Voyageurs').getByRole('link', { name: 'SNCF Voyageurs' }).click();
  const encart = page.getByTestId('tva-recuperee');
  await expect(encart).toContainText('TVA de la facture : 10,00 € · déduite : 0,00 €');
  await expect(page.getByTestId('ecritures')).toContainText('110,00 €');
  await capture(page, 'tva-7-achat-page.png');
  await encart.getByRole('button', { name: 'Tout récupérer (10,00 €)' }).click();
  await expect(encart).toContainText('Tu as choisi ce montant');
  await encart.getByRole('button', { name: 'Suivre la règle (0,00 €)' }).click();
  await expect(encart).toContainText('déduite : 0,00 €');

  // une note de frais : un plein, payé par un salarié et remboursé en entier
  await ouvrirOnglet(page, 'Social');
  await page
    .getByRole('group', { name: 'Partie de Social' })
    .getByRole('button', { name: 'Notes de frais' })
    .click();
  await page.getByRole('button', { name: 'Nouvelle note de frais' }).click();
  const note = page.getByRole('dialog', { name: 'Nouvelle note de frais' });
  await note.getByLabel('Qui a payé ?').selectOption({ label: 'Camille Essai' });
  await note.getByLabel('Payé chez').fill('Super Essai');
  await note.getByRole('combobox', { name: 'Compte de charge' }).fill('carburant');
  await page.getByRole('option', { name: 'Carburant (6061)' }).click();
  await note.getByLabel('Montant payé, TTC (€)').fill('60');
  await note.getByRole('checkbox').check();
  await note.getByLabel('Dont TVA (€)').fill('10');
  await expect(note.getByLabel('TVA à déduire (€)')).toHaveValue('8,00');
  await expect(note.getByTestId('resume-note')).toContainText(
    /Dépense de la société : 52,00\s€ \+ TVA récupérée : 8,00\s€\. À rembourser à Camille Essai : 60,00\s€\./,
  );
  await capture(page, 'tva-8-note.png');
  await note.getByRole('button', { name: 'Créer la note de frais' }).click();
  await dit(page, /Note de frais enregistrée/);

  // des utilitaires : le plein du salarié suit aussi
  await ouvrirOnglet(page, 'Banque');
  await ouvrirPage(page, 'Banque', 'Règles');
  await page.getByLabel('Les véhicules de la société').selectOption('100');
  await dit(page, 'Carburant : 100 % de la TVA récupérée');
  await ouvrirOnglet(page, 'Achats et imports');
  await expect(ligne('Super Essai')).toContainText('10,00 €');
  await expect(ligne('Station Ancienne')).toContainText('20,00 €');
});
