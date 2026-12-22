// Essai de bout en bout d'une API qui tourne : connexion de l'administrateur,
// dépôt et lecture d'une facture en PDF, lecture d'une photo par OCR, calcul de
// TVA et journal en PDF. Sert à vérifier l'image Docker dans GitHub Actions.
//
//   COMPTA_PASSWORD=… node scripts/essai-api.mjs            (depuis apps/api)
//
// ESSAI_API   adresse de l'API (par défaut http://127.0.0.1:3001)
// ESSAI_PHOTO chemin d'une photo de ticket à lire par OCR (facultatif)
//
// Tout ce qui est déposé est inventé. Le script sort avec le code 1 au premier échec.
import { readFile } from 'node:fs/promises';
import { jsPDF } from 'jspdf';

const API = process.env.ESSAI_API ?? `http://127.0.0.1:${process.env.PORT ?? 3001}`;
const motDePasse = process.env.COMPTA_PASSWORD ?? '';
let jeton = '';

const dire = (texte) => process.stdout.write(texte + '\n');

function exiger(condition, message) {
  if (!condition) throw new Error(message);
}

async function appeler(methode, chemin, { corps, entetes = {}, brut = false } = {}) {
  const json = corps !== undefined && !(corps instanceof Uint8Array);
  const reponse = await fetch(API + chemin, {
    method: methode,
    headers: {
      ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}),
      ...(methode === 'GET' ? {} : { 'X-Compta': '1' }),
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...entetes,
    },
    body: corps === undefined ? undefined : json ? JSON.stringify(corps) : corps,
  });
  const octets = Buffer.from(await reponse.arrayBuffer());
  if (brut)
    return { statut: reponse.status, octets, type: reponse.headers.get('content-type') ?? '' };
  let lu = null;
  try {
    lu = JSON.parse(octets.toString('utf8'));
  } catch {
    // réponse sans JSON
  }
  return { statut: reponse.status, corps: lu };
}

/** Dépose un fichier puis le range parmi les justificatifs ; rend la fiche lue. */
async function lireJustificatif(nom, type, contenu) {
  const depot = await appeler('POST', '/societes/main/fichiers', {
    corps: contenu,
    entetes: { 'X-Filename': encodeURIComponent(nom), 'Content-Type': type },
  });
  exiger(depot.statut === 200 && depot.corps?.id, `dépôt de ${nom} refusé (${depot.statut})`);
  const lecture = await appeler('POST', '/societes/main/justificatifs', {
    corps: { fichier: { id: depot.corps.id, nom, type } },
  });
  exiger(
    lecture.statut === 200 && lecture.corps?.id,
    `lecture de ${nom} refusée (${lecture.statut})`,
  );
  const fiche = await appeler('GET', `/societes/main/donnees/pieces/${lecture.corps.id}`);
  exiger(fiche.statut === 200, `fiche de ${nom} introuvable (${fiche.statut})`);
  return fiche.corps;
}

async function essai() {
  exiger(motDePasse, 'COMPTA_PASSWORD est vide : impossible de se connecter');

  const sante = await appeler('GET', '/health');
  exiger(sante.statut === 200 && sante.corps?.ok === true, `l'API ne répond pas (${sante.statut})`);
  dire('1. API, base et Redis répondent');

  const refus = await appeler('GET', '/societes/main/dossier');
  exiger(
    refus.statut === 401,
    `sans connexion, le dossier devait être refusé (reçu ${refus.statut})`,
  );
  dire('2. sans connexion, le dossier est refusé');

  const connexion = await appeler('POST', '/auth/connexion', {
    corps: { identifiant: '', motDePasse },
  });
  exiger(
    connexion.statut === 200 && connexion.corps?.etape === 'ok',
    `connexion refusée (${connexion.statut})`,
  );
  jeton = connexion.corps.jeton;
  dire("3. l'administrateur principal se connecte");

  const pdf = new jsPDF();
  [
    'BRICOMAT SAS',
    'Facture FA-2026-0042',
    'Date : 02/03/2026',
    'Total HT 299,90',
    'TVA 20 % 59,98',
    'Total TTC 359,88 EUR',
  ].forEach((ligne, i) => pdf.text(ligne, 20, 30 + i * 10));
  const facture = await lireJustificatif(
    'facture.pdf',
    'application/pdf',
    new Uint8Array(pdf.output('arraybuffer')),
  );
  exiger(
    facture.status === 'lue' && facture.ttc === 359.88 && facture.tva === 59.98,
    `facture PDF mal lue : ${JSON.stringify({ status: facture.status, ttc: facture.ttc, tva: facture.tva, err: facture.err })}`,
  );
  dire(
    `4. facture PDF déposée et lue en tâche de fond : ${facture.fournisseur}, ${facture.ttc} € TTC`,
  );

  if (process.env.ESSAI_PHOTO) {
    const photo = await lireJustificatif(
      'ticket.png',
      'image/png',
      new Uint8Array(await readFile(process.env.ESSAI_PHOTO)),
    );
    exiger(
      photo.status === 'lue' && photo.ttc === 359.88,
      `photo mal lue par l'OCR : ${JSON.stringify({ status: photo.status, ttc: photo.ttc, err: photo.err })}`,
    );
    dire(`5. photo de ticket lue par OCR : ${photo.ttc} € TTC`);
  } else {
    dire('5. (pas de photo donnée : OCR non essayé)');
  }

  const tva = await appeler('GET', '/societes/main/calculs/tva?annee=2026');
  exiger(
    tva.statut === 200 && Array.isArray(tva.corps?.resultat?.lignes),
    `calcul de TVA refusé (${tva.statut})`,
  );
  dire('6. calcul de TVA rendu');

  const journal = await appeler('GET', '/societes/main/exports/journal?format=pdf&annee=2026', {
    brut: true,
  });
  exiger(
    journal.statut === 200 && journal.octets.subarray(0, 5).toString('latin1') === '%PDF-',
    `journal en PDF refusé (${journal.statut})`,
  );
  dire(`7. journal en PDF : ${journal.octets.length} octets`);

  const sortie = await appeler('POST', '/auth/deconnexion');
  const apres = await appeler('GET', '/moi');
  exiger(sortie.statut < 300 && apres.statut === 401, 'la déconnexion ne ferme pas la session');
  dire('8. déconnexion : la session est fermée');
}

essai().then(
  () => dire('Essai réussi.'),
  (erreur) => {
    process.stderr.write(
      `Essai en échec : ${erreur instanceof Error ? erreur.message : String(erreur)}\n`,
    );
    process.exitCode = 1;
  },
);
