import path from 'node:path';
import type { Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  appeler,
  aujourdhui,
  aujourdhuiFr,
  autreNavigateur,
  connecter,
  debordement,
  dit,
  estPdf,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  silence,
  telecharger,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

/** Social › Notes de frais, une fois l'onglet Social ouvert. */
const notesFrais = (page: Page): Promise<void> =>
  page
    .getByRole('group', { name: 'Partie de Social' })
    .getByRole('button', { name: 'Notes de frais' })
    .click();

const sansEspace = (texte: string): string => texte.replace(/\s+/g, '');

/** Tout ce qui est écrit dans un PDF, sans les espaces : la lecture coupe parfois un mot en deux. */
async function textePdf(octets: Buffer): Promise<string> {
  const doc = await getDocument({ data: new Uint8Array(octets), verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    pages.push(items.map((x) => ('str' in x ? x.str : '')).join(' '));
  }
  await doc.destroy();
  return sansEspace(pages.join(''));
}

// personne, trajet, commerces et montants inventés
test('un trajet et des tickets deviennent une note de frais en PDF', async ({ page, browser }) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Parcours Feuille');
  const r = await appeler(page, `/api/compta/societes/${societe}/modifications`, {
    methode: 'POST',
    corps: {
      modifications: [
        {
          op: 'remplacer',
          collection: 'salaries',
          id: 's1',
          donnees: { nom: 'Camille Essai', entree: '2024-01-08', emploi: 'Technicien' },
        },
        ...[
          ['Hôtel Exemple', 'deux nuits', 180],
          ['Brasserie du Port', 'repas avec un client', 48],
          ['Parking Inventé', '', 12.5],
        ].map(([fournisseur, libelle, ht]) => ({
          op: 'ajouter',
          collection: 'achats',
          donnees: {
            date: aujourdhui(),
            fournisseur,
            libelle,
            ht,
            tva: 0,
            compte: '625',
            avance: { genre: 'salarie', id: 's1', nom: 'Camille Essai' },
          },
        })),
      ],
    },
  });
  expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300);
  await page.reload();
  await ouvrirOnglet(page, 'Social');
  await notesFrais(page);
  const camille = page.getByTestId('compte-frais').filter({ hasText: 'Camille Essai' });
  await expect(camille).toBeVisible();

  // un trajet : l'indemnité est tapée, jamais proposée d'office
  await page.getByRole('button', { name: 'Nouvelle note de frais' }).click();
  const note = page.getByRole('dialog', { name: 'Nouvelle note de frais' });
  await note.getByRole('button', { name: 'Trajet en voiture' }).click();
  await note.getByLabel('Qui a fait le trajet ?').selectOption({ label: 'Camille Essai' });
  await expect(note.getByLabel('Indemnité par km (€)')).toHaveValue('');
  await note.getByLabel('Trajet', { exact: true }).fill('Ville A – Ville B');
  await note.getByLabel('Véhicule').fill('Citadine 5 CV');
  await note.getByLabel('Distance (km)').fill('200');
  await note.getByLabel('Indemnité par km (€)').fill('0,5');
  await expect(note.getByTestId('resume-trajet')).toContainText(/Camille Essai : 100,00\s€/);
  await capture(page, '1-trajet');
  await note.getByRole('button', { name: 'Créer la note de frais' }).click();
  await dit(page, /100,00\s€ à rembourser à Camille Essai/);
  await expect(page.getByTestId('total-frais')).toContainText(/340,50\s€/);
  await expect(camille.getByRole('row', { name: /Ville A/ })).toContainText('200 km × 0,5 €');
  await silence(page);

  // le trajet suivant reprend l'indemnité et la voiture du dernier
  await page.getByRole('button', { name: 'Nouvelle note de frais' }).click();
  await note.getByRole('button', { name: 'Trajet en voiture' }).click();
  await note.getByLabel('Qui a fait le trajet ?').selectOption({ label: 'Camille Essai' });
  await expect(note.getByLabel('Indemnité par km (€)')).toHaveValue('0.5');
  await expect(note.getByLabel('Véhicule')).toHaveValue('Citadine 5 CV');
  await note.getByRole('button', { name: 'Annuler' }).click();

  // la feuille : chaque dépense est rangée dans son tableau, l'aperçu est le vrai PDF
  await camille.getByRole('button', { name: 'Note de frais en PDF' }).click();
  const feuille = page.getByRole('dialog', { name: 'Note de frais · Camille Essai' });
  await expect(feuille.getByLabel('Poste')).toHaveValue('Technicien');
  await expect(feuille.getByLabel('Véhicule')).toHaveValue('Citadine 5 CV');
  await expect(feuille.getByLabel(/^Tableau : Hôtel Exemple/)).toHaveValue('hebergement');
  await expect(feuille.getByLabel(/^Tableau : Brasserie du Port/)).toHaveValue('repas');
  await expect(feuille.getByLabel(/^Tableau : Parking Inventé/)).toHaveValue('autres');
  await feuille.getByLabel(/^Quantité : Hôtel Exemple/).fill('2');
  await feuille.getByLabel('Objet du déplacement').fill('Salon professionnel');
  await feuille.getByLabel('Départ').fill(`${aujourdhui()}T08:30`);
  const apercu = feuille.getByTestId('apercu-feuille');
  await expect(apercu.locator('canvas').first()).toBeVisible();
  await silence(page);
  await capture(page, '2-feuille');
  const { nom, octets } = await telecharger(page, () =>
    feuille.getByRole('button', { name: 'Télécharger le PDF' }).click(),
  );
  if (CAPTURES) await capture(page, '3-telecharge');
  expect(nom).toBe(`note-de-frais-camille-essai-${aujourdhui()}.pdf`);
  expect(estPdf(octets)).toBe(true);
  const texte = await textePdf(octets);
  for (const mot of [
    'Camille Essai',
    'Technicien',
    'Salon professionnel',
    'Citadine 5 CV',
    'Ville A – Ville B',
    'Hôtel Exemple',
    'Parking Inventé',
    'Signature',
    aujourdhuiFr(),
  ])
    expect(texte).toContain(sansEspace(mot));
  // 2 nuits à 90,00 €, et le total des quatre dépenses
  expect(texte).toContain('290,00€180,00€');
  expect(texte).toContain('Total340,50€');

  // une dépense décochée sort de la feuille, pas des comptes
  await feuille.getByRole('checkbox', { name: /Parking Inventé/ }).uncheck();
  await expect(feuille.getByLabel('Quelles dépenses ?')).toContainText('Choisies à la main (3)');
  const sans = await telecharger(page, () =>
    feuille.getByRole('button', { name: 'Télécharger le PDF' }).click(),
  );
  const court = await textePdf(sans.octets);
  expect(court).toContain('Total328,00€');
  expect(court).not.toContain('Parking');
  await feuille.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  await expect(page.getByTestId('total-frais')).toContainText(/340,50\s€/);

  // la quantité est gardée : on la retrouve en rouvrant, ici sur un téléphone
  const tel = await autreNavigateur(browser, { viewport: { width: 390, height: 844 } });
  await connecter(tel.page);
  await tel.page.goto(page.url());
  await notesFrais(tel.page);
  await tel.page.getByRole('button', { name: 'Note de frais en PDF' }).click();
  const petite = tel.page.getByRole('dialog', { name: 'Note de frais · Camille Essai' });
  await expect(petite.getByLabel(/^Quantité : Hôtel Exemple/)).toHaveValue('2');
  await expect(petite.getByTestId('apercu-feuille').locator('canvas').first()).toBeVisible();
  expect(await debordement(tel.page)).toBeLessThanOrEqual(0);
  await capture(tel.page, '4-telephone');
  await tel.contexte.close();

  // la voiture personnelle est une charge de déplacement : compte 6251
  await ouvrirOnglet(page, 'Comptabilité');
  await expect(page.getByText('6251').first()).toBeVisible();
});
