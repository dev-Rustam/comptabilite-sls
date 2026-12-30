import { ongletsDuCompte } from '../src/lib/types';
import {
  appeler,
  connecter,
  expect,
  hasard,
  nouvelleSociete,
  refus,
  test,
} from './outils/parcours';

test.describe('connexion', () => {
  test('sans session, toute page renvoie à la connexion', async ({ page }) => {
    await page.goto('/s/main/ventes');
    await expect(page).toHaveURL(/\/connexion/);
    await expect(page.getByRole('heading', { name: 'Ma compta' })).toBeVisible();
    // et l'API, à travers le site, ne répond rien
    expect((await appeler(page, '/api/compta/societes/main/dossier')).statut).toBe(401);
  });

  test('la page est servie avec les en-têtes de sécurité', async ({ page, erreursPage }) => {
    const reponse = await page.goto('/connexion');
    const entetes = reponse?.headers() ?? {};
    const csp = entetes['content-security-policy'] ?? '';
    const scripts = /script-src ([^;]+)/.exec(csp)?.[1] ?? '';
    expect(scripts).toMatch(/^'self' 'nonce-[A-Za-z0-9+/=_-]{16,}' 'strict-dynamic'$/);
    expect(scripts).not.toContain('unsafe-inline');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(entetes['x-frame-options']).toBe('DENY');
    expect(entetes['x-content-type-options']).toBe('nosniff');
    expect(entetes['referrer-policy']).toBe('same-origin');
    expect(entetes['cross-origin-opener-policy']).toBe('same-origin');
    expect(entetes['cross-origin-resource-policy']).toBe('same-origin');
    expect(entetes['permissions-policy']).toContain('camera=()');
    expect(entetes['x-powered-by']).toBeUndefined();

    // HSTS : seulement quand le proxy dit que la visite est en HTTPS
    expect(entetes['strict-transport-security']).toBeUndefined();
    const enHttps = await page.request.get('/connexion', {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    expect(enHttps.headers()['strict-transport-security']).toBe(
      'max-age=31536000; includeSubDomains',
    );

    // chaque script de la page porte le jeton du jour ; un script glissé sans jeton ne s'exécute pas
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
    expect(await page.locator('script:not([nonce])').count()).toBe(0);
    const execute = await page.evaluate(() => {
      const bouton = document.createElement('button');
      bouton.setAttribute('onclick', 'document.title = "pirate"');
      document.body.appendChild(bouton);
      bouton.click();
      bouton.remove();
      return document.title === 'pirate';
    });
    expect(execute).toBe(false);
    expect(erreursPage.join(' ')).toContain('Content Security Policy');
    erreursPage.length = 0; // ce refus était provoqué : il ne compte pas comme une erreur
  });

  test('un mauvais mot de passe est refusé, le bon ouvre la société', async ({ page, context }) => {
    await page.goto('/connexion');
    await page.getByLabel(/E-mail ou identifiant/).fill(`personne-${hasard()}@essai.example`);
    await page.getByLabel('Mot de passe').fill('pas-le-bon-mot-de-passe');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(refus(page)).toHaveText('Identifiant ou mot de passe incorrect.');
    await expect(page).toHaveURL(/\/connexion/);

    await connecter(page);
    // les douze onglets, et Situation, qu'un administrateur a toujours pour l'essayer
    await expect(page.getByRole('navigation', { name: 'Onglets' }).getByRole('link')).toHaveText(
      ongletsDuCompte(null, 'superadmin', 'plus').map(([, nom]) => nom),
    );
    await expect(page.getByTestId('tva-montant')).toBeVisible();

    // le cookie de session : illisible par les scripts, envoyé seulement au site, jamais en clair
    const session = (await context.cookies()).find((c) => c.name === '__Host-compta.session');
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    expect(await page.evaluate(() => document.cookie)).not.toContain('compta.session');

    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/connexion/);
    expect((await appeler(page, '/api/compta/moi')).statut).toBe(401);
    await page.goto('/s/main');
    await expect(page).toHaveURL(/\/connexion/);
  });

  test('une écriture sans l’en-tête anti-CSRF est refusée', async ({ page }) => {
    await connecter(page);
    // créée par une écriture qui porte l'en-tête, comme toutes celles des pages du site
    const societe = await nouvelleSociete(page, 'Parcours anti-CSRF');
    const sans = await page.evaluate(async (societe) => {
      const r = await fetch(`/api/compta/societes/${societe}/reglages/societe`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nom: 'Nom changé par un autre site' }),
      });
      return r.status;
    }, societe);
    expect(sans).toBe(403);
    await page.reload();
    await expect(page.getByTestId('nom-societe')).toHaveText(
      "Société à renseigner dans l'onglet Société",
    );
    // la même écriture, envoyée par une page du site, passe
    const avec = await appeler(page, `/api/compta/societes/${societe}/reglages/societe`, {
      methode: 'PUT',
      corps: { nom: 'Parcours anti-CSRF' },
    });
    expect(avec.statut).toBe(200);
    await page.reload();
    await expect(page.getByTestId('nom-societe')).toHaveText('Parcours anti-CSRF');
    // et le site ne relaie que les routes prévues
    expect((await appeler(page, '/api/compta/auth/reglages')).statut).toBe(404);
    expect((await appeler(page, '/api/compta/health')).statut).toBe(404);
  });
});
