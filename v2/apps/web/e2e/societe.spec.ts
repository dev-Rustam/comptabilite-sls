import { type FicheAnnuaire, connaitre } from './outils/annuaire';
import {
  appeler,
  aujourdhui,
  autreNavigateur,
  choixSociete,
  connecter,
  dit,
  expect,
  hasard,
  nouvelleSociete,
  ouvrirOnglet,
  silence,
  societeOuverte,
  test,
} from './outils/parcours';

/** Une entreprise inventée : ce SIREN n'existe pas (sa clé de contrôle est fausse). */
const ENTREPRISE: FicheAnnuaire = {
  nom: 'NÉGOCE DES PARCOURS',
  siren: '123456789',
  siret: '12345678900012',
  adresse: '12 RUE DES ESSAIS',
  ville: '75011 PARIS',
  tva: 'FR32123456789',
  forme: 'SAS, société par actions simplifiée',
  rcs: 'Paris',
  naf: '46.69B',
  idcc: ['573'],
  creation: '2019-04-01',
  ferme: false,
  dirigeant: 'Alex ESSAI',
};

test.describe('société', () => {
  test('la fiche se remplit par le SIRET, et la convention collective s’applique aux salariés en un clic', async ({
    page,
  }) => {
    await connaitre(ENTREPRISE);
    await connecter(page);
    await nouvelleSociete(page, 'Parcours Société');

    // une salariée sans prévoyance : son net n'est pas encore celui de la convention
    await ouvrirOnglet(page, 'Social');
    await page.getByRole('button', { name: 'Nouveau salarié' }).click();
    const fiche = page.getByRole('dialog');
    await fiche.getByLabel('Nom et prénom').fill('Dupont Marie');
    await fiche.getByLabel("Date d'entrée").fill('2024-01-08');
    await fiche.getByLabel('Salaire de base mensuel brut (€)').fill('295,44');
    await fiche.getByLabel('Heures par mois').fill('24');
    await fiche.getByRole('button', { name: /Créer|Enregistrer/ }).click();
    await dit(page, 'Salarié créé');
    const net = async (): Promise<string> => {
      await page
        .getByTestId('liste-salaries')
        .getByRole('button', { name: 'Faire le bulletin' })
        .click();
      const bulletin = page.getByRole('dialog');
      await bulletin.getByLabel('Mois').fill(aujourdhui().slice(0, 7));
      const ligne = bulletin
        .getByTestId('apercu-bulletin')
        .locator('tr', { hasText: 'Net payé au salarié' });
      await expect(ligne).toContainText('€');
      const texte = (await ligne.innerText()).replace(/\s+/g, ' ');
      await bulletin.getByRole('button', { name: 'Annuler' }).click();
      await expect(bulletin).toHaveCount(0);
      return texte;
    };
    expect(await net()).not.toContain('233,03 €');

    // recherche par SIRET : la fiche se remplit toute seule
    await ouvrirOnglet(page, 'Société');
    await page.getByLabel('Retrouver ta société par son SIRET ou SIREN').fill('123 456 789 00012');
    await expect(
      page.getByText("Rempli d'après le registre officiel des entreprises"),
    ).toBeVisible();
    await expect(page.getByLabel('Nom de la société')).toHaveValue('NÉGOCE DES PARCOURS');
    await expect(page.getByLabel('Adresse', { exact: true })).toHaveValue('12 RUE DES ESSAIS');
    await expect(page.getByLabel('Code postal et ville')).toHaveValue('75011 PARIS');
    await expect(page.getByLabel('SIRET', { exact: true })).toHaveValue('12345678900012');
    await expect(page.getByLabel('N° TVA intracommunautaire')).toHaveValue('FR32123456789');
    await expect(page.getByLabel('RCS (ville)')).toHaveValue('Paris');
    await expect(page.getByLabel(/^Forme et capital/)).toHaveValue(
      'SAS, société par actions simplifiée',
    );
    await expect(page.getByLabel('Code APE / NAF')).toHaveValue('46.69B');
    await expect(page.getByLabel('Convention collective (pour les bulletins)')).toHaveValue(
      'Commerces de gros (IDCC 573)',
    );
    const infogreffe = page.getByRole('link', {
      name: /Vérifier sur Infogreffe \(SIREN 123456789/,
    });
    await expect(infogreffe).toHaveAttribute('href', /^https:\/\/www\.infogreffe\.fr\//);
    await expect(infogreffe).toHaveAttribute('rel', /noopener/);

    // la convention collective, avec les taux de prévoyance de la v1
    const convention = page.getByTestId('convention');
    await expect(convention).toContainText(
      'Code APE 46.69B : convention collective Commerces de gros (IDCC 573)',
    );
    await expect(convention).toContainText('0,62 % du salaire brut (60 % employeur, 40 % salarié)');
    await expect(convention).toContainText('Prévoyance cadres : 1,50 % de la tranche 1');

    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await dit(page, 'Informations enregistrées');
    await expect(page.getByTestId('nom-societe')).toHaveText(
      'NÉGOCE DES PARCOURS · SIRET 12345678900012',
    );
    // le nom change aussi dans la liste des sociétés
    await expect(choixSociete(page).locator('option:checked')).toHaveText('NÉGOCE DES PARCOURS');

    // un clic applique les taux aux salariés : le net devient celui de la v1
    await silence(page);
    await convention
      .getByRole('button', { name: 'Appliquer ces taux à mes salariés et ces organismes' })
      .click();
    await dit(page, 'Taux appliqués à 1 salarié et organismes proposés dans Social');
    await ouvrirOnglet(page, 'Social');
    expect(await net()).toContain('233,03 €');
  });

  test('un comptable en lecture seule consulte et télécharge, sans rien modifier ; son accès se retire', async ({
    page,
    browser,
  }) => {
    await connecter(page);
    const nom = `Parcours Comptes ${hasard()}`;
    const societe = await nouvelleSociete(page, nom);
    await ouvrirOnglet(page, 'Société');
    const comptes = page.getByTestId('comptes');

    // l'administrateur crée le compte, rattaché à cette société seulement
    const mail = `camille-${hasard()}@essai.example`;
    await comptes.getByRole('button', { name: 'Créer un compte' }).click();
    const fenetre = page.getByRole('dialog');
    await fenetre.getByLabel('Nom', { exact: true }).fill('Camille Comptable');
    await fenetre.getByLabel('E-mail ou identifiant').fill(mail);
    await fenetre.getByLabel(/^Mot de passe/).fill('motdepasse1234');
    await fenetre.getByRole('combobox', { name: 'Rôle' }).selectOption('comptable');
    await fenetre.getByRole('checkbox', { name: /Lecture seule/ }).check();
    await expect(fenetre.getByRole('checkbox', { name: nom })).toBeChecked();
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await dit(page, 'Mot de passe trop facile à deviner.');
    await fenetre.getByLabel(/^Mot de passe/).fill('Tournesol-Bleu-4812');
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(fenetre).toHaveCount(0);
    const ligne = comptes.locator('tr', { hasText: mail });
    await expect(ligne).toContainText('Camille Comptable');
    await expect(ligne).toContainText('Comptable');
    await expect(ligne).toContainText('lecture seule');
    await expect(ligne).toContainText(nom);

    // le comptable se connecte : il arrive dans cette société, et seulement celle-là
    const comptable = await autreNavigateur(browser);
    await connecter(comptable.page, mail, 'Tournesol-Bleu-4812');
    expect(societeOuverte(comptable.page)).toBe(societe);
    await expect(comptable.page.getByTestId('lecture-seule')).toContainText(
      'Accès en lecture seule',
    );
    await expect(choixSociete(comptable.page).locator('option')).toHaveCount(1);

    // il peut consulter et télécharger…
    const journal = await appeler(
      comptable.page,
      `/api/compta/societes/${societe}/exports/journal?format=csv`,
    );
    expect(journal.statut).toBe(200);
    // … mais ni l'écran ni l'API ne le laissent modifier
    await ouvrirOnglet(comptable.page, 'Société');
    await expect(comptable.page.getByTestId('comptes')).toHaveCount(0);
    await comptable.page.getByLabel('Nom de la société').fill('Nom changé par le comptable');
    await comptable.page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await dit(comptable.page, 'Accès en lecture seule');
    const ecriture = await appeler(
      comptable.page,
      `/api/compta/societes/${societe}/reglages/societe`,
      { methode: 'PUT', corps: { nom: 'Nom changé par le comptable' } },
    );
    expect(ecriture.statut).toBe(403);
    expect(ecriture.corps).toMatchObject({ error: 'read_only' });
    expect((await appeler(comptable.page, '/api/compta/societes/main/dossier')).statut).toBe(403);
    expect((await appeler(comptable.page, '/api/compta/comptes')).statut).toBe(403);

    // l'administrateur retire l'accès : la session du comptable tombe aussitôt
    await ligne.getByRole('button', { name: 'Modifier' }).click();
    await page.getByRole('dialog').getByRole('button', { name: "Retirer l'accès" }).click();
    await dit(page, 'Accès retiré');
    await comptable.page.reload();
    await expect(comptable.page).toHaveURL(/\/connexion/);
    expect(comptable.erreurs).toEqual([]);
    await comptable.contexte.close();
  });

  test('chaque société s’ouvre dans un nouvel onglet du navigateur', async ({ page, context }) => {
    await connecter(page);
    const premiere = await nouvelleSociete(page, `Parcours Onglets ${hasard()}`);

    // « + Ajouter une société » : la nouvelle s'ouvre à côté, sur son onglet Société
    const nom = `Parcours Seconde ${hasard()}`;
    await choixSociete(page).selectOption({ label: '+ Ajouter une société' });
    const fenetre = page.getByRole('dialog');
    await fenetre.getByLabel('Nom de la société').fill(nom);
    const [seconde] = await Promise.all([
      context.waitForEvent('page'),
      fenetre.getByRole('button', { name: 'Créer et ouvrir' }).click(),
    ]);
    await seconde.waitForURL(/\/s\/[a-z0-9]+\/societe$/);
    expect(societeOuverte(seconde)).not.toBe(premiere);
    await expect(seconde.getByRole('heading', { name: 'Ta société' })).toBeVisible();
    await expect(choixSociete(seconde).locator('option:checked')).toHaveText(nom);

    // depuis la seconde, choisir la première l'ouvre dans un troisième onglet
    const [retour] = await Promise.all([
      context.waitForEvent('page'),
      choixSociete(seconde).selectOption(premiere),
    ]);
    await retour.waitForURL(new RegExp(`/s/${premiere}$`));
    // et la seconde reste ouverte sur sa société
    expect(societeOuverte(seconde)).not.toBe(premiere);
    await expect(page).toHaveURL(new RegExp(`/s/${premiere}$`));
  });
});
