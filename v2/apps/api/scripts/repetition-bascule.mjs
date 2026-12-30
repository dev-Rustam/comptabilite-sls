// Répétition de la bascule de la v1 vers la v2, pour GitHub Actions.
//
// Le script ne dépend de rien d'autre que Node. Il a trois rôles, choisis par
// la variable REPETITION :
//
//   remplir   remplit une v1 qui tourne (son image de production) avec des
//             données inventées, par ses propres routes, et note dans un
//             fichier ce qu'elle répond ;
//   verifier  vérifie, dans une v2 où ces données ont été reprises, que les
//             fiches, les mots de passe, les droits et les fichiers sont les mêmes ;
//   retour    vérifie que la v1, relancée après la reprise, n'a pas bougé
//             (le retour arrière reste possible).
//
// V1_URL, V1_PASSWORD   adresse de la v1 et mot de passe de son administrateur
// ESSAI_API             adresse de l'API de la v2 (par défaut http://127.0.0.1:3001)
// COMPTA_PASSWORD       mot de passe de l'administrateur de la v2
// REPETITION_FICHIER    fichier où « remplir » note ce que la v1 répond
//
// Tout ce qui est écrit est inventé. Le script sort avec le code 1 au premier échec.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const ROLE = process.env.REPETITION ?? '';
const FICHIER = process.env.REPETITION_FICHIER ?? 'repetition.json';
const LISTES = [
  'factures',
  'achats',
  'banque',
  'clients',
  'devis',
  'paie',
  'produits',
  'pieces',
  'salaries',
  'documents',
  'immos',
  'odinv',
];
const COMPTE = { login: 'repetition@exemple.test', motDePasse: 'repetition-inventee-2026' };
const PDF = Buffer.from('%PDF-1.4\n% document inventé pour la répétition de la bascule\n%%EOF\n');

const dire = (texte) => process.stdout.write(texte + '\n');
const sha256 = (octets) => createHash('sha256').update(octets).digest('hex');

function exiger(condition, message) {
  if (!condition) throw new Error(message);
}

/** Égalité de deux valeurs JSON, sans tenir compte de l'ordre des clés. */
function egal(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [ka, kb] = [Object.keys(a), Object.keys(b)];
  return ka.length === kb.length && ka.every((k) => k in b && egal(a[k], b[k]));
}

/** Le dossier que l'écran de la v1 construit à partir de ce que répond `/api/all`. */
function dossierDeV1(base) {
  const d = {};
  for (const liste of LISTES) {
    const fiches = base[liste] ?? {};
    d[liste] = Object.keys(fiches)
      .sort()
      .map((id) => ({ id, ...fiches[id] }));
  }
  const config = base.config ?? {};
  return {
    ...d,
    cfg: config.societe ?? {},
    taux: config.taux ?? {},
    ouv: config.ouverture ?? {},
    soc: config.social ?? {},
    // ce que la v1 ne connaît pas (« Bilan et liasse », « Modèle de facture », « Situation ») : vide
    fiscal: {},
    modeles: {},
    situation: {},
    banqueBis: [],
  };
}

// ───────────── la v1 ─────────────

/** Un visiteur de la v1, connecté comme administrateur principal. */
async function adminV1() {
  const url = process.env.V1_URL ?? '';
  const entree = await fetch(url + '/login', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Compta': '1' },
    body: new URLSearchParams({ login: '', password: process.env.V1_PASSWORD ?? '' }).toString(),
  });
  const cookie = entree.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .find((c) => c.startsWith('compta='));
  exiger(entree.status === 303 && cookie, `connexion à la v1 refusée (${entree.status})`);
  return async (methode, chemin, { corps, societe = 'main', entetes = {} } = {}) => {
    const json = corps !== undefined && !(corps instanceof Uint8Array);
    const reponse = await fetch(url + chemin, {
      method: methode,
      headers: {
        Cookie: cookie,
        'X-Compta': '1',
        'X-Societe': societe,
        ...(json ? { 'Content-Type': 'application/json' } : {}),
        ...entetes,
      },
      body: corps === undefined ? undefined : json ? JSON.stringify(corps) : corps,
    });
    const lu = await reponse.json().catch(() => null);
    exiger(reponse.status === 200, `v1 : ${methode} ${chemin} a répondu ${reponse.status}`);
    return lu;
  };
}

async function remplir() {
  const v1 = await adminV1();
  const ecrire = (liste, id, fiche, societe) =>
    v1('PUT', `/api/doc/${liste}/${id}`, { corps: fiche, societe });

  // la société principale
  await ecrire('config', 'societe', {
    nom: 'Société Répétition',
    forme: 'SAS',
    siret: '00000000000018',
    adr: '1 rue des Essais',
    ville: '00000 Villefictive',
    soldeBanque: '2 500,75',
    soldeDate: '2026-11-30',
  });
  await ecrire('clients', 'c1', { nom: 'Client Inventé', email: '', tel: '' });
  await ecrire('factures', 'f1', {
    numero: 'F-2026-0001',
    client: 'Client Inventé',
    date: '2026-03-10',
    echeance: '2026-04-10',
    taux: '20',
    lignes: [
      { desc: 'Prestation inventée', qte: 2, pu: 150.5, pid: null },
      { desc: 'Déplacement', qte: 1, pu: 49.99, pid: null },
    ],
    payee: true,
    datePaiement: '2026-03-20',
  });
  await ecrire('achats', 'a1', {
    type: 'achat',
    date: '2026-03-12',
    fournisseur: 'Fournisseur Fictif',
    libelle: 'Fournitures',
    ht: 80,
    tva: 16,
    justif: null,
    cat: 'fourn',
  });
  await ecrire('banque', 'b1', {
    date: '2026-03-20',
    libelle: 'VIREMENT CLIENT INVENTE',
    montant: 421.19,
    lien: { type: 'facture', id: 'f1' },
  });
  await ecrire('banque', 'b2', { date: '2026-03-13', libelle: 'CB FOURNITURES', montant: -96 });

  // une deuxième société, un compte qui n'a accès qu'à elle, et un fichier déposé
  const { id: societe } = await v1('POST', '/api/societes', {
    corps: { nom: 'Deuxième société de la répétition' },
  });
  await ecrire('clients', 'c1', { nom: 'Cliente de la deuxième société' }, societe);
  await v1('POST', '/api/utilisateurs', {
    corps: {
      login: COMPTE.login,
      nom: 'Compte de la répétition',
      role: 'client',
      societes: [societe],
      password: COMPTE.motDePasse,
    },
  });
  const depot = await v1('POST', '/api/upload', {
    corps: new Uint8Array(PDF),
    societe,
    entetes: { 'X-Filename': 'document.pdf', 'Content-Type': 'application/octet-stream' },
  });
  await ecrire(
    'documents',
    'd1',
    { nom: 'Document inventé', fichier: { id: depot.id, name: 'document.pdf' } },
    societe,
  );

  // (la v1 rapproche la banque toute seule, un instant après la dernière écriture)
  await new Promise((ok) => setTimeout(ok, 1500));
  const note = {
    societe,
    fichier: depot.id,
    bases: {
      main: await v1('GET', '/api/all'),
      [societe]: await v1('GET', '/api/all', { societe }),
    },
  };
  await writeFile(FICHIER, JSON.stringify(note));
  dire(`v1 remplie : 2 sociétés, 1 compte, 1 fichier (société ${societe}).`);
}

async function retour() {
  const note = JSON.parse(await readFile(FICHIER, 'utf8'));
  const v1 = await adminV1();
  for (const [societe, base] of Object.entries(note.bases)) {
    exiger(
      egal(await v1('GET', '/api/all', { societe }), base),
      `la v1 a changé pendant la reprise (société ${societe})`,
    );
  }
  dire('Retour arrière : la v1 relancée rend exactement les mêmes données.');
}

// ───────────── la v2 ─────────────

/** Un visiteur de l'API de la v2, connecté. */
async function visiteurV2(identifiant, motDePasse) {
  const api = process.env.ESSAI_API ?? `http://127.0.0.1:${process.env.PORT ?? 3001}`;
  const entree = await fetch(api + '/auth/connexion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Compta': '1' },
    body: JSON.stringify({ identifiant, motDePasse }),
  });
  const { jeton } = await entree.json().catch(() => ({}));
  exiger(
    entree.status === 200 && jeton,
    `connexion de « ${identifiant || 'admin'} » à la v2 refusée (${entree.status})`,
  );
  return (chemin) => fetch(api + chemin, { headers: { Authorization: `Bearer ${jeton}` } });
}

async function verifier() {
  const note = JSON.parse(await readFile(FICHIER, 'utf8'));
  const memeDossier = async (visiteur, societe) => {
    const reponse = await visiteur(`/societes/${societe}/dossier`);
    exiger(reponse.status === 200, `dossier ${societe} : la v2 a répondu ${reponse.status}`);
    const { version, ...dossier } = await reponse.json();
    exiger(
      egal(dossier, dossierDeV1(note.bases[societe])),
      `le dossier ${societe} de la v2 n'est pas celui de la v1`,
    );
    return version;
  };

  // le compte de la v1 entre dans la v2 avec le même mot de passe, et ne voit que sa société
  const compte = await visiteurV2(COMPTE.login, COMPTE.motDePasse);
  const moi = await (await compte('/moi')).json();
  exiger(
    egal(
      moi.societes.map((s) => s.id),
      [note.societe],
    ),
    'le compte repris ne voit pas la bonne société',
  );
  await memeDossier(compte, note.societe);
  exiger(
    (await compte('/societes/main/dossier')).status === 403,
    'le compte repris ouvre la société principale',
  );
  const fichier = await compte(`/fichiers/${note.fichier}`);
  exiger(fichier.status === 200, `fichier repris introuvable (${fichier.status})`);
  exiger(
    sha256(Buffer.from(await fichier.arrayBuffer())) === sha256(PDF),
    "le fichier repris n'est pas le même",
  );

  // l'administrateur principal entre avec le mot de passe de la v2
  const admin = await visiteurV2('', process.env.COMPTA_PASSWORD ?? '');
  await memeDossier(admin, 'main');
  const societes = await (await admin('/societes')).json();
  exiger(
    societes.some((s) => s.id === 'main' && s.nom === 'Société Répétition') &&
      societes.some((s) => s.id === note.societe && s.nom === 'Deuxième société de la répétition'),
    'les sociétés de la v1 ne sont pas toutes dans la v2',
  );
  dire('v2 vérifiée : mêmes fiches, même mot de passe, mêmes droits, même fichier.');
}

const roles = { remplir, verifier, retour };
exiger(roles[ROLE], 'REPETITION doit valoir remplir, verifier ou retour');
roles[ROLE]().catch((erreur) => {
  process.stderr.write(`Répétition de la bascule (${ROLE}) : ${erreur.message}\n`);
  process.exit(1);
});
