import path from 'node:path';
import type { Page } from '@playwright/test';
import {
  afficherMontants,
  appeler,
  aujourdhui,
  autreNavigateur,
  connecter,
  connecterComptable,
  debordement,
  deposer,
  dit,
  estPdf,
  expect,
  hasard,
  ouvrirOnglet,
  pdf,
  pret,
  silence,
  telecharger,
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

/** Recharge la page : les onglets suivent ce que le comptable vient de choisir. */
async function relire(page: Page): Promise<void> {
  await page.reload();
  await pret(page);
}

async function faireUnBulletin(page: Page, nom: string): Promise<void> {
  await ouvrirOnglet(page, 'Social');
  await page.getByRole('button', { name: 'Nouveau salarié' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel('Nom et prénom').fill(nom);
  await fenetre.getByLabel('Emploi').fill('Vendeuse');
  await fenetre.getByLabel("Date d'entrée").fill('2024-01-08');
  await fenetre.getByLabel('Salaire de base mensuel brut (€)').fill('2100');
  await fenetre.getByRole('button', { name: /Créer|Enregistrer/ }).click();
  await dit(page, 'Salarié créé');
  await page.getByRole('button', { name: 'Faire le bulletin' }).click();
  await fenetre.getByLabel('Mois').fill(aujourdhui().slice(0, 7));
  await telecharger(page, () =>
    fenetre.getByRole('button', { name: 'Enregistrer et télécharger le bulletin' }).click(),
  );
  await dit(page, 'Bulletin enregistré dans la paie');
}

// personnes, cabinets et sociétés inventés
test('le client ouvre un écran simple, et son comptable choisit ce qu’il peut voir et faire', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const cle = hasard();
  const mail = `martin-${cle}@cabinet.example`;
  const societe = `Boulangerie ${cle}`;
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

  // le comptable prépare le dossier : une dépense sans ticket, et un bulletin de paie
  const martin = await autreNavigateur(browser);
  const M = martin.page;
  await connecterComptable(M, mail, MOT_DE_PASSE);
  const dossier = await appeler(M, '/api/compta/cabinet/clients', {
    methode: 'POST',
    corps: { nom: societe },
  });
  const { id } = dossier.corps as { id: string };
  const depense = await appeler(M, `/api/compta/societes/${id}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        {
          op: 'ajouter',
          collection: 'banque',
          donnees: { date: aujourdhui(), libelle: 'CB FARINE INVENTEE', montant: -120 },
        },
      ],
    },
  });
  expect(depense.statut, JSON.stringify(depense.corps)).toBeLessThan(300);
  await M.goto(`/s/${id}`);
  await pret(M);
  await faireUnBulletin(M, 'Dupont Marie');
  const invitation = await appeler(M, '/api/compta/cabinet/invitations', {
    methode: 'POST',
    corps: { societeId: id, nom: 'Camille Essai' },
  });
  const { jeton } = invitation.corps as { jeton: string };

  // 1. le client arrive sur son écran simple : quatre onglets, sa TVA, ce qui manque, ses bulletins
  const camille = await autreNavigateur(browser);
  const C = camille.page;
  await C.goto(`/invitation#${jeton}`);
  await C.getByLabel('E-mail (ce sera ton identifiant)').fill(`camille-${cle}@essai.example`);
  await C.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
  await C.getByLabel('Confirme le mot de passe').fill(MOT_DE_PASSE);
  await C.getByRole('button', { name: 'Créer mon compte' }).click();
  await C.waitForURL(new RegExp(`/s/${id}$`));
  await pret(C);
  expect(await onglets(C)).toEqual(['Accueil', 'Factures et devis', 'Justificatifs', 'Bulletins']);
  await expect(C.getByTestId('son-comptable')).toHaveText('Mon comptable : Cabinet Martin');
  // tout arrive caché, et l'argent du mois, qui contient les salaires, n'est pas pour lui
  await expect(C.getByTestId('tva-montant')).toHaveText('•••• €');
  await expect(C.getByRole('region', { name: 'Argent du mois' })).toHaveCount(0);
  await afficherMontants(C);
  await expect(C.getByTestId('tva-montant')).not.toContainText('••••');
  const chiffres = C.getByTestId('chiffres-client');
  await expect(chiffres.getByRole('link', { name: /Tickets manquants/ })).toContainText('1');
  await expect(C.getByTestId('liste-bulletins')).toContainText('Dupont Marie');

  // 2. il fait une facture depuis l'accueil : sa TVA et ce qu'on lui doit bougent aussitôt
  await C.getByRole('button', { name: 'Faire une facture' }).click();
  const fenetre = C.getByRole('dialog');
  await fenetre.getByPlaceholder('nom du client').fill('Salon de thé Exemple');
  await fenetre.getByLabel('Désignation').fill('Gâteaux pour un événement');
  await fenetre.getByLabel('Prix unit. HT').fill('500');
  await fenetre.getByRole('button', { name: 'Créer la facture' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(C.getByTestId('tva-montant')).toHaveText(/100,00/);
  await expect(chiffres.getByRole('link', { name: /Factures à encaisser/ })).toContainText(
    /600,00.*1 facture/s,
  );
  await capture(C, '1-accueil-client');
  await C.setViewportSize(TELEPHONE);
  expect(await debordement(C)).toBe(0);
  await capture(C, '2-accueil-client-telephone');
  await C.setViewportSize(ORDINATEUR);

  // 3. ses factures, sans compte comptable ni ventilation
  await ouvrirOnglet(C, 'Factures et devis');
  const factures = C.getByTestId('liste-factures');
  await expect(factures).toContainText('Salon de thé Exemple');
  await expect(factures.getByRole('columnheader', { name: 'Compte' })).toHaveCount(0);
  await expect(C.getByRole('link', { name: 'Comptes clients' })).toHaveCount(0);
  await capture(C, '3-factures-client');
  await factures.locator('tbody tr').first().locator('a').first().click();
  await expect(C.getByTestId('paiement-facture')).toBeVisible();
  await expect(C.getByText('Ventilation')).toHaveCount(0);
  await expect(C.getByRole('button', { name: 'Relier un paiement' })).toHaveCount(0);
  await expect(C.locator('canvas[data-dessinee]').first()).toBeVisible();
  await capture(C, '4-facture-client');
  await C.getByRole('button', { name: 'Elle est payée' }).click();
  await expect(C.getByTestId('paiement-facture')).toContainText('Payée');

  // 4. il ajoute le ticket qui manque ; envoyé par erreur, un document se retire
  await ouvrirOnglet(C, 'Justificatifs');
  await expect(C.getByTestId('nombre-manquants')).toHaveText('1');
  await capture(C, '5-justificatifs-client');
  const manquant = C.getByTestId('liste-tickets-manquants').locator('tbody tr');
  await expect(manquant).toContainText('CB FARINE INVENTEE');
  await deposer(
    manquant.locator('input[type="file"]'),
    'ticket-farine.pdf',
    'application/pdf',
    pdf(['MOULIN INVENTE', 'Total TTC 120,00 €']),
  );
  await dit(C, 'Document envoyé à ton comptable');
  await expect(C.getByTestId('nombre-manquants')).toHaveText('0');
  const envoyes = C.getByTestId('liste-documents-envoyes').locator('tbody tr');
  await expect(envoyes).toContainText('Rangé');
  await expect(envoyes.getByRole('button', { name: 'Retirer' })).toHaveCount(0);
  await silence(C);
  await deposer(
    C.getByTestId('depot-justificatifs'),
    'photo-de-vacances.pdf',
    'application/pdf',
    pdf(['Une page sans rapport']),
  );
  await dit(C, 'Document envoyé à ton comptable');
  const erreur = envoyes.filter({ hasText: 'photo-de-vacances' });
  await expect(erreur).toBeVisible();
  await capture(C, '6-justificatifs-envoyes');
  await C.setViewportSize(TELEPHONE);
  expect(await debordement(C)).toBe(0);
  await capture(C, '7-justificatifs-telephone');
  await C.setViewportSize(ORDINATEUR);
  await erreur.getByRole('button', { name: 'Retirer' }).click();
  await erreur.getByRole('button', { name: 'Confirmer' }).click();
  await expect(envoyes).toHaveCount(1);

  // 5. ses bulletins : voir et télécharger, jamais en créer, ni par l'écran ni par l'API
  await ouvrirOnglet(C, 'Bulletins');
  const bulletins = C.getByTestId('liste-bulletins').locator('tbody tr');
  await expect(bulletins).toHaveCount(1);
  await capture(C, '8-bulletins-client');
  const recu = await telecharger(C, () =>
    bulletins.getByRole('button', { name: 'Télécharger' }).click(),
  );
  expect(estPdf(recu.octets)).toBe(true);
  await bulletins.getByRole('button', { name: 'Voir' }).click();
  await expect(C.getByRole('dialog').locator('canvas[data-dessinee]').first()).toBeVisible();
  await capture(C, '9-voir-bulletin');
  await C.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
  await C.goto(`/s/${id}/social`);
  await expect(C.getByText('Cette page n’est pas ouverte pour toi')).toBeVisible();
  await capture(C, '10-page-fermee');
  const interdit = await appeler(C, `/api/compta/societes/${id}/donnees/paie`, {
    methode: 'POST',
    corps: { mois: '2026-05', salarie: 'Dupont Marie', net: 1 },
  });
  expect(interdit).toMatchObject({ statut: 403, corps: { error: 'droits' } });
  // et le serveur ne lui envoie rien de ce qui est fermé
  const lu = await appeler(C, `/api/compta/societes/${id}/dossier`);
  expect(JSON.stringify(lu.corps)).not.toContain('FARINE INVENTEE');

  // 6. son comptable lui ouvre la banque et le résultat, à regarder
  await M.goto('/cabinet');
  const lignes = M.getByTestId('liste-clients-cabinet').locator('tbody tr');
  await expect(lignes).toContainText('Essentiel');
  await lignes.getByRole('button', { name: societe }).click();
  await expect(M.getByTestId('comptes-client')).toContainText('Autorisations : Essentiel');
  await capture(M, '11-qui-ouvre');
  await M.getByRole('button', { name: 'Autorisations' }).click();
  const choix = M.getByRole('dialog', { name: 'Ce que Camille Essai peut ouvrir' });
  const profil = (nom: string) =>
    choix
      .getByRole('group', { name: 'Profil' })
      .getByRole('button', { name: new RegExp('^' + nom) });
  await expect(profil('Essentiel')).toHaveAttribute('aria-pressed', 'true');
  await capture(M, '12-autorisations');
  await M.setViewportSize(TELEPHONE);
  expect(await debordement(M)).toBe(0);
  await capture(M, '13-autorisations-telephone');
  await M.setViewportSize(ORDINATEUR);
  // « faire » n'existe pas pour les bulletins
  await expect(
    choix.getByRole('group', { name: 'Bulletins de paie' }).getByRole('button'),
  ).toHaveText(['Rien', 'Voir']);
  await profil('Suivi').click();
  await choix.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(M, 'Autorisations enregistrées');
  await expect(M.getByTestId('comptes-client')).toContainText('Autorisations : Suivi');

  await relire(C);
  expect(await onglets(C)).toContain('Banque');
  await ouvrirOnglet(C, 'Banque');
  await expect(C.getByTestId('a-regarder')).toContainText('pas modifier');
  await expect(C.getByTestId('liste-operations')).toContainText('CB FARINE INVENTEE');
  await expect(C.getByRole('button', { name: /Ventiler|Qonto|Synchroniser/ })).toHaveCount(0);
  await expect(C.getByTestId('import-banque')).toHaveCount(0);
  await capture(C, '14-banque-a-regarder');
  for (const nom of ['TVA', 'Résultat', 'Comptabilité']) {
    await ouvrirOnglet(C, nom);
    await expect(C.getByRole('main')).not.toBeEmpty();
    await capture(C, `15-${nom}`);
  }

  // 7. un choix ligne par ligne, puis le client qui tient lui-même sa compta
  await silence(M);
  await M.getByRole('button', { name: 'Autorisations' }).click();
  await choix.getByRole('group', { name: 'Stock' }).getByRole('button', { name: 'Voir' }).click();
  await expect(profil('Suivi')).toHaveAttribute('aria-pressed', 'false');
  await choix.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(M, 'Autorisations enregistrées');
  await expect(M.getByTestId('comptes-client')).toContainText('Autorisations : Sur mesure');
  await silence(M);
  await M.getByRole('button', { name: 'Autorisations' }).click();
  await profil('Autonome').click();
  await choix.getByRole('button', { name: 'Enregistrer' }).click();
  await dit(M, 'Autorisations enregistrées');
  await relire(C);
  const siens = await onglets(C);
  expect(siens).toHaveLength(12);
  expect(siens).not.toContain('Social');
  for (const nom of siens) {
    await ouvrirOnglet(C, nom);
    await expect(C.getByRole('main')).not.toBeEmpty();
    await expect(C.getByText('Cette page n’est pas ouverte')).toHaveCount(0);
  }

  // 8. le super administrateur peut lui rendre tous les onglets
  await page.goto(`/admin/societes/${id}`);
  const comptes = page.getByTestId('comptes');
  await expect(comptes).toContainText('Autonome');
  await comptes.getByRole('button', { name: 'Changer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tous les onglets' }).click();
  await capture(page, '16-super-admin');
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await dit(page, 'Autorisations enregistrées');
  await relire(C);
  expect(await onglets(C)).toContain('Social');

  for (const v of [martin, camille]) {
    expect(v.erreurs).toEqual([]);
    await v.contexte.close();
  }
});
