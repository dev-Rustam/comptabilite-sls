import {
  annee,
  appeler,
  connecter,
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

// l'année passée : un achat « de plus de 30 jours » y reste, même en janvier
const Y = String(Number(annee()) - 1);
const ligne = (jour: string, libelle: string, montant: number, plus: object = {}): object => ({
  op: 'ajouter',
  collection: 'banque',
  donnees: { date: `${Y}-${jour}`, libelle, montant, ...plus },
});

test('ce qui ne concorde pas : chaque ligne ouvre ses éléments, dit quoi faire et les corrige', async ({
  page,
}) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours Contrôles');
  const frais = { lien: { type: 'other', id: '627' } };
  const r = await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        ligne('05-04', 'CB PAPETERIE EXEMPLE', -45.9),
        ligne('05-12', 'PRLV BOIS INVENTES', -60, frais),
        ligne('05-28', 'PRLV BOIS INVENTES SOLDE', -40, frais),
        ligne('06-02', 'COM BANQUE', -12.5, frais),
        ligne('06-02', 'COM BANQUE', -12.5, frais),
        ligne('06-20', 'VIR MENUISERIE EXEMPLE', 120),
        {
          op: 'ajouter',
          collection: 'achats',
          donnees: {
            type: 'france',
            fournisseur: 'Bois Inventés',
            libelle: 'Planches',
            date: `${Y}-05-10`,
            ht: 83.36,
            tva: 16.67,
          },
        },
        {
          op: 'ajouter',
          collection: 'factures',
          donnees: {
            numero: `F${Y}-001`,
            client: 'Menuiserie Exemple',
            date: `${Y}-05-15`,
            echeance: `${Y}-06-15`,
            lignes: [{ desc: 'Pose', qte: 1, pu: 100 }],
          },
        },
      ],
    },
  });
  expect(r.statut).toBeLessThan(300);
  await page.reload();
  await page.getByLabel('Période', { exact: true }).selectOption(Y);
  await page.getByLabel('Trimestre').selectOption({ label: 'Année complète' });
  await ouvrirOnglet(page, 'Justificatifs');
  await ouvrirPage(page, 'Justificatifs', 'À vérifier');

  const controles = page.getByTestId('controles');
  const fenetre = page.getByRole('dialog');
  const elements = fenetre.getByTestId('elements-a-corriger').locator('li');
  const ouvrir = async (texte: string | RegExp): Promise<void> => {
    await controles.getByRole('button', { name: texte }).click();
    await expect(fenetre.getByTestId('probleme')).toBeVisible();
    await expect(fenetre.getByTestId('que-faire')).toContainText('Que faire :');
  };
  const fermer = async (): Promise<void> => {
    await fenetre.getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(fenetre).toHaveCount(0);
  };

  // un achat payé en deux fois : les deux paiements se relient, l'écart est affiché
  await ouvrir(/achat saisi sans paiement/);
  await expect(elements).toHaveCount(1);
  await expect(elements).toContainText('Bois Inventés');
  await elements.getByRole('button', { name: 'Chercher le paiement' }).click();
  const choix = page.getByRole('dialog', { name: /Paiement de l'achat/ });
  const ecart = choix.getByTestId('ecart-paiements');
  await choix.getByRole('checkbox', { name: /PRLV BOIS INVENTES 12/ }).check();
  await expect(ecart).toContainText(/Il manque 40,03\s€/);
  await choix.getByRole('checkbox', { name: /BOIS INVENTES SOLDE/ }).check();
  await expect(ecart).toContainText(/Il manque 0,03\s€/);
  await choix.getByRole('button', { name: 'Relier malgré l’écart' }).click();
  await dit(page, /Paiements reliés à l'achat · il manque 0,03\s€/);
  // la liste reste ouverte, et dit que c'est réglé
  await expect(choix).toHaveCount(0);
  await expect(fenetre.getByTestId('controle-regle')).toBeVisible();
  await fermer();
  await expect(controles).not.toContainText('sans paiement relié');

  // une facture en retard : l'encaissement est là, il n'y a plus qu'à le relier
  await ouvrir(/retard/);
  await expect(elements).toContainText('Menuiserie Exemple');
  await elements.getByRole('button', { name: 'Relancer' }).click();
  const relance = page.getByRole('dialog', { name: /Relancer Menuiserie/ });
  await expect(relance.getByLabel('Message')).toHaveValue(new RegExp(`F${Y}-001`));
  await page.keyboard.press('Escape');
  await expect(relance).toHaveCount(0);
  // même pressée à l'instant où la fenêtre s'ouvre, Échap ne ferme que celle du dessus
  await elements.getByRole('button', { name: 'Relancer' }).evaluate(
    (bouton: HTMLButtonElement) =>
      new Promise<void>((fini) => {
        const avant = document.querySelectorAll('[role="dialog"]').length;
        const guet = new MutationObserver(() => {
          if (document.querySelectorAll('[role="dialog"]').length === avant) return;
          guet.disconnect();
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
          );
          fini();
        });
        guet.observe(document.body, { childList: true, subtree: true });
        bouton.click();
      }),
  );
  await expect(relance).toHaveCount(0);
  await expect(fenetre.getByTestId('elements-a-corriger')).toBeVisible();
  await elements.getByRole('button', { name: "Relier l'encaissement" }).click();
  const recu = page.getByRole('dialog', { name: /Encaissement de la facture/ });
  await recu.getByRole('checkbox', { name: /MENUISERIE EXEMPLE/ }).check();
  await recu.getByRole('button', { name: 'Relier', exact: true }).click();
  await dit(page, 'Encaissement relié à la facture');
  await expect(fenetre.getByTestId('controle-regle')).toBeVisible();
  await fermer();

  // la même opération importée deux fois : deux clics suppriment celle en trop
  await silence(page);
  await ouvrir(/double/);
  await expect(elements).toHaveCount(2);
  await elements.first().getByRole('button', { name: 'Supprimer' }).click();
  // (le même bouton demande une confirmation)
  await elements.first().getByRole('button').click();
  await dit(page, 'Opération en double supprimée');
  await expect(fenetre.getByTestId('controle-regle')).toBeVisible();
  await fermer();

  // une dépense sans facture : la facture se joint sur sa ligne, sans quitter la fenêtre
  await ouvrir(/sans facture/);
  const papeterie = elements.filter({ hasText: 'PAPETERIE' });
  const nombre = await elements.count();
  await deposer(
    papeterie.locator('input[type="file"]'),
    'papeterie.pdf',
    'application/pdf',
    pdf([
      'PAPETERIE EXEMPLE',
      'Facture n° P-77',
      `Date : 04/05/${Y}`,
      'Total HT 38,25 €',
      'TVA 20 % 7,65 €',
      'Total TTC 45,90 €',
    ]),
  );
  await expect(papeterie).toHaveCount(0, { timeout: 30_000 });
  await expect(elements).toHaveCount(nombre - 1);
  await fermer();

  // tout est bien enregistré : l'achat et la vente sont payés
  await ouvrirOnglet(page, 'Achats et imports');
  await expect(
    page.getByTestId('liste-achats').locator('tbody tr', { hasText: 'Bois Inventés' }),
  ).toBeVisible();
  await ouvrirOnglet(page, 'Ventes');
  await expect(
    page.getByTestId('liste-factures').locator('tbody tr', { hasText: 'Menuiserie Exemple' }),
  ).toContainText(`Payée 20/06/${Y}`);
});
