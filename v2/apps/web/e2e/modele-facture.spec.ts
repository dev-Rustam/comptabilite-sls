import path from 'node:path';
import { completerModele, dessinerFacture, lireLogo } from '@compta/engine';
import type { Page } from '@playwright/test';
import { jsPDF } from 'jspdf';
import {
  annee,
  appeler,
  autreNavigateur,
  connecter,
  creerFacture,
  debordement,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  ouvrirPage,
  test,
} from './outils/parcours';

/** `CAPTURES=dossier` garde les écrans, pour les regarder. */
const CAPTURES = process.env.CAPTURES;
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
};

// société, client et montants inventés
interface Lu {
  modeles: { actif?: string; versions?: Record<string, unknown>[] };
  factures: { numero?: string; modele?: string; clientGenre?: string }[];
}
const lire = async (page: Page, societe: string): Promise<Lu> =>
  (await appeler(page, `/api/compta/societes/${societe}/dossier`)).corps as Lu;

/** Un logo inventé, dessiné par le navigateur. */
async function logoInvente(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [320, 160];
    const x = c.getContext('2d') as CanvasRenderingContext2D;
    x.fillStyle = '#c2410c';
    x.beginPath();
    x.arc(80, 80, 64, 0, 7);
    x.fill();
    x.fillRect(170, 50, 130, 24);
    x.fillRect(170, 90, 90, 24);
    return c.toDataURL('image/png');
  });
  return Buffer.from(url.split(',')[1] as string, 'base64');
}

const apercu = (page: Page) => page.getByTestId('apercu-modele');
const dessin = async (page: Page): Promise<number> =>
  Number(await apercu(page).getAttribute('data-dessin'));
/** Fait un réglage et attend que la facture soit redessinée. */
async function regler(page: Page, geste: () => Promise<void>): Promise<void> {
  await expect.poll(() => dessin(page)).toBeGreaterThan(0);
  const avant = await dessin(page);
  await geste();
  await expect.poll(() => dessin(page)).toBeGreaterThan(avant);
}

test('on crée son modèle : les questions, l’aperçu, puis les factures le suivent', async ({
  page,
}) => {
  const an = annee();
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Atelier Modèle');
  await ouvrirOnglet(page, 'Ventes');
  await creerFacture(page, { client: 'Avant Modèle', designation: 'Pose', prix: '100' });

  await ouvrirPage(page, 'Ventes', 'Modèle de facture');
  await expect(page.getByTestId('choix-modele')).toBeVisible();
  await capture(page, 'm1-choix');
  await page.getByRole('button', { name: 'Créer mon modèle' }).click();

  // enregistrer sans avoir répondu ramène aux questions
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await dit(page, 'Réponds d’abord à ces 5 questions');
  const question = page.getByTestId('question-mention');
  await expect(question).toContainText('Question 1 sur 5');
  await expect.poll(() => dessin(page)).toBeGreaterThan(0);
  await capture(page, 'm2-questions');
  const repondre = async (texte: string, oui: boolean): Promise<void> => {
    await expect(question).toContainText(texte);
    await question.getByRole('button', { name: oui ? 'Oui' : 'Non', exact: true }).click();
  };
  await repondre('conditions de paiement', true);
  await repondre('IBAN', false);
  await repondre('pénalités de retard', false);
  await repondre('escompte', true);
  await repondre('message de fin', true);
  await expect(question).toHaveCount(0);

  // désactiver une phrase obligatoire se voit en rouge, et se corrige d'un clic
  const penalites = page.getByTestId('mention-penalites');
  await expect(penalites).toContainText('Obligatoire sur les factures aux professionnels');
  await capture(page, 'm3-textes');
  await regler(page, () => penalites.getByRole('switch').click());
  await expect(penalites.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('zone-mentions')).toBeVisible();
  // un particulier ne les reçoit pas
  await regler(page, () => page.getByRole('button', { name: 'Pour un particulier' }).click());
  await expect(page.getByTestId('zone-mentions')).toHaveCount(0);
  await regler(page, () => page.getByRole('button', { name: 'Pour un professionnel' }).click());

  // un clic sur la facture ouvre le bon réglage
  await page.getByTestId('zone-tableau').click();
  await expect(page.getByLabel('Désignation')).toBeVisible();
  await regler(page, () => page.getByLabel('Désignation').fill('Prestation'));
  await page.getByRole('button', { name: 'Point de départ' }).click();
  await regler(page, () => page.getByRole('button', { name: 'Exemple Bandeau' }).click());
  await page.getByRole('button', { name: 'Logo', exact: true }).click();
  await page.getByTestId('logo-modele').setInputFiles({
    name: 'texte.png',
    mimeType: 'image/png',
    buffer: Buffer.from('pas une image'),
  });
  await expect(page.getByText('Cette image ne s’ouvre pas')).toBeVisible();
  const image = await logoInvente(page);
  await regler(page, () =>
    page
      .getByTestId('logo-modele')
      .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: image }),
  );
  await expect(page.getByTestId('zone-logo')).toBeVisible();
  await capture(page, 'm4-bandeau');

  // changer de page ne fait rien perdre
  await ouvrirPage(page, 'Ventes', 'Clients');
  await ouvrirPage(page, 'Ventes', 'Modèle de facture');
  await expect(page.getByText('Modifications non enregistrées')).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await dit(page, 'Modèle enregistré');
  await expect(page.getByText('Modifications non enregistrées')).toHaveCount(0);
  await expect(page.getByTestId('zone-logo')).toBeVisible();

  const { modeles } = await lire(page, societe);
  expect(modeles).toMatchObject({
    actif: 'm1',
    versions: [
      {
        cle: 'm1',
        entete: 'bandeau',
        couleur: '#1f4e79',
        titres: { desc: 'Prestation' },
        penalites: { actif: true, particuliers: false },
        iban: { actif: false },
      },
    ],
  });

  // la suivante prend le modèle, celle d'avant garde sa présentation
  await ouvrirPage(page, 'Ventes', 'Factures');
  await creerFacture(page, { client: 'Après Modèle', designation: 'Pose', prix: '100' });
  const { factures } = await lire(page, societe);
  expect(factures.map((f) => [f.numero, f.modele])).toEqual(
    expect.arrayContaining([
      [`F-${an}-0001`, undefined],
      [`F-${an}-0002`, 'm1'],
    ]),
  );

  // sauf si on lui demande de prendre le nouveau modèle
  const ligne = page.getByRole('row', { name: /Avant Modèle/ });
  await ligne.getByRole('button', { name: 'Modifier' }).click();
  await page.getByRole('button', { name: 'Particulier' }).click();
  await page.getByLabel('Prendre le modèle de facture actuel').check();
  await capture(page, 'm5-formulaire');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const apres = await lire(page, societe);
  expect(apres.factures.find((f) => f.numero === `F-${an}-0001`)).toMatchObject({
    modele: 'm1',
    clientGenre: 'particulier',
  });
});

test('on importe une facture : son style est repris, puis ajusté', async ({ page, browser }) => {
  await connecter(page);
  const societe = await nouvelleSociete(page, 'Atelier Import');
  // une facture « faite ailleurs », avec un bandeau, un logo à droite et d'autres titres
  const { pdf } = dessinerFacture((o) => new jsPDF(o), {
    cfg: { nom: 'Atelier Import', adr: '3 rue du Test', siret: '00000001800012' },
    modele: completerModele({
      police: 'classique',
      couleur: '#7a1f2b',
      entete: 'bandeau',
      tableau: 'plein',
      titrePlace: 'gauche',
      logo: { id: 'x' },
      logoPlace: 'droite',
      titres: { desc: 'Description', qte: 'Quantité', pu: 'Prix unitaire', total: 'Montant' },
      message: { actif: true, texte: 'Merci et à bientôt.' },
    }),
    f: {
      id: 'f',
      numero: 'A-12',
      client: 'Client Inventé',
      date: '2026-01-05',
      taux: 20,
      lignes: [{ desc: 'Pose', qte: 2, pu: 50 }],
    },
    logo: lireLogo(new Uint8Array(await logoInvente(page))),
  });
  const fichier = {
    name: 'ma-facture.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(pdf.output('arraybuffer')),
  };

  // une nouvelle facture propose de choisir son modèle
  await ouvrirOnglet(page, 'Ventes');
  await page.getByRole('button', { name: 'Nouvelle facture' }).click();
  await expect(page.getByTestId('proposer-modele')).toBeVisible();
  await capture(page, 'm6-proposer');
  await page.getByRole('link', { name: 'Choisir mon modèle' }).click();

  await page.getByTestId('import-modele').setInputFiles({
    name: 'abime.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 abîmé'),
  });
  await expect(page.getByText('Ce fichier ne s’ouvre pas ici')).toBeVisible();
  await page.getByRole('button', { name: 'Retour' }).click();

  // une photo : il n'y a pas de texte à lire, le cadre du logo se pose à la main
  await page.getByTestId('import-modele').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: await logoInvente(page),
  });
  await expect(page.getByRole('button', { name: 'Couleur #c2410c' })).toBeVisible();
  await page.getByLabel('Reprendre le logo').check();
  await expect(page.getByTestId('cadre-logo')).toBeVisible();
  await page.getByRole('button', { name: 'Retour' }).click();

  await page.getByTestId('import-modele').setInputFiles(fichier);
  const trouve = page.getByTestId('style-trouve');
  await expect(trouve).toContainText('La couleur');
  await expect(trouve).toContainText('Le logo');
  await expect(trouve).toContainText('Les colonnes du tableau');
  const cadre = page.getByTestId('cadre-logo');
  await expect(cadre).toBeVisible();
  await capture(page, 'm7-import');
  // le cadre se déplace et s'agrandit
  const avant = await cadre.boundingBox();
  await cadre.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowRight');
  const plus = await cadre.boundingBox();
  expect(plus?.x).toBeLessThan(avant?.x ?? 0);
  expect(plus?.width).toBeGreaterThan(avant?.width ?? 0);
  const coin = await page.getByTestId('coin-logo').boundingBox();
  if (!coin || !plus) throw new Error('cadre introuvable');
  await page.mouse.move(coin.x + 12, coin.y + 12);
  await page.mouse.down();
  await page.mouse.move(coin.x + 22, coin.y + 22);
  await page.mouse.up();
  expect((await cadre.boundingBox())?.width).toBeGreaterThan(plus.width + 5);
  await page.getByRole('button', { name: 'Reprendre ce style' }).click();

  await expect(page.getByTestId('zone-logo')).toBeVisible();
  const question = page.getByTestId('question-mention');
  await capture(page, 'm8-repris');
  for (let n = 1; n <= 5; n++) {
    await expect(question).toContainText(`Question ${n} sur 5`);
    if (n === 5) await expect(question).toContainText('Merci et à bientôt.');
    await question.getByRole('button', { name: 'Oui', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await dit(page, 'Modèle enregistré');
  const { modeles } = await lire(page, societe);
  expect(modeles.versions?.[0]).toMatchObject({
    police: 'classique',
    couleur: '#7a1f2b',
    entete: 'bandeau',
    titrePlace: 'gauche',
    logoPlace: 'droite',
    titres: { desc: 'Description', qte: 'Quantité', pu: 'Prix unitaire', total: 'Montant' },
    message: { actif: true, texte: 'Merci et à bientôt.' },
  });
  expect(modeles.versions?.[0]?.logo).toMatchObject({ name: 'logo.png' });

  // revenir à la présentation de départ, puis reprendre son modèle
  await page.getByRole('button', { name: 'Revenir à la présentation de départ' }).click();
  await dit(page, 'Tu gardes la présentation actuelle');
  await expect(page.getByTestId('choix-modele')).toBeVisible();
  await page.getByRole('button', { name: 'Reprendre mon modèle' }).click();
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await expect(page.getByText('Modifications non enregistrées')).toHaveCount(0);

  // sur téléphone : les réglages d'un côté, la facture de l'autre
  const tel = await autreNavigateur(browser, { viewport: { width: 390, height: 844 } });
  await connecter(tel.page);
  await tel.page.goto(`/s/${societe}/ventes/modele`);
  await expect(tel.page.getByTestId('reglages-modele')).toBeVisible();
  await expect(tel.page.getByTestId('apercu-modele')).toBeHidden();
  await tel.page.getByRole('button', { name: 'Couleur et police' }).click();
  expect(await debordement(tel.page)).toBe(0);
  await capture(tel.page, 'm9-telephone-reglages');
  await tel.page.getByRole('button', { name: 'Aperçu', exact: true }).click();
  await expect(tel.page.getByTestId('zone-tableau')).toBeVisible();
  expect(await debordement(tel.page)).toBe(0);
  await capture(tel.page, 'm10-telephone-apercu');
  expect(tel.erreurs).toEqual([]);
  await tel.contexte.close();
});
