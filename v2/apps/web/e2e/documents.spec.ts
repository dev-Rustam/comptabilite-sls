import {
  appeler,
  aujourdhui,
  connecter,
  deposer,
  deposerFichier,
  dit,
  expect,
  nouvelleSociete,
  ouvrirOnglet,
  pdf,
  silence,
  telecharger,
  test,
} from './outils/parcours';

/** Une date à quelques jours d'aujourd'hui (AAAA-MM-JJ). */
const dans = (jours: number): string => {
  const d = new Date(aujourdhui() + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
};

/** Les noms des fichiers d'une archive zip (lus dans sa table des matières). */
function contenuZip(octets: Buffer): string[] {
  const noms: string[] = [];
  const marque = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let i = octets.indexOf(marque);
  while (i >= 0) {
    const longueur = octets.readUInt16LE(i + 28);
    noms.push(octets.subarray(i + 46, i + 46 + longueur).toString('utf8'));
    i = octets.indexOf(marque, i + 46 + longueur);
  }
  return noms;
}

test.describe('documents', () => {
  test('attestation déposée, nouvelle version gardée, alerte avant expiration, archive zip', async ({
    page,
  }) => {
    await connecter(page);
    await nouvelleSociete(page, 'Parcours Documents');
    await ouvrirOnglet(page, 'Documents');
    const alertes = page.getByTestId('alertes-documents');
    const compteur = page.getByTestId('compteur-documents');
    await expect(compteur).toContainText('0 document à jour');
    await expect(alertes).toContainText('À mettre à jour');
    await expect(alertes).toContainText('URSSAF');

    await page.getByRole('button', { name: 'Attestations à jour (.zip)' }).click();
    await dit(page, 'Aucune attestation à jour à télécharger');

    // un fichier dont le contenu n'est pas celui de son extension est refusé
    await page.getByRole('button', { name: 'Ajouter un document' }).click();
    const fenetre = page.getByRole('dialog');
    await fenetre.getByRole('combobox', { name: 'Type de document' }).selectOption('statuts');
    await deposer(
      fenetre.getByTestId('fichier-document'),
      'statuts.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      Buffer.from('ceci n’est pas un fichier Word'),
    );
    await silence(page);
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await dit(page, 'Le contenu du fichier ne correspond pas à son extension.');
    await fenetre.getByRole('button', { name: 'Annuler' }).click();
    await expect(compteur).toContainText('0 document à jour');

    // l'attestation URSSAF : valable six mois à partir de sa date
    await alertes.locator('li', { hasText: 'URSSAF' }).getByRole('button').click();
    await expect(fenetre.getByRole('combobox', { name: 'Type de document' })).toHaveValue('urssaf');
    await fenetre.getByLabel('Date du document').fill(aujourdhui());
    await expect(fenetre.getByLabel("Valable jusqu'au")).not.toHaveValue('');
    await deposer(
      fenetre.getByTestId('fichier-document'),
      'attestation-urssaf.pdf',
      'application/pdf',
      pdf(['Attestation de vigilance', 'Première version']),
    );
    await silence(page);
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await dit(page, 'Document ajouté');
    await expect(compteur).toContainText('1 document à jour');
    await expect(alertes).not.toContainText('URSSAF');
    const ligne = page.locator('tbody tr', { hasText: 'attestation-urssaf' });
    await expect(ligne).toHaveCount(1);

    // nouvelle version : l'ancienne reste consultable
    await ligne.getByRole('button', { name: 'Nouvelle version' }).click();
    await deposer(
      fenetre.getByTestId('fichier-document'),
      'attestation-urssaf-2.pdf',
      'application/pdf',
      pdf(['Attestation de vigilance', 'Seconde version']),
    );
    await silence(page);
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await dit(page, "Nouvelle version enregistrée, l'ancienne est gardée");
    await expect(ligne).toContainText('attestation-urssaf-2.pdf');
    await expect(ligne).toContainText('1 ancienne');
    await expect(compteur).toContainText('1 document à jour');

    // tout le dossier dans une archive : la version en cours et l'ancienne
    await silence(page);
    const archive = await telecharger(page, () =>
      page.getByRole('button', { name: 'Dossier complet (.zip)' }).click(),
    );
    expect(archive.nom).toMatch(/^Dossier permanent .*\.zip$/);
    const noms = contenuZip(archive.octets);
    expect(noms).toHaveLength(2);
    expect(noms.filter((n) => n.includes('Anciennes versions/'))).toHaveLength(1);
    expect(noms.every((n) => n.endsWith('.pdf'))).toBe(true);

    // bientôt expirée : l'alerte apparaît ici et sur l'accueil
    await ligne.getByRole('button', { name: 'Modifier' }).click();
    await fenetre.getByLabel("Valable jusqu'au").fill(dans(10));
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(fenetre).toHaveCount(0);
    await expect(ligne).toContainText('Expire dans 10 j');
    await expect(alertes).toContainText('URSSAF');
    await expect(
      alertes.getByRole('button', { name: 'Ajouter la nouvelle version' }),
    ).toBeVisible();
    await ouvrirOnglet(page, 'Accueil');
    await expect(page.getByRole('region', { name: 'Accueil' })).toContainText(/URSSAF/);
  });

  test('les fichiers sont servis sans pouvoir nuire : bac à sable pour le XML et les images, téléchargement pour Word', async ({
    page,
  }) => {
    await connecter(page);
    const societe = await nouvelleSociete(page, 'Parcours Fichiers');

    const facture = await deposerFichier(
      page,
      societe,
      'facture.xml',
      'application/xml',
      Buffer.from('<?xml version="1.0"?><Invoice><script>alert(1)</script></Invoice>'),
    );
    const xml = await appeler(page, `/api/compta/fichiers/${facture}`);
    expect(xml.statut).toBe(200);
    expect(xml.entetes['content-security-policy']).toContain('sandbox');
    expect(xml.entetes['x-content-type-options']).toBe('nosniff');

    // un vrai fichier Word commence comme une archive zip
    const word = await deposerFichier(
      page,
      societe,
      'contrat.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64)]),
    );
    const docx = await appeler(page, `/api/compta/fichiers/${word}`);
    expect(docx.statut).toBe(200);
    expect(docx.entetes['content-disposition']).toMatch(/^attachment/);

    // une page web déguisée en image est refusée, comme un type de fichier inconnu
    const refus = async (nom: string, type: string, contenu: string): Promise<number> =>
      page.evaluate(
        async ({ societe, nom, type, contenu }) => {
          const r = await fetch(`/api/compta/societes/${societe}/fichiers`, {
            method: 'POST',
            headers: { 'X-Compta': '1', 'X-Filename': nom, 'Content-Type': type },
            body: contenu,
          });
          return r.status;
        },
        { societe, nom, type, contenu },
      );
    expect(await refus('photo.png', 'image/png', '<html><script>alert(1)</script></html>')).toBe(
      400,
    );
    expect(await refus('page.html', 'text/html', '<html></html>')).toBe(400);
    expect(await refus('programme.exe', 'application/octet-stream', 'MZ')).toBe(400);
  });
});
