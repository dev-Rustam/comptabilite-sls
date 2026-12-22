// Essai d'un site qui tourne, avec son API derrière lui : page de connexion,
// connexion de l'administrateur à travers le site, lecture du dossier à travers
// le relais, refus d'une écriture sans l'en-tête anti-CSRF. Sert à vérifier
// dans GitHub Actions que l'image Docker du site parle bien à celle de l'API.
//
//   COMPTA_PASSWORD=… node scripts/essai-site.mjs            (depuis apps/web)
//
// ESSAI_SITE  adresse du site (par défaut http://127.0.0.1:3000)
//
// Le script sort avec le code 1 au premier échec.
const SITE = process.env.ESSAI_SITE ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const motDePasse = process.env.COMPTA_PASSWORD ?? '';
/** Les cookies reçus, gardés à la main (nom → valeur). */
const cookies = new Map();

const dire = (texte) => process.stdout.write(texte + '\n');

function exiger(condition, message) {
  if (!condition) throw new Error(message);
}

async function appeler(methode, chemin, { corps, entetes = {} } = {}) {
  const reponse = await fetch(SITE + chemin, {
    method: methode,
    redirect: 'manual',
    headers: {
      ...(cookies.size
        ? { Cookie: [...cookies].map(([nom, valeur]) => `${nom}=${valeur}`).join('; ') }
        : {}),
      ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...entetes,
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  for (const ligne of reponse.headers.getSetCookie()) {
    const [paire] = ligne.split(';');
    const egal = paire.indexOf('=');
    const nom = paire.slice(0, egal).trim();
    const valeur = paire.slice(egal + 1).trim();
    if (valeur) cookies.set(nom, valeur);
    else cookies.delete(nom);
  }
  return reponse;
}

async function essai() {
  exiger(motDePasse, 'COMPTA_PASSWORD manque');

  // 1. la page de connexion, avec sa politique de contenu
  let r = await appeler('GET', '/connexion');
  exiger(r.status === 200, `/connexion : ${r.status}`);
  const page = await r.text();
  exiger(page.includes('Se connecter'), 'la page de connexion est incomplète');
  const csp = r.headers.get('content-security-policy') ?? '';
  const scripts = csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
  exiger(/'nonce-[^']+'/.test(scripts), 'la politique de contenu n’a pas de nonce');
  exiger(!scripts.includes('unsafe-inline'), 'la politique de contenu autorise unsafe-inline');
  dire('✓ page de connexion servie, scripts limités par un nonce');

  // 2. sans session : la société renvoie à la connexion, le relais refuse
  r = await appeler('GET', '/s/main');
  exiger(
    r.status >= 300 && r.status < 400 && (r.headers.get('location') ?? '').includes('/connexion'),
    `/s/main sans session : ${r.status}`,
  );
  r = await appeler('GET', '/api/compta/moi');
  exiger(r.status === 401, `relais sans session : ${r.status}`);
  dire('✓ sans session, rien ne s’ouvre');

  // 3. une connexion sans l'en-tête anti-CSRF est refusée
  r = await appeler('POST', '/api/session/connexion', {
    corps: { identifiant: '', motDePasse },
  });
  exiger(r.status === 403, `connexion sans en-tête anti-CSRF : ${r.status}`);

  // 4. connexion de l'administrateur à travers le site
  r = await appeler('POST', '/api/session/connexion', {
    corps: { identifiant: '', motDePasse },
    entetes: { 'X-Compta': '1' },
  });
  exiger(r.status === 200, `connexion : ${r.status} ${await r.clone().text()}`);
  const connexion = await r.json();
  exiger(connexion.etape === 'ok', `connexion : étape ${String(connexion.etape)}`);
  exiger(cookies.has('__Host-compta.session'), 'le cookie de session manque');
  dire('✓ connexion de l’administrateur à travers le site');

  // 5. le relais parle à l'API avec la session
  r = await appeler('GET', '/api/compta/moi');
  exiger(r.status === 200, `/moi : ${r.status}`);
  const moi = await r.json();
  exiger(moi.role === 'superadmin', `rôle inattendu : ${String(moi.role)}`);
  r = await appeler('GET', '/api/compta/societes/main/dossier');
  exiger(r.status === 200, `dossier : ${r.status}`);
  const dossier = await r.json();
  exiger(typeof dossier.version === 'number', 'le dossier n’a pas de version');
  dire('✓ le site lit le dossier de la société principale dans l’API');

  // 6. la page de la société est rendue par le serveur
  r = await appeler('GET', '/s/main');
  exiger(r.status === 200, `/s/main : ${r.status}`);
  exiger((await r.text()).includes('Ma compta'), 'la page de la société est incomplète');

  // 7. une écriture sans l'en-tête anti-CSRF est refusée, même connecté
  r = await appeler('PUT', '/api/compta/societes/main/reglages/societe', { corps: { nom: 'x' } });
  exiger(r.status === 403, `écriture sans en-tête anti-CSRF : ${r.status}`);
  dire('✓ écriture sans en-tête anti-CSRF refusée');

  // 8. déconnexion
  r = await appeler('POST', '/api/session/deconnexion', { entetes: { 'X-Compta': '1' } });
  exiger(r.status === 200, `déconnexion : ${r.status}`);
  r = await appeler('GET', '/api/compta/moi');
  exiger(r.status === 401, `relais après déconnexion : ${r.status}`);
  dire('✓ déconnexion');
}

try {
  await essai();
  dire('Essai du site réussi.');
} catch (e) {
  process.stderr.write(`Essai du site : ÉCHEC : ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
}
