import { ENTREPRISE_INVENTEE, connaitre } from './outils/annuaire';
import {
  appeler,
  aujourdhui,
  autreNavigateur,
  choixSociete,
  compteInvente,
  connecter,
  connecterComptable,
  deposer,
  dit,
  expect,
  hasard,
  inscrire,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  releve,
  silence,
  societeOuverte,
  test,
} from './outils/parcours';

test.describe('société', () => {
  test('la fiche se remplit par le SIRET, et la convention collective s’applique aux salariés en un clic', async ({
    page,
  }) => {
    await connaitre(ENTREPRISE_INVENTEE);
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
    await expect(page.getByTestId('convention-trouvee')).toContainText(
      'Code APE 46.69B : convention collective Commerces de gros (IDCC 573)',
    );
    const infogreffe = page.getByRole('link', {
      name: /Vérifier sur Infogreffe \(SIREN 123456789/,
    });
    await expect(infogreffe).toHaveAttribute('href', /^https:\/\/www\.infogreffe\.fr\//);
    await expect(infogreffe).toHaveAttribute('rel', /noopener/);

    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await dit(page, 'Informations enregistrées');
    await expect(page.getByTestId('nom-societe')).toHaveText(
      'NÉGOCE DES PARCOURS · SIRET 12345678900012',
    );
    // le nom change aussi dans la liste des sociétés
    await expect(choixSociete(page).locator('option:checked')).toHaveText('NÉGOCE DES PARCOURS');

    // la convention collective, dans la page Paie, avec les taux de prévoyance de la v1
    await page.getByRole('link', { name: 'Société › Paie' }).click();
    await expect(page.getByLabel('Convention collective (pour les bulletins)')).toHaveValue(
      'Commerces de gros (IDCC 573)',
    );
    const convention = page.getByTestId('convention');
    await expect(convention).toContainText(
      'Code APE 46.69B : convention collective Commerces de gros (IDCC 573)',
    );
    await expect(convention).toContainText('0,62 % du salaire brut (60 % employeur, 40 % salarié)');
    await expect(convention).toContainText('Prévoyance cadres : 1,50 % de la tranche 1');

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
    await ouvrirPage(page, 'Société', 'Utilisateurs et sécurité');
    await page.getByRole('link', { name: 'Ouvrir le tableau de bord super admin' }).click();

    // l'administrateur retrouve la société, et crée le compte rattaché à elle seule
    const mail = `camille-${hasard()}@essai.example`;
    await page
      .getByRole('searchbox', { name: 'Chercher un compte ou une société' })
      .fill(nom.toUpperCase());
    await page.getByTestId('societes').getByRole('link', { name: nom }).click();
    const comptes = page.getByTestId('comptes');
    await expect(comptes).toContainText('seul un super admin');
    await page.getByRole('button', { name: 'Créer un compte pour elle' }).click();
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

    // le comptable se connecte : il voit ce client, et seulement celui-là
    const comptable = await autreNavigateur(browser);
    await connecterComptable(comptable.page, mail, 'Tournesol-Bleu-4812');
    const clients = comptable.page.getByTestId('liste-clients-cabinet').locator('tbody tr');
    await expect(clients).toHaveCount(1);
    await expect(clients).toContainText(nom);
    // en lecture seule, il n'invite personne
    await expect(comptable.page.getByRole('button', { name: 'Nouveau client' })).toHaveCount(0);
    await clients.getByRole('link', { name: 'Ouvrir le dossier' }).click();
    await expect(comptable.page).toHaveURL(new RegExp(`/s/${societe}$`));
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
    await ouvrirPage(comptable.page, 'Société', 'Utilisateurs et sécurité');
    await expect(comptable.page.getByTestId('securite')).toBeVisible();
    await expect(comptable.page.getByTestId('comptes')).toHaveCount(0);
    // la connexion à la banque se voit, sans pouvoir y toucher
    await ouvrirPage(comptable.page, 'Société', 'Connexions');
    await expect(comptable.page.getByTestId('etat-qonto')).toContainText('Pas encore connectée');
    await expect(comptable.page.getByRole('form', { name: 'Connecter Qonto' })).toHaveCount(0);
    await ouvrirPage(comptable.page, 'Société', 'Infos');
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
    await ligne.getByRole('link').click();
    await expect(page.getByTestId('societes')).toContainText(nom);
    await page.getByRole('button', { name: "Modifier l'accès" }).click();
    await page.getByRole('dialog').getByRole('button', { name: "Retirer l'accès" }).click();
    await dit(page, 'Accès retiré');
    await comptable.page.reload();
    await expect(comptable.page).toHaveURL(/\/connexion/);
    expect(comptable.erreurs).toEqual([]);
    await comptable.contexte.close();
  });

  test('un client connecte son Qonto depuis Société › Connexions, et change chaque page à part', async ({
    page,
  }) => {
    await inscrire(page, compteInvente('Atelier des Connexions'));
    await ouvrirOnglet(page, 'Banque');
    await page.getByRole('link', { name: 'Connecter Qonto' }).click();
    const formulaire = page.getByRole('form', { name: 'Connecter Qonto' });

    // aucun appel ne part vers le vrai Qonto : le navigateur reçoit des réponses inventées
    // (l'enregistrement et le chiffrement de la clé sont vérifiés par les tests de l'API)
    let etat: object = { configure: false, enCours: false };
    let refuser = true;
    const recu: unknown[] = [];
    await page.route(/\/societes\/[a-z0-9]+\/qonto(\/.*)?$/, (route) => {
      const demande = route.request();
      const comptes = [{ nom: 'Compte courant', iban: 'FR76…1234', solde: 1500.5 }];
      if (demande.method() === 'GET') return route.fulfill({ json: etat });
      if (demande.method() === 'DELETE') {
        etat = { configure: false, enCours: false };
        return route.fulfill({ json: { ok: true } });
      }
      if (demande.method() === 'PUT') {
        recu.push(demande.postDataJSON());
        if (refuser) return route.fulfill({ json: { ok: false, error: 'Qonto refuse cette clé' } });
        etat = {
          configure: true,
          enCours: false,
          source: 'societe',
          login: 'atelier-1234',
          depuis: '2026-03-10T09:00:00.000Z',
          comptes,
        };
      }
      return route.fulfill({ json: { ok: true, comptes } });
    });

    await formulaire.getByLabel('Identifiant (login)').fill('atelier-1234');
    await formulaire.getByLabel('Clé secrète').fill('cle-inventee');
    await formulaire.getByRole('button', { name: 'Tester et connecter' }).click();
    await expect(page.getByTestId('essai-qonto')).toHaveText('Qonto refuse cette clé');
    // la saisie reste là pour être corrigée
    await expect(formulaire.getByLabel('Identifiant (login)')).toHaveValue('atelier-1234');
    refuser = false;
    await formulaire.getByRole('button', { name: 'Tester et connecter' }).click();
    await dit(page, 'Qonto est connecté');
    expect(recu.at(-1)).toEqual({ login: 'atelier-1234', secret: 'cle-inventee' });
    await expect(page.getByTestId('essai-qonto')).toContainText('Compte courant FR76…1234');
    const cle = page.getByTestId('cle-qonto');
    await expect(cle).toContainText('Organisation atelier-1234, reliée le 10/03/2026');
    await expect(formulaire).toHaveCount(0);

    await cle.getByRole('button', { name: 'Tester la connexion' }).click();
    await expect(page.getByTestId('essai-qonto')).toContainText('La connexion fonctionne.');
    await cle.getByRole('button', { name: 'Retirer la clé' }).click();
    await cle.getByRole('button', { name: 'Confirmer : retirer la clé' }).click();
    await expect(formulaire).toBeVisible();

    // les autres pages enregistrent leurs champs sans toucher à ceux des voisines
    const enregistrer = async (nom: string): Promise<void> => {
      await page
        .getByRole('form', { name: nom })
        .getByRole('button', { name: 'Enregistrer', exact: true })
        .click();
      await dit(page, 'Informations enregistrées');
    };
    await ouvrirPage(page, 'Société', 'Comptes bancaires');
    await page.getByLabel('IBAN').fill('FR76 0000 0000 0000 0000 0001 234');
    await enregistrer('Compte bancaire');
    await ouvrirPage(page, 'Société', 'Facturation');
    await page.getByLabel('Préfixe des devis').fill('DEV-');
    await silence(page);
    await enregistrer('Facturation');
    await page.reload();
    await expect(page.getByLabel('Préfixe des devis')).toHaveValue('DEV-');
    await ouvrirPage(page, 'Société', 'Comptes bancaires');
    await expect(page.getByLabel('IBAN')).toHaveValue('FR76 0000 0000 0000 0000 0001 234');
    // un relevé s'importe aussi d'ici
    await deposer(
      page.getByTestId('import-banque'),
      'releve.csv',
      'text/csv',
      releve([['CB FOURNITURES DE BUREAU', '-45,90']]),
    );
    await dit(page, /1 ligne ajoutée/);
    await page.getByRole('link', { name: 'Banque › Relevés bancaires' }).click();
    await expect(page.getByTestId('liste-releves')).toBeVisible();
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
