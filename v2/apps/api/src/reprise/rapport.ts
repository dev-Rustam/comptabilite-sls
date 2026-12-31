import { frDate, montantPdf } from '@compta/engine';
import { COLLECTIONS_V1 } from '../dossier/tables';
import { GARDE_JOURNAL_MOIS } from '../securite/journal.service';
import type { Comptage, Totaux, TotauxAnnee } from './controle';
import type { Rapport, RapportSociete } from './reprise';

/**
 * Le rapport de la reprise, en texte : ce qui a été fait, le nombre d'éléments
 * par type et par société, et le contrôle des totaux avant et après.
 */

const NOMS: Readonly<Record<keyof Comptage, string>> = {
  factures: 'Factures',
  achats: 'Achats',
  banque: 'Lignes de banque',
  clients: 'Clients',
  devis: 'Devis',
  paie: 'Bulletins de paie',
  produits: 'Produits',
  pieces: 'Justificatifs',
  salaries: 'Salariés',
  documents: 'Documents',
  immos: 'Immobilisations',
  odinv: "Écritures d'inventaire",
  reglages: 'Réglages',
};

const ACTIONS: Readonly<Record<RapportSociete['action'], [fait: string, prevu: string]>> = {
  creee: ['créée dans la v2', 'sera créée dans la v2'],
  'mise-a-jour': ['remise à jour depuis la v1', 'sera remise à jour depuis la v1'],
  inchangee: [
    'inchangée depuis la dernière reprise : rien à récrire',
    'inchangée depuis la dernière reprise : rien à récrire',
  ],
  remplacee: [
    'remplacée par les données de la v1 (elle avait été modifiée dans la v2)',
    'sera remplacée par les données de la v1 (elle a été modifiée dans la v2)',
  ],
  bloquee: ['pas touchée', 'pas touchée'],
};

const DATE = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});

const LARGEUR = 78;
const barre = (c: string): string => c.repeat(LARGEUR);
const titre = (t: string): string => `── ${t} ${'─'.repeat(Math.max(3, LARGEUR - t.length - 4))}`;
const euros = (n: number): string => `${montantPdf(n)} €`;
const pluriel = (n: number, mot: string, pluriels = `${mot}s`): string =>
  `${n} ${n > 1 ? pluriels : mot}`;
const OK = 'identique';
const KO = 'DIFFÉRENT';

function taille(octets: number): string {
  if (octets < 1024) return `${octets} octets`;
  if (octets < 1024 * 1024) return `${(octets / 1024).toFixed(1).replace('.', ',')} Ko`;
  return `${(octets / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}

/** Une liste à puces, coupée au-delà de `max` lignes. */
function puces(lignes: readonly string[], max = 40): string[] {
  const vues = lignes.slice(0, max).map((l) => `  - ${l}`);
  if (lignes.length > max) vues.push(`  … et ${lignes.length - max} de plus.`);
  return vues;
}

/** Un tableau à colonnes alignées : la première à gauche, les autres à droite. */
function tableau(lignes: readonly (readonly string[])[]): string[] {
  const largeurs: number[] = [];
  for (const l of lignes) {
    l.forEach((c, i) => (largeurs[i] = Math.max(largeurs[i] ?? 0, c.length)));
  }
  return lignes.map((l) =>
    (
      '  ' +
      l
        .map((c, i) =>
          i === 0 ? c.padEnd(largeurs[i] as number) : c.padStart(largeurs[i] as number),
        )
        .join('   ')
    ).trimEnd(),
  );
}

function elements(s: RapportSociete): string[] {
  const apres = s.apres;
  const lignes: string[][] = [apres ? ['', 'v1', 'v2', ''] : ['', 'v1']];
  const ligne = (nom: string, a: number, b: number | undefined): void => {
    lignes.push(
      b === undefined ? [nom, String(a)] : [nom, String(a), String(b), a === b ? OK : KO],
    );
  };
  for (const cle of [...COLLECTIONS_V1, 'reglages'] as const) {
    ligne(NOMS[cle], s.avant.comptage[cle], apres?.comptage[cle]);
  }
  ligne('Fichiers déposés', s.avant.fichiers, apres?.fichiers);
  return tableau(lignes);
}

function totauxAnnee(a: TotauxAnnee, b: TotauxAnnee | undefined, avecApres: boolean): string[][] {
  const lignes: string[][] = [];
  const ligne = (nom: string, x: string, y: string | undefined): void => {
    lignes.push(avecApres ? [nom, x, y ?? '—', x === y ? OK : KO] : [nom, x]);
  };
  const an = String(a.annee);
  ligne(`${an}  Chiffre d'affaires HT`, euros(a.ca), b && euros(b.ca));
  ligne('      TVA collectée', euros(a.tvaCollectee), b && euros(b.tvaCollectee));
  ligne('      TVA déductible', euros(a.tvaDeductible), b && euros(b.tvaDeductible));
  ligne('      TVA à payer', euros(a.tvaAPayer), b && euros(b.tvaAPayer));
  ligne('      Banque : lignes', String(a.banqueLignes), b && String(b.banqueLignes));
  ligne('      Banque : mouvements', euros(a.banqueMouvements), b && euros(b.banqueMouvements));
  if (a.erreur) lignes.push([`      (calcul impossible sur ces données : ${a.erreur})`]);
  return lignes;
}

function controle(avant: Totaux, apres: Totaux | undefined): string[] {
  const avecApres = apres !== undefined;
  const lignes: string[][] = [avecApres ? ['', 'avant (v1)', 'après (v2)', ''] : ['', 'v1']];
  const apresParAnnee = new Map((apres?.annees ?? []).map((a) => [a.annee, a]));
  for (const a of avant.annees) {
    lignes.push(...totauxAnnee(a, apresParAnnee.get(a.annee), avecApres));
  }
  const ligne = (nom: string, x: string, y: string | undefined): void => {
    lignes.push(avecApres ? [nom, x, y ?? '—', x === y ? OK : KO] : [nom, x]);
  };
  ligne(
    'Banque, en tout : lignes',
    String(avant.banqueLignes),
    apres && String(apres.banqueLignes),
  );
  ligne(
    'Banque, en tout : mouvements',
    euros(avant.banqueMouvements),
    apres && euros(apres.banqueMouvements),
  );
  const solde = (t: Totaux): string =>
    t.soldeBanque == null
      ? 'non renseigné'
      : euros(t.soldeBanque) + (t.soldeDate ? ` au ${frDate(t.soldeDate)}` : '');
  ligne('Solde bancaire connu', solde(avant), apres && solde(apres));
  return tableau(lignes);
}

function societe(s: RapportSociete, ecrit: boolean): string[] {
  const [fait, prevu] = ACTIONS[s.action];
  const lignes = [`● ${s.nom} (${s.id}) — ${ecrit ? fait : prevu}`, ''];
  lignes.push("  Nombre d'éléments", ...elements(s), '');
  if (s.apres) {
    lignes.push(
      `  Fiches et réglages comparés un par un : ${s.apres.identiques} identiques sur ${s.apres.fiches}.`,
    );
  }
  if (s.nettoyees) {
    lignes.push(
      (s.nettoyees > 1 ? `  ${s.nettoyees} fiches contenaient` : '  1 fiche contenait') +
        ' un caractère que la base ne sait pas garder : il a été retiré.',
    );
  }
  lignes.push('', '  Contrôle des totaux', ...controle(s.avant.totaux, s.apres?.totaux));
  if (s.apres?.ecarts.length) {
    lignes.push('', '  DIFFÉRENCES TROUVÉES :', ...puces(s.apres.ecarts).map((l) => '  ' + l));
  }
  return lignes;
}

/** Le résultat, en une phrase. */
function resultat(r: Rapport): string {
  const aRegarder = r.nonRepris.length + r.fichiers.manquants.length;
  switch (r.etat) {
    case 'refusee':
      return "REPRISE REFUSÉE — rien n'a été écrit dans la v2.";
    case 'ecarts':
      return "REPRISE ANNULÉE — le contrôle a trouvé des différences : rien n'a été gardé dans la v2.";
    case 'essai':
      return aRegarder
        ? "ESSAI À BLANC — rien n'a été écrit. La reprise est possible, avec des points à regarder."
        : "ESSAI À BLANC — rien n'a été écrit. La reprise est possible.";
    case 'reussie':
      return aRegarder
        ? 'REPRISE FAITE, AVEC DES POINTS À REGARDER (voir plus bas).'
        : "REPRISE RÉUSSIE — tout ce qui vient de la v1 est dans la v2, à l'identique.";
  }
}

/**
 * Le code de sortie de la commande : 0 si tout va bien, 2 si la reprise est
 * refusée, 3 si le contrôle a trouvé des différences ou si quelque chose n'a
 * pas pu être repris.
 */
export function codeDeSortie(r: Rapport): number {
  if (r.etat === 'refusee') return 2;
  if (r.etat === 'ecarts' || r.nonRepris.length || r.fichiers.manquants.length) return 3;
  return 0;
}

/** Le rapport complet, prêt à être affiché ou gardé dans un fichier. */
export function texteRapport(r: Rapport): string {
  const ecrit = r.etat === 'reussie';
  const futur = !ecrit;
  const l: string[] = [
    barre('═'),
    ` Reprise des données de la v1 — ${DATE.format(r.date)}`,
    barre('═'),
    `Dossier de la v1 : ${r.source}`,
    `Mode : ${r.essai ? "essai à blanc (rien n'est écrit)" : 'reprise'}${r.remplacer ? ', avec remplacement de ce qui a été modifié dans la v2' : ''}`,
    '',
    resultat(r),
    '',
  ];

  if (r.blocages.length) {
    l.push(
      titre('Pourquoi la reprise est refusée'),
      ...puces(r.blocages),
      '',
      'Ces sociétés et ces comptes contiennent des choses saisies dans la v2.',
      'Deux possibilités :',
      '  - les garder : ne relance pas la reprise ;',
      '  - les remplacer par les données de la v1 : relance la commande avec',
      '    --remplacer. Ce qui a été saisi dans la v2 pour eux sera alors perdu.',
      '',
    );
  }

  l.push(titre(`Sociétés (${r.societes.length})`));
  for (const s of r.societes) l.push(...societe(s, ecrit), '');

  const c = r.comptes;
  l.push(
    titre('Comptes'),
    `Comptes dans la v1 : ${c.v1} (${pluriel(c.parRole.superadmin, 'super administrateur')}, ${pluriel(c.parRole.comptable, 'comptable')}, ${pluriel(c.parRole.client, 'client')}),`,
    "plus l'administrateur principal.",
    ...tableau([
      [futur ? 'à créer dans la v2' : 'créés dans la v2', String(c.crees.length)],
      [futur ? 'à remettre à jour' : 'remis à jour', String(c.misAJour.length)],
      ['inchangés', String(c.inchanges)],
      [
        futur ? 'à retirer (ils ne sont plus dans la v1)' : 'retirés (ils ne sont plus dans la v1)',
        String(c.retires.length),
      ],
    ]),
  );
  if (c.misAJour.length) l.push(`Remis à jour : ${c.misAJour.join(', ')}.`);
  if (c.retires.length) l.push(`Retirés : ${c.retires.join(', ')}.`);
  l.push(
    `Droits d'accès aux sociétés : ${c.acces}.`,
    `Double authentification : ${pluriel(c.doubleAuth, 'compte')}, ${pluriel(c.codesSecours, 'code de secours', 'codes de secours')}.`,
    `Administrateur principal : ${
      c.admin === 'bloque'
        ? 'pas touché.'
        : !c.adminDoubleAuth
          ? 'pas de double authentification dans la v1, donc pas dans la v2 non plus.'
          : c.admin === 'inchange'
            ? 'sa double authentification, déjà reprise, ne change pas.'
            : futur
              ? 'sa double authentification sera reprise de la v1 (même téléphone, mêmes codes de secours).'
              : 'sa double authentification est reprise de la v1 (même téléphone, mêmes codes de secours).'
    }`,
    "Mots de passe : chacun garde le sien. Celui de l'administrateur principal est",
    'celui de la variable COMPTA_PASSWORD de la v2.',
  );
  if (c.ecarts.length) l.push('', 'DIFFÉRENCES TROUVÉES :', ...puces(c.ecarts));
  l.push('');

  const f = r.fichiers;
  l.push(
    titre('Fichiers déposés'),
    `Fichiers dans la v1 : ${f.v1} (${taille(f.octets)}).`,
    // refusée : la reprise s'arrête avant de regarder les fichiers, il n'y a rien à compter
    ...(r.etat === 'refusee'
      ? ["Aucun n'a été copié."]
      : tableau([
          [
            r.etat === 'essai'
              ? 'à copier'
              : r.etat === 'ecarts'
                ? 'copiés (ils resserviront à la prochaine reprise)'
                : 'copiés',
            String(f.copies),
          ],
          ['déjà en place', String(f.dejaEnPlace)],
        ])),
  );
  if (f.ecarts.length) l.push('', 'DIFFÉRENCES TROUVÉES :', ...puces(f.ecarts));
  l.push('');

  const j = r.journal;
  l.push(
    titre('Journal des connexions'),
    `Lignes dans la v1 : ${j.v1}.`,
    ...tableau([
      ...(ecrit
        ? [
            ['reprises', String(j.repris)],
            ['déjà reprises auparavant', String(j.dejaLa)],
          ]
        : []),
      [`de plus de ${GARDE_JOURNAL_MOIS} mois (pas reprises)`, String(j.tropAnciennes)],
    ]),
    '',
  );

  if (r.seulementV2.societes.length || r.seulementV2.comptes.length) {
    l.push(titre("Ce qui n'existe que dans la v2 (laissé tel quel)"));
    if (r.seulementV2.societes.length) {
      l.push('Sociétés :', ...puces(r.seulementV2.societes));
    }
    if (r.seulementV2.comptes.length) l.push('Comptes :', ...puces(r.seulementV2.comptes));
    l.push('');
  }

  if (f.manquants.length) {
    l.push(
      titre('À regarder : fichiers manquants dans le dossier de la v1'),
      `Fichiers attendus et introuvables dans justificatifs/ (${f.manquants.length}) :`,
      ...puces(f.manquants, 20),
      'Si la copie du dossier était incomplète, refais-la et relance la reprise : elle',
      'ajoutera ce qui manque.',
      '',
    );
  }
  if (r.nonRepris.length) {
    l.push(titre("À regarder : ce qui n'a pas pu être repris"), ...puces(r.nonRepris), '');
  }
  if (r.remarques.length) l.push(titre('Bon à savoir'), ...puces(r.remarques), '');

  l.push(barre('═'), resultat(r));
  if (r.etat === 'essai') {
    l.push('Pour faire la reprise, relance la même commande sans --essai.');
  }
  if (r.etat === 'reussie') {
    l.push(
      'Cette commande peut être relancée autant de fois que tu veux : elle ne crée',
      'jamais de doublon.',
    );
  }
  l.push(barre('═'));
  return l.join('\n') + '\n';
}
