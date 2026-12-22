/**
 * Documents de la société : dossier permanent, attestations, dates de fin de
 * validité et alertes (`10-documents` de la v1).
 */
import { addMonths, frDate } from './dates';
import { ajouter, remplacer, supprimer, type ResultatSaisie } from './modifications';
import type { DocumentSociete, Dossier } from './types';

/**
 * Un type de document : clé, libellé, durée de validité proposée en mois
 * (0 = sans date de fin) et conseil affiché.
 */
export type TypeDocument = readonly [cle: string, libelle: string, mois: number, aide?: string];

/** Catégories de documents et leurs types (valeurs de la v1). */
export const DOC_CAT: readonly (readonly [
  cle: string,
  libelle: string,
  types: readonly TypeDocument[],
])[] = [
  [
    'juridique',
    'Juridique et dossier permanent',
    [
      [
        'kbis',
        'Extrait Kbis',
        3,
        'Les banques, les clients et les marchés publics demandent un Kbis de moins de 3 mois.',
      ],
      ['statuts', 'Statuts à jour', 0],
      ['pv', "Procès-verbal d'assemblée", 0],
      ['rbe', 'Registre des bénéficiaires effectifs', 0],
      [
        'id',
        "Pièce d'identité du dirigeant",
        0,
        'Indique la date de fin de validité inscrite sur la pièce.',
      ],
      ['avis_insee', 'Avis de situation Insee', 0],
    ],
  ],
  [
    'attestations',
    'Attestations',
    [
      [
        'urssaf',
        'Attestation de vigilance URSSAF',
        6,
        'Valable 6 mois. À demander sur urssaf.fr, demandée par tes clients pour tout contrat de 5 000 € ou plus.',
      ],
      [
        'fiscale',
        'Attestation de régularité fiscale',
        12,
        'À demander dans ton espace professionnel sur impots.gouv.fr.',
      ],
      [
        'lnte',
        'Liste des salariés étrangers soumis à autorisation de travail',
        6,
        "Demandée avec l'attestation URSSAF pour les contrats de sous-traitance et les marchés publics.",
      ],
      [
        'rcpro',
        "Attestation d'assurance responsabilité civile professionnelle",
        12,
        "Valable jusqu'à la date de fin indiquée par l'assureur.",
      ],
      [
        'decennale',
        "Attestation d'assurance décennale",
        12,
        'Obligatoire si tu fais des travaux de construction (pose de sprinklers comprise).',
      ],
      ['cibtp', 'Attestation de la caisse de congés payés du BTP (CIBTP)', 3],
      ['certif', 'Certification ou qualification (APSAD, Qualibat…)', 12],
      ['autre_att', 'Autre attestation', 12],
    ],
  ],
  [
    'immobilier',
    'Locaux',
    [
      [
        'bail',
        'Bail commercial',
        108,
        'Durée de 9 ans en principe, avec une possibilité de sortie tous les 3 ans.',
      ],
      ['edl', 'État des lieux', 0],
      ['assur_loc', "Attestation d'assurance des locaux", 12],
    ],
  ],
  [
    'social',
    'Social',
    [
      [
        'duerp',
        "Document unique d'évaluation des risques (DUERP)",
        12,
        'À mettre à jour au moins une fois par an dans les entreprises de 11 salariés et plus, et à chaque changement important.',
      ],
      ['ri', 'Règlement intérieur', 0],
      ['mutuelle', "Contrat de mutuelle d'entreprise", 0],
      ['prev', 'Contrat de prévoyance', 0],
    ],
  ],
  [
    'banque',
    'Banque et finances',
    [
      ['rib', 'RIB', 0],
      ['pret', 'Contrat de prêt', 0],
      ['liasse', 'Liasse fiscale et comptes annuels', 0],
    ],
  ],
  [
    'autres',
    'Autres documents',
    [
      ['contrat', 'Contrat', 0],
      ['divers', 'Document divers', 0],
    ],
  ],
];

/** Un type de document : catégorie, libellé, mois de validité, conseil. */
export interface InfosTypeDocument {
  c: string;
  l: string;
  m: number;
  h?: string;
}

/** Les types de document par clé. */
export const DOC_T: Readonly<Record<string, InfosTypeDocument>> = (() => {
  const types: Record<string, InfosTypeDocument> = {};
  DOC_CAT.forEach(([c, , L]) =>
    L.forEach(([k, l, m, h]) => {
      types[k] = { c, l, m, h };
    }),
  );
  return types;
})();

/** Documents que toute société devrait avoir déposés. */
export const DOC_ESS: readonly string[] = ['kbis', 'urssaf', 'rcpro', 'statuts'];

/** Date de fin proposée pour un document de ce type daté du `dateDoc` (vide s'il n'expire pas). */
export function finProposee(type: string, dateDoc: string): string {
  const T = DOC_T[type];
  return T && T.m && dateDoc ? addMonths(dateDoc, T.m) : '';
}

/** Validité d'un document. */
export interface EtatDocument {
  /** none : sans date de fin ; exp : expiré ; soon : expire sous 30 jours ; ok. */
  k: 'none' | 'exp' | 'soon' | 'ok';
  t: string;
  /** Couleur de l'étiquette : `no` (rouge), `ok` (vert) ou rien. */
  cls: '' | 'no' | 'ok';
  /** Jours restants. */
  n?: number;
}

export function docState(doc: DocumentSociete, aujourdhui: string): EtatDocument {
  if (!doc.expire) return { k: 'none', t: 'Sans date de fin', cls: '' };
  const n = Math.round((Date.parse(doc.expire) - Date.parse(aujourdhui)) / 864e5);
  if (n < 0) return { k: 'exp', t: 'Expiré depuis le ' + frDate(doc.expire), cls: 'no', n };
  if (n <= 30) {
    return { k: 'soon', t: 'Expire dans ' + n + ' j (' + frDate(doc.expire) + ')', cls: 'no', n };
  }
  return { k: 'ok', t: "Valable jusqu'au " + frDate(doc.expire), cls: 'ok', n };
}

/** Les documents en cours (les anciennes versions sont archivées). */
export const docCur = (d: Dossier): DocumentSociete[] => d.documents.filter((x) => !x.archive);

/** Documents expirés ou qui expirent bientôt (les plus urgents d'abord) et documents essentiels manquants. */
export function docAlerts(
  d: Dossier,
  aujourdhui: string,
): { A: { d: DocumentSociete; s: EtatDocument }[]; miss: string[] } {
  const C = docCur(d);
  const A: { d: DocumentSociete; s: EtatDocument }[] = [];
  C.forEach((doc) => {
    const s = docState(doc, aujourdhui);
    if (s.k === 'exp' || s.k === 'soon') A.push({ d: doc, s });
  });
  const miss = DOC_ESS.filter((k) => !C.some((doc) => doc.type === k) && !(k === 'decennale'));
  return { A: A.sort((a, b) => (a.s.n ?? 0) - (b.s.n ?? 0)), miss };
}

/** Documents en cours rangés par catégorie, triés par nom, avec leurs anciennes versions. */
export function docParCategorie(
  d: Dossier,
  aujourdhui: string,
): {
  cle: string;
  libelle: string;
  documents: { d: DocumentSociete; s: EtatDocument; anciennes: DocumentSociete[] }[];
}[] {
  const C = docCur(d);
  return DOC_CAT.map(([c, lab]) => ({
    cle: c,
    libelle: lab,
    documents: C.filter((doc) => (DOC_T[doc.type ?? ''] || { c: 'autres' }).c === c)
      .sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'))
      .map((doc) => ({
        d: doc,
        s: docState(doc, aujourdhui),
        anciennes: d.documents
          .filter((x) => x.archive && x.lignee === (doc.lignee || doc.id))
          .sort((a, b) => String(b.dateDoc).localeCompare(String(a.dateDoc), 'fr')),
      })),
  })).filter((g) => g.documents.length);
}

/** « 3 documents à jour · 2 anciennes versions gardées ». */
export function docCompteur(d: Dossier): string {
  const C = docCur(d).length;
  const anciennes = d.documents.length - C;
  return (
    C +
    ' document' +
    (C > 1 ? 's' : '') +
    ' à jour' +
    (anciennes > 0
      ? ' · ' +
        anciennes +
        ' ancienne' +
        (anciennes > 1 ? 's' : '') +
        ' version' +
        (anciennes > 1 ? 's' : '') +
        ' gardée' +
        (anciennes > 1 ? 's' : '')
      : '')
  );
}

/** Nom sans accents ni caractères spéciaux, pour un fichier dans une archive. */
export const nomPropre = (s: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Ce qu'on télécharge : les attestations à jour, les documents en cours ou tout le dossier. */
export type ModeZip = 'att' | 'cur' | 'tout';

/** Les documents à mettre dans l'archive. */
export function docZipListe(d: Dossier, mode: ModeZip, aujourdhui: string): DocumentSociete[] {
  if (mode === 'att') {
    return docCur(d).filter(
      (doc) =>
        (DOC_T[doc.type ?? ''] || { c: '' }).c === 'attestations' &&
        docState(doc, aujourdhui).k !== 'exp',
    );
  }
  return mode === 'tout' ? d.documents : docCur(d);
}

/**
 * Nom d'un document dans l'archive : dossier de sa catégorie, « Anciennes
 * versions » s'il est archivé, puis son nom et sa date. `pris` contient les
 * noms déjà donnés : un doublon reçoit « (2) », « (3) »…
 */
export function docZipNom(doc: DocumentSociete, mode: ModeZip, pris: Set<string>): string {
  const type = DOC_T[doc.type ?? ''] || { c: 'autres' };
  const cat = (DOC_CAT.find((c) => c[0] === type.c) || DOC_CAT[5] || ['', ''])[1];
  const ext = (String(doc.fichier?.name).match(/\.[a-z0-9]{2,5}$/i) || [''])[0];
  let nm =
    (mode === 'att' ? '' : nomPropre(cat) + '/') +
    (doc.archive ? 'Anciennes versions/' : '') +
    nomPropre(doc.nom) +
    (doc.dateDoc ? ' ' + doc.dateDoc : '') +
    ext;
  let k = 2;
  while (pris.has(nm)) nm = nm.replace(/(\.[^.]*)?$/, ' (' + k++ + ')$1');
  pris.add(nm);
  return nm;
}

/** Nom de l'archive à télécharger. */
export function docZipArchive(d: Dossier, mode: ModeZip, aujourdhui: string): string {
  const co = nomPropre(d.cfg.nom || 'societe');
  return (
    (mode === 'att' ? 'Attestations a jour ' : 'Dossier permanent ') +
    co +
    ' ' +
    aujourdhui +
    '.zip'
  );
}

// ───────────── Écran : alertes ─────────────

/** Une ligne de l'encadré « À mettre à jour » : nom en gras, suite, et l'action proposée. */
export type AlerteDocument =
  | { gras: string; texte: string; action: 'Ajouter la nouvelle version'; remplace: string }
  | { gras: ''; texte: string; action: "L'ajouter"; type: string };

export const DOCUMENTS_A_JOUR = 'Tous tes documents sont à jour.';
export const TITRE_ALERTES_DOCUMENTS = 'À mettre à jour';

export const AUCUN_DOCUMENT = {
  titre: 'Aucun document',
  texte:
    'Dépose ton Kbis, tes attestations, ton bail… Ils seront rangés par catégorie et tu seras prévenu avant leur expiration.',
} as const;

/** Les documents expirés ou bientôt expirés, puis les documents essentiels pas encore déposés. */
export function alertesDocuments(d: Dossier, aujourdhui: string): AlerteDocument[] {
  const { A, miss } = docAlerts(d, aujourdhui);
  return [
    ...A.map(({ d: doc, s }): AlerteDocument => ({
      gras: String(doc.nom ?? ''),
      texte: ' : ' + s.t + '. ',
      action: 'Ajouter la nouvelle version',
      remplace: doc.id,
    })),
    ...miss.map((k): AlerteDocument => ({
      gras: '',
      texte: (DOC_T[k]?.l ?? k) + ' : pas encore déposé. ',
      action: "L'ajouter",
      type: k,
    })),
  ];
}

// ───────────── Fiche d'un document ─────────────

/** Comment le formulaire est ouvert : nouvelle version d'un document, modification, ou ajout d'un type donné. */
export interface OuvertureDocument {
  remplace?: string | null;
  modifie?: string | null;
  type?: string | null;
}

/**
 * Conseil affiché sous le type choisi. Quand la date de fin est proposée
 * automatiquement, la phrase le dit.
 */
export function aideDocument(type: string, auto: boolean): string {
  const T = DOC_T[type];
  if (!T) return '';
  return (
    (T.h || '') +
    (T.m && auto
      ? ' Date de fin proposée : ' + T.m + ' mois après la date du document, modifiable.'
      : '')
  );
}

export interface FicheDocument {
  titre: string;
  type: string;
  nom: string;
  dateDoc: string;
  expire: string;
  note: string;
  /** Le fichier est demandé, sauf quand on modifie une fiche. */
  avecFichier: boolean;
  supprimable: boolean;
  aide: string;
  /** Vrai si le nom suit le type tant qu'on ne l'a pas personnalisé (document neuf). */
  nomSuitLeType: boolean;
}

/**
 * La fiche d'un document telle que le formulaire l'ouvre. Un document neuf ou
 * une nouvelle version est daté d'aujourd'hui, avec la date de fin proposée
 * pour son type.
 */
export function ficheDocument(d: Dossier, o: OuvertureDocument, aujourdhui: string): FicheDocument {
  const prev = o.remplace ? d.documents.find((x) => x.id === o.remplace) : undefined;
  const ed = o.modifie ? d.documents.find((x) => x.id === o.modifie) : undefined;
  const base: Partial<DocumentSociete> = ed || prev || {};
  const demande = base.type || o.type || 'kbis';
  // un type qui n'est plus dans la liste s'ouvre sur le premier, comme en v1
  const type = DOC_T[demande] ? demande : 'kbis';
  const dateDoc = ed ? ed.dateDoc || '' : aujourdhui;
  return {
    titre: ed
      ? 'Modifier le document'
      : prev
        ? 'Nouvelle version : ' + String(prev.nom ?? '')
        : 'Ajouter un document',
    type,
    nom: base.nom || DOC_T[type]?.l || '',
    dateDoc,
    expire: ed ? ed.expire || '' : finProposee(type, dateDoc),
    note: ed ? ed.note || '' : '',
    avecFichier: !ed,
    supprimable: !!ed,
    aide: aideDocument(type, !ed),
    nomSuitLeType: !ed && !prev,
  };
}

export interface SaisieDocument {
  type: string;
  nom: string;
  dateDoc: string;
  expire: string;
  note: string;
}

/** Le fichier qui vient d'être envoyé. */
export interface FichierDepose {
  id: string;
  name: string;
  type?: string;
  size: number;
}

export const messagesDocument = {
  sansFichier: 'Choisis un fichier',
  envoi: 'Envoi…',
  envoiImpossible: 'Envoi impossible',
  supprime: 'Document supprimé',
} as const;

/**
 * Enregistre un document. Une modification garde le fichier. Une nouvelle
 * version archive l'ancienne (elle reste consultable) et la relie à la même
 * lignée.
 *
 * @param fichier le fichier envoyé (inutile pour une modification)
 * @param maintenant date et heure de l'ajout (ISO)
 */
export function enregistrerDocument(
  d: Dossier,
  o: OuvertureDocument,
  s: SaisieDocument,
  fichier: FichierDepose | null | undefined,
  maintenant: string,
  aujourdhui: string,
): ResultatSaisie {
  const prev = o.remplace ? d.documents.find((x) => x.id === o.remplace) : undefined;
  const ed = o.modifie ? d.documents.find((x) => x.id === o.modifie) : undefined;
  const b = {
    type: s.type,
    nom: s.nom.trim(),
    dateDoc: s.dateDoc,
    expire: s.expire,
    note: s.note.trim(),
  };
  if (ed) {
    const { id, ...reste } = ed;
    // la v1 n'affiche aucun message après une modification
    return {
      ok: true,
      modifications: [remplacer('documents', id, { ...reste, ...b })],
      message: '',
    };
  }
  if (!fichier) return { ok: false, message: messagesDocument.sansFichier };
  const body: Omit<DocumentSociete, 'id'> = {
    ...b,
    fichier: { id: fichier.id, name: fichier.name, type: fichier.type || '', size: fichier.size },
    ajoute: maintenant,
    archive: false,
  };
  if (!prev) {
    return { ok: true, modifications: [ajouter('documents', body)], message: 'Document ajouté' };
  }
  body.lignee = prev.lignee || prev.id;
  const { id, ...old } = prev;
  return {
    ok: true,
    modifications: [
      remplacer('documents', id, {
        ...old,
        archive: true,
        lignee: body.lignee,
        remplaceLe: aujourdhui,
      }),
      ajouter('documents', body),
    ],
    message: "Nouvelle version enregistrée, l'ancienne est gardée",
  };
}

/** Supprime la fiche d'un document (la v1 ne demande pas de confirmation). */
export const supprimerDocument = (doc: DocumentSociete): ResultatSaisie => ({
  ok: true,
  modifications: [supprimer('documents', doc.id)],
  message: messagesDocument.supprime,
});
