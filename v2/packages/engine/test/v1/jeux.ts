/**
 * Jeux d'essai pour comparer la v1 et la v2.
 *
 * Tout est inventé (noms, SIRET, IBAN) et tiré au sort avec une graine fixe :
 * les mêmes données sortent à chaque exécution. Les montants sont choisis pour
 * tomber souvent sur un demi-centime, là où un arrondi différent se verrait.
 */
import {
  CATS,
  type Recuperation,
  addDays,
  calcBulletin,
  compteDe,
  endOfMonth,
  invT,
  num,
  r2,
  recuperation,
  suggest,
} from '../../src';
import type {
  Achat,
  Bulletin,
  Dossier,
  EcritureInventaire,
  Facture,
  Immobilisation,
  Lien,
  LigneBanque,
  Piece,
  Produit,
  Salarie,
} from '../../src';

/** Tirage au sort reproductible (mulberry32). */
export function hasard(graine: number) {
  let a = graine >>> 0;
  const n = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entier = (min: number, max: number): number => min + Math.floor(n() * (max - min + 1));
  const choix = <T>(liste: readonly T[]): T => liste[Math.floor(n() * liste.length)] as T;
  const chance = (p: number): boolean => n() < p;
  /** Montant au centime, ou au demi-centime une fois sur quatre. */
  const montant = (min: number, max: number): number => {
    const centimes = entier(Math.round(min * 100), Math.round(max * 100));
    return chance(0.25) ? (centimes * 10 + 5) / 1000 : centimes / 100;
  };
  const hex = (longueur: number): string =>
    Array.from({ length: longueur }, () => '0123456789abcdef'[Math.floor(n() * 16)]).join('');
  const date = (anneeMin: number, anneeMax: number): string => {
    const y = entier(anneeMin, anneeMax);
    const m = entier(1, 12);
    const j = entier(1, new Date(Date.UTC(y, m, 0)).getUTCDate());
    return `${y}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
  };
  return { n, entier, choix, chance, montant, hex, date };
}

export type Hasard = ReturnType<typeof hasard>;

const CLIENTS = [
  'Atelier Lumen',
  'Boulangerie des Tilleuls',
  'SARL Dupré Travaux',
  'Jardins du Midi SAS',
  'Garage de la Gare',
  'Éts Çaglar & Fils',
  'Société Nord Façades',
  'Menuiserie Hêtre et Chêne',
];
const FOURNISSEURS = [
  'Ningbo Fictive Trading Co',
  'Quincaillerie du Port',
  'Transit Express Fictif',
  'Papeterie Bleue',
  'Emballages du Val',
];
const LIBELLES = [
  'CARTE TOTAL STATION 4412',
  'PRLV URSSAF ILE DE FRANCE',
  'QONTO ABONNEMENT',
  'QONTO FRAIS',
  'AMAZON EU SARL',
  'LEROY MERLIN LILLE',
  'PRLV EDF PRO',
  'ORANGE SA FACTURE',
  'VIR LOYER SCI DES LILAS',
  'HONORAIRES CABINET COMPTA FICTIF',
  'KUEHNE NAGEL FRET',
  'DGFIP IMPOT TVA',
  'RESTAURANT LE ZINC',
  'SNCF INTERNET',
  'AXA ASSURANCE PRO',
  'NORAUTO 0412',
  'SANEF PEAGE',
  'ADOBE CREATIVE',
  'ECHEANCE PRET 00412',
  'MUTUELLE FICTIVE SANTE',
  'GOOGLE ADS',
  'FORMATION OPCO',
  'INFOGREFFE',
  'COTISATION FONCIERE CFE',
  'RETRAIT DAB',
  'VIR SEPA 2026 REF 88412',
  'Été 2026 — règlement divers',
];
const CATEGORIES = [
  'ventes',
  'fourn',
  'marchandises',
  'carbu',
  'peage',
  'deplac',
  'repas',
  'vehic',
  'assur',
  'loyer',
  'energie',
  'telecom',
  'abo',
  'frais',
  'salaire',
  'social',
  'impots',
  'perso',
  'interne',
  'autre',
  '6226',
  '6227',
  '6241',
  '6135',
  '6333',
  '2183',
  '2182',
  '205',
  '164',
  '437',
  '6616',
  '63511',
  'inconnue',
];
const TAUX_TVA = [20, 20, 20, 10, 5.5, 0, undefined, '20', '5,5'] as const;

/**
 * En v1, relier un virement à une facture la marque toujours payée. Une facture
 * payée en partie n'existe qu'en v2 : elle a ses propres tests
 * (`reglements-ventes.spec.ts`), et ne se compare pas à la v1.
 */
function relieesPayees<T extends Pick<Dossier, 'factures' | 'banque'>>(d: T): T {
  for (const { lien, date } of d.banque) {
    if (lien?.type !== 'inv') continue;
    for (const f of d.factures)
      if (!f.payee && (f.id === lien.id || lien.ids?.includes(f.id)))
        Object.assign(f, { payee: true, datePaiement: date });
  }
  return d;
}

/** Options d'un jeu d'essai. */
export interface OptionsJeu {
  /** Années couvertes par les dates. */
  anneeMin?: number;
  anneeMax?: number;
  /** Taille du jeu : 1 = normal. */
  taille?: number;
  /** Garde la TVA qui ne se récupère pas en entier : la v1 la déduisait toute. */
  tvaPerdue?: boolean;
}

/**
 * Le même dossier, où la TVA des billets de train, des nuits d'hôtel et du carburant devient
 * `part(tva, règle)`. La v1 déduisait toute cette TVA ; c'est la seule différence voulue sur la TVA
 * des dépenses, et elle a son propre test (`comptabilite.spec.ts`). Partout ailleurs, ces documents
 * n'ont pas de TVA : la comparaison avec la v1 reste exacte, au centime.
 */
export function tvaDesVoyages<T extends Pick<Dossier, 'banque' | 'pieces'>>(
  d: T,
  part: (tva: number, r: Recuperation) => number = () => 0,
): T {
  /** La catégorie choisie ; à défaut, celle que le nom propose. */
  const regle = (nom: string, choisie: string | undefined): Recuperation => {
    const propose = suggest({ id: '', libelle: nom, montant: -1, lien: null }, [], {});
    const cle = choisie && CATS[choisie] ? choisie : propose?.v.slice(6);
    return recuperation(nom, cle ?? '', false);
  };
  const banque = d.banque.map((b) => ({ ...b }));
  const pieces = d.pieces.map((p) => ({ ...p }));
  const reduire = (x: { tva?: LigneBanque['tva'] }, r: Recuperation): void => {
    if (num(x.tva)) x.tva = part(num(x.tva), r);
  };
  const vues = new Set<string>();
  for (const b of banque) {
    const P = pieces.filter((p) => p.bankId === b.id || p.id === b.justif?.pieceId);
    const nom = [b.libelle, ...P.map((p) => p.fournisseur)].join(' ');
    // dans un compte sans TVA (« Autre », une dette…), c'est encore le nom qui dit ce qui se récupérerait
    const classee = b.lien?.type === 'other' && /^[26]/.test(compteDe(b.lien.id) ?? '');
    const r = regle(nom, classee ? b.lien?.id : P[0]?.categorie);
    if (r.recup === 'oui') continue;
    reduire(b, r);
    for (const p of P.filter((x) => !vues.has(x.id))) reduire(p, r);
    P.forEach((p) => vues.add(p.id));
  }
  for (const p of pieces.filter((x) => !vues.has(x.id)))
    reduire(p, regle(p.fournisseur ?? '', p.categorie));
  return { ...d, banque, pieces };
}

/** Un jeu tel que ses essais le demandent : avec, ou sans, la TVA qui ne se récupère pas. */
const fini = (d: Dossier, options: OptionsJeu): Dossier =>
  options.tvaPerdue ? d : tvaDesVoyages(d);

/** Un dossier complet tiré au sort. */
export function jeu(graine: number, options: OptionsJeu = {}): Dossier {
  const h = hasard(graine);
  const anneeMin = options.anneeMin ?? 2025;
  const anneeMax = options.anneeMax ?? 2027;
  const taille = options.taille ?? 1;
  const nb = (n: number): number => Math.max(1, Math.round(n * taille));
  const date = (): string => h.date(anneeMin, anneeMax);

  const produits: Produit[] = Array.from({ length: nb(5) }, (_, i) => ({
    id: i === 0 ? '7' : h.hex(32),
    nom: 'Produit ' + (i + 1),
    ref: h.chance(0.7) ? 'REF-' + (i + 1) : '',
    prixVente: h.montant(20, 300),
    seuil: h.chance(0.5) ? h.entier(1, 20) : '',
    stockInit: h.chance(0.6) ? h.entier(0, 200) : 0,
    coutInit: h.montant(5, 120),
  }));
  const pid = (): string | null =>
    h.chance(0.55) ? h.choix(produits).id : h.chance(0.1) ? 'produit-supprime' : null;

  const factures: Facture[] = Array.from({ length: nb(45) }, (_, i) => {
    const d = date();
    const client = h.choix(CLIENTS);
    const lignes = Array.from({ length: h.entier(1, 4) }, () => ({
      desc: 'Prestation ' + h.entier(1, 99),
      qte: h.chance(0.2) ? h.montant(0.5, 12) : h.entier(1, 40),
      pu: h.chance(0.3) ? h.entier(1000, 99999) / 1000 : h.montant(1, 900),
      pid: pid(),
    }));
    const payee = h.chance(0.5);
    const f: Facture = {
      id: h.hex(32),
      numero: 'F-' + d.slice(0, 4) + '-' + String(i + 1).padStart(4, '0'),
      client,
      clientSiret: h.chance(0.5) ? '0000000' + h.entier(10, 99) + '00017' : '',
      clientTva: '',
      clientAdr: h.chance(0.5) ? '1 rue Inventée\n59000 Lille' : '',
      date: d,
      echeance: h.chance(0.85) ? h.date(+d.slice(0, 4), +d.slice(0, 4) + 1) : '',
      taux: h.choix(TAUX_TVA),
      lignes,
      payee,
      datePaiement: payee ? d : '',
    };
    if (h.chance(0.15)) {
      // facture importée : les totaux lus priment sur les lignes
      const ht = h.montant(50, 5000);
      const tva = Math.round(ht * 20) / 100;
      f.importee = true;
      f.totaux = h.chance(0.2) ? { ht, tva, ttc: null } : { ht, tva, ttc: ht + tva };
    }
    if (h.chance(0.1)) f.relances = [date()];
    return f;
  });

  const pieces: Piece[] = [];
  const achats: Achat[] = Array.from({ length: nb(30) }, () => {
    const type = h.choix(['import', 'import', 'france', 'france', 'frais', 'autre']);
    const ht = h.montant(20, 8000);
    const a: Achat = {
      id: h.chance(0.2) ? 'a' + 'p' + h.hex(17) : h.hex(32),
      type,
      date: date(),
      fournisseur: h.choix(FOURNISSEURS),
      libelle: h.chance(0.6) ? 'Commande ' + h.entier(100, 999) : '',
      ht,
      tva: type === 'import' ? (h.chance(0.2) ? h.montant(0, 50) : 0) : h.montant(0, ht * 0.2),
      droits: type === 'import' ? h.montant(0, ht * 0.1) : h.chance(0.1) ? h.montant(1, 30) : 0,
      base: type === 'import' || h.chance(0.1) ? h.montant(ht, ht * 1.2) : '',
      tvaImport: type === 'import' || h.chance(0.1) ? h.montant(0, ht * 0.25) : '',
      justif: h.chance(0.6)
        ? { id: h.hex(32), name: 'facture-' + h.entier(1, 999) + '.pdf' }
        : null,
    };
    if (h.chance(0.4)) a.cat = h.choix(CATEGORIES);
    if (h.chance(0.5)) {
      const avecMontant = h.chance(0.5);
      a.produits = Array.from({ length: h.entier(1, 3) }, () => ({
        pid: h.chance(0.9) ? h.choix(produits).id : 'produit-supprime',
        qte: h.chance(0.9) ? h.entier(1, 150) : 0,
        montant: avecMontant ? h.montant(10, 3000) : h.chance(0.2) ? h.montant(10, 300) : '',
      }));
    }
    return a;
  });

  const lien = (positif: boolean): Lien | null => {
    const r = h.n();
    if (r < 0.2) return null;
    if (positif && r < 0.5) {
      const f = h.choix(factures);
      const l: Lien = { type: 'inv', id: h.chance(0.9) ? f.id : 'facture-supprimee' };
      if (h.chance(0.3)) l.ids = [l.id, h.choix(factures).id];
      if (h.chance(0.3)) l.auto = true;
      return l;
    }
    if (!positif && r < 0.4) {
      return { type: 'buy', id: h.chance(0.9) ? h.choix(achats).id : 'achat-supprime' };
    }
    const id = positif && h.chance(0.5) ? 'ventes' : h.choix(CATEGORIES);
    return id === 'inconnue'
      ? { type: 'other', id, lab: 'Ancienne catégorie' }
      : { type: 'other', id };
  };
  const banque: LigneBanque[] = Array.from({ length: nb(160) }, (_, i) => {
    const positif = h.chance(0.3);
    const m = h.montant(1, positif ? 9000 : 3000);
    const b: LigneBanque = {
      id: (h.chance(0.5) ? 'b' : 'q') + h.hex(h.chance(0.5) ? 16 : 32),
      date: date(),
      libelle: positif && h.chance(0.6) ? 'VIR SEPA ' + h.choix(CLIENTS) : h.choix(LIBELLES),
      montant: positif ? m : -m,
      lien: lien(positif),
    };
    if (i % 23 === 0) b.montant = 0;
    if (i % 29 === 0) b.montant = String(b.montant).replace('.', ',');
    if (!positif && h.chance(0.35)) {
      b.tva = h.chance(0.8) ? Math.round((m / 6) * 100) / 100 : h.montant(0, m);
      if (h.chance(0.7)) b.justif = { id: h.hex(32), name: 'justif-' + i + '.pdf' };
    }
    return b;
  });

  for (let i = 0; i < nb(70); i++) {
    const b = h.choix(banque);
    const m = Math.abs(Number(String(b.montant).replace(',', '.')) || 0);
    const relie = h.chance(0.65);
    const p: Piece = {
      id: h.chance(0.5) ? 'p' + h.hex(14) : 'pq' + h.hex(16),
      fileId: h.hex(32),
      name: 'piece-' + i + '.pdf',
      status: h.choix(['lue', 'lue', 'a_lire', 'a_saisir']),
      // la v2 traite les avoirs autrement que la v1 : ils ont leur test dans comptabilite.spec.ts
      sens: h.choix(['achat', 'achat', 'achat', 'vente', 'autre', undefined]),
      fournisseur: h.choix(FOURNISSEURS),
      date: h.chance(0.9) ? date() : '',
      ttc: m,
      tva: h.chance(0.15)
        ? ''
        : h.chance(0.7)
          ? Math.round((m / 6) * 100) / 100
          : h.chance(0.5)
            ? h.montant(0, m * 0.2)
            : h.montant(0, m),
      bankId: relie ? b.id : null,
    };
    if (h.chance(0.12)) p.achatId = h.choix(achats).id;
    if (relie && h.chance(0.3)) b.justif = { id: p.fileId ?? '', name: p.name, pieceId: p.id };
    if (!relie && h.chance(0.15)) h.choix(achats).pieceId = p.id;
    pieces.push(p);
  }
  // un paiement dont le justificatif est désigné seulement par la ligne bancaire
  const orphelin = banque.find((b) => Number(b.montant) < 0 && !b.justif);
  if (orphelin && pieces[0]) orphelin.justif = { id: 'x', name: 'x.pdf', pieceId: pieces[0].id };

  const salaries: Salarie[] = [
    {
      id: h.hex(32),
      nom: 'Camille Fictif',
      statut: 'noncadre',
      salaireBase: 1867.06,
      heures: 151.67,
    },
    {
      id: h.hex(32),
      nom: 'Sacha Inventé',
      statut: 'cadre',
      salaireBase: 4200,
      heures: 151.67,
      pas: 7.5,
    },
  ];
  const paie: Bulletin[] = Array.from({ length: nb(26) }, () => {
    const s = h.choix(salaries);
    const brut = h.montant(300, 6000);
    const cotSalariales = Math.round(brut * 22) / 100;
    const pas = h.chance(0.4) ? h.montant(0, 300) : 0;
    const d = date();
    const x: Bulletin = {
      id: h.hex(32),
      mois: d.slice(0, 7),
      salarie: h.chance(0.9) ? s.nom : '',
      salId: s.id,
      brut,
      net: Math.round((brut - cotSalariales - pas) * 100) / 100,
      pas,
      cotSal: h.choix<Bulletin['cotSal']>(['', null, cotSalariales, cotSalariales + 1.005]),
      cotPat: h.montant(0, brut * 0.45),
    };
    if (h.chance(0.1)) delete x.cotSal;
    return x;
  });

  const comptesImmo = [
    '2183',
    '2182',
    '2154',
    '2155',
    '2181',
    '2184',
    '2135',
    '205',
    '207',
    '211',
    '213',
    '275',
    '2188',
  ];
  const immos: Immobilisation[] = Array.from({ length: nb(10) }, (_, i) => {
    const dateAcq = h.date(anneeMin - 4, anneeMax);
    const im: Immobilisation = {
      id: h.hex(32),
      libelle: h.chance(0.9) ? 'Bien ' + (i + 1) : '',
      compte: h.choix(comptesImmo),
      valeur: h.montant(300, 40000),
      dateAcq,
      dateService: h.chance(0.5)
        ? dateAcq
        : h.chance(0.5)
          ? h.date(+dateAcq.slice(0, 4), +dateAcq.slice(0, 4) + 1)
          : '',
      duree: h.choix([0, 1, 2, 3, 3, 4, 5, 5, 6, 7, 10, 25, '5']),
      mode: h.choix(['lineaire', 'lineaire', 'degressif']),
      horsBanque: h.chance(0.5),
      tva: h.chance(0.5) ? h.montant(0, 4000) : 0,
      bankId: '',
      sortie: null,
    };
    if (h.chance(0.3)) {
      im.sortie = {
        date: h.date(+dateAcq.slice(0, 4), anneeMax),
        prix: h.chance(0.6) ? h.montant(0, 9000) : 0,
      };
    }
    return im;
  });

  const typesOd = [
    'depclient',
    'depstock',
    'provrisque',
    'fnp',
    'fae',
    'cca',
    'pca',
    'conges',
    'irrecouvrable',
    'inconnu',
  ];
  const odinv: EcritureInventaire[] = Array.from({ length: nb(16) }, () => {
    const type = h.choix(typesOd);
    const o: EcritureInventaire = {
      id: h.hex(32),
      type,
      annee: h.chance(0.9) ? h.entier(anneeMin, anneeMax) : String(h.entier(anneeMin, anneeMax)),
      libelle: h.chance(0.7) ? 'Écriture ' + h.entier(1, 99) : '',
      montant: h.montant(0, 5000),
      tva: h.chance(0.5) ? h.montant(0, 900) : 0,
      compte: h.chance(0.4) ? h.choix(['6226', '616', '707', '6132', '1518']) : '',
      taux: h.chance(0.5) ? h.choix([42, 45, 0, 38.5]) : '',
      ref: '',
      pct: 0,
    };
    if (type === 'depclient') {
      const f = h.choix(factures);
      o.cle = 'depclient-' + (h.chance(0.5) ? f.id : factures[0]?.id);
      if (h.chance(0.8)) o.ttc = h.montant(10, 6000);
    }
    if (type === 'depstock') o.cle = 'depstock';
    if (type === 'provrisque') o.cle = 'prov-' + h.choix(['litige', 'garantie']);
    if (type === 'irrecouvrable') o.douteuse = h.chance(0.5);
    return o;
  });

  return fini(
    relieesPayees({
      factures,
      achats,
      banque,
      clients: CLIENTS.slice(0, 5).map((nom) => ({ id: h.hex(32), nom, email: '', tel: '' })),
      devis: Array.from({ length: nb(6) }, (_, i) => ({
        id: h.hex(32),
        numero: 'D-2026-' + String(i + 1).padStart(4, '0'),
        client: h.choix(CLIENTS),
        date: date(),
        validite: date(),
        taux: h.choix(TAUX_TVA),
        lignes: [{ desc: 'Devis', qte: h.entier(1, 9), pu: h.montant(10, 900), pid: pid() }],
        statut: h.choix(['envoye', 'accepte', 'refuse', 'facture']),
      })),
      paie,
      produits,
      pieces,
      salaries,
      documents: [],
      immos,
      odinv,
      cfg: {
        nom: 'Société Fictive ' + graine,
        forme: 'SAS',
        siret: '00000000' + String(graine % 10) + '00017',
        iban: 'FR7600000000000000000000000',
        isReduit: h.choix(['oui', 'non', undefined]),
        isPlafond: h.choix([42500, '', undefined, 38120, '50 000']),
        soldeBanque: h.choix(['', null, 12500.5, '8 412,37', 0]),
        soldeDate: h.chance(0.8) ? h.date(anneeMin, anneeMax - 1) : '',
        next: h.entier(1, 60),
        delai: h.choix([30, 45, 0, undefined]),
        pref: 'F',
      },
      taux: h.chance(0.5)
        ? {}
        : { effectif: h.choix([1, 12, 25, 60]), at: h.choix([1.5, 2.2, 4.01]) },
      ouv: {},
      soc: {},
      fiscal: {},
      modeles: {},
      banqueBis: [],
      situation: {},
    }),
    options,
  );
}

/** Texte de présentation inventé, assez long pour tenir sur plusieurs lignes. */
const PRESENTATION =
  "Société inventée pour les essais : négoce de matériel de protection incendie auprès d'installateurs, " +
  "avec un entrepôt, deux commerciaux et un service après-vente. Aucun de ces éléments n'est réel. ".repeat(
    3,
  );

/**
 * Un dossier complet avec, en plus de `jeu`, tout ce qu'utilisent le bilan,
 * les comptes annuels, le social et les documents : bilan d'ouverture, fiche
 * de société remplie, salariés détaillés, documents et organismes sociaux.
 */
export function jeuComplet(graine: number, options: OptionsJeu = {}): Dossier {
  const d = jeu(graine, options);
  const h = hasard(graine * 7919 + 13);
  const anneeMin = options.anneeMin ?? 2025;
  const anneeMax = options.anneeMax ?? 2027;

  // bilan d'ouverture : absent, complet, partiel ou avec l'année en texte
  const variante = graine % 4;
  if (variante > 0) {
    d.ouv = {
      capital: h.choix([1000, 10000, '5 000', 37000.5]),
      reserveLegale: h.choix([0, 100, '', 1000]),
      reserves: h.chance(0.5) ? h.montant(0, 20000) : '',
      ran: h.choix([0, -3500.25, 12000, '']),
      immoBrut: h.montant(0, 60000),
      immoAmort: h.montant(0, 20000),
      immoFin: h.chance(0.5) ? h.montant(0, 3000) : 0,
      banque: h.choix([h.montant(0, 40000), -1250.4, '']),
      clients: h.montant(0, 30000),
      autresCreances: h.chance(0.5) ? h.montant(0, 5000) : '',
      emprunts: h.chance(0.6) ? h.montant(0, 50000) : 0,
      fournisseurs: h.montant(0, 25000),
      cca: h.chance(0.5) ? h.montant(0, 15000) : '',
      autresDettes: h.chance(0.5) ? h.montant(0, 8000) : 0,
    };
    if (variante === 1) d.ouv.annee = anneeMin;
    if (variante === 2) d.ouv.annee = String(anneeMin + 1);
    if (variante === 3 && h.chance(0.5)) d.ouv.annee = '';
  }

  Object.assign(d.cfg, {
    forme: h.choix(['SAS', 'SARL au capital de 1 000 €', 'sasu', '', 'Association', 'EURL']),
    adr: h.chance(0.8) ? h.entier(1, 99) + ' rue des Essais' : '',
    ville: h.chance(0.8) ? '00000 Villefictive' : '',
    rcs: h.chance(0.6) ? 'Villefictive' : '',
    naf: h.choix(['46.69B', '43.22B', '4120a', '42.11Z', '62.01Z', '']),
    idcc: h.choix([undefined, [], ['0573'], ['1596', '2609'], ['9999']]),
    dirigeant: h.chance(0.7) ? 'Dominique Exemple, Président' : '',
    creation: h.chance(0.7) ? h.date(2010, 2024) : '',
    presentation: h.chance(0.7) ? PRESENTATION : '',
    demande: h.chance(0.6)
      ? 'Ligne de crédit de 50 000 € pour financer le stock (demande inventée)'
      : '',
    convention: '',
    tvai: 'FR00000000000',
    mail: 'contact@exemple.invalid',
  });

  const visite = (): NonNullable<Salarie['visites']>[number] => {
    const date = h.date(anneeMin - 3, anneeMax);
    return {
      k: h.hex(8),
      date,
      type: h.choix([
        "Visite d'information et de prévention",
        'Visite de reprise',
        'Visite de mi-carrière',
        'Visite à la demande',
        "Examen d'aptitude",
      ]),
      avis: h.choix(['Apte', '', 'Apte avec aménagement']),
      prochaine: h.chance(0.5) ? h.date(anneeMin, anneeMax + 3) : '',
    };
  };
  const NOMS = [
    'Alex Essai',
    'Charlie Modèle',
    'Morgan Test',
    'Claude Exemple',
    'Dany Démo',
    'Lou Factice',
  ];
  NOMS.forEach((nom, i) => {
    const entree = h.chance(0.9) ? h.date(anneeMin - 6, anneeMax) : '';
    const s: Salarie = {
      id: h.hex(32),
      nom,
      emploi: h.choix(['Magasinier', 'Commercial', 'Technicien', '']),
      classification: h.choix(['Niveau II', 'Niveau IV échelon 2', '']),
      entree,
      contrat: h.choix(['CDI', 'CDD', 'CDI à temps partiel', '']),
      statut: h.choix(['noncadre', 'cadre', undefined]),
      sexe: h.choix(['Homme', 'Femme', '']),
      naissance: h.chance(0.8) ? h.date(1962, 2004) : '',
      nationalite: h.choix(['Française', 'Belge', '']),
      titreType: h.chance(0.2) ? 'Carte de séjour' : '',
      titreNum: h.chance(0.2) ? 'X' + h.entier(100000, 999999) : '',
      suivi: h.choix(['vip', 'vipa', 'sir', undefined, 'autre']),
      secu: '1 00 00 00 000 ' + String(100 + i) + ' 00',
      salaireBase: h.montant(1800, 5200),
      heures: h.choix([151.67, 104, '', undefined]),
      pas: h.choix([0, 3.5, '', undefined]),
      prevSalPct: h.chance(0.3) ? 0.5 : 0,
      prevPatPct: h.chance(0.3) ? 1.2 : 0,
      prevSal: h.chance(0.2) ? 12 : 0,
      prevPat: h.chance(0.2) ? 18 : 0,
      visites: Array.from({ length: h.entier(0, 3) }, visite),
      carte: h.chance(0.7)
        ? {
            numero: h.chance(0.7) ? 'BTP' + h.entier(1000, 9999) : '',
            demande: h.chance(0.5) ? h.date(anneeMin, anneeMax) : '',
            recue: h.chance(0.5) ? h.date(anneeMin, anneeMax) : '',
            expiration: h.chance(0.7) ? h.date(anneeMin, anneeMax + 2) : '',
            desactivee: h.chance(0.3),
          }
        : null,
    };
    if (h.chance(0.35) && entree) s.sortie = h.date(+entree.slice(0, 4), anneeMax);
    d.salaries.push(s);
  });

  // justificatifs : texte lu, montants et numéros, pour le rapprochement avec la banque
  const MOTS = [
    'matériel',
    'fournitures',
    'abonnement',
    'location',
    'péage',
    'carburant',
    'hébergement',
    'téléphonie',
    'assurance',
    'entretien',
  ];
  d.pieces.forEach((p) => {
    const b = d.banque.find((x) => x.id === p.bankId) ?? h.choix(d.banque);
    if (h.chance(0.8)) {
      p.texte = [
        h.choix(MOTS),
        h.choix(MOTS),
        h.chance(0.6) ? String(b.libelle).toLowerCase() : '',
        'total ttc',
        String(p.fournisseur ?? '').toLowerCase(),
      ].join(' ');
    }
    if (h.chance(0.7)) p.montants = [num(p.ttc), h.montant(1, 500), Math.abs(num(b.montant))];
    if (h.chance(0.5)) p.numero = 'FA-' + h.entier(100, 130);
    p.ajoute = h.date(anneeMin, anneeMax);
    if (h.chance(0.3)) p.date = b.date;
    if (h.chance(0.4))
      p.categorie = h.choix(['fournitures', 'marchandises', 'honoraires', '6226', '']);
    if (h.chance(0.4)) p.description = 'Description inventée';
    if (h.chance(0.5)) p.par = h.choix(['lecture du PDF', 'IA (Claude)', 'toi']);
    if (h.chance(0.5)) p.fiable = h.chance(0.5);
    if (p.status === 'a_saisir') {
      p.err = h.choix(['Montant non trouvé : tape-le', '']);
      if (h.chance(0.5)) {
        p.ttcGuess = p.ttc;
        p.ttc = null;
      }
    }
  });
  // des justificatifs qui attendent leur paiement : même montant ou TVA cohérente, date proche
  d.banque
    .filter((b) => num(b.montant) < 0 && !b.justif)
    .slice(0, 25)
    .forEach((b, i) => {
      const m = -num(b.montant);
      const jour = String(b.date);
      d.pieces.push({
        id: 'p' + h.hex(14),
        fileId: h.hex(32),
        name: 'attente-' + i + '.pdf',
        status: 'lue',
        sens: 'achat',
        fournisseur: h.choix([
          '',
          'Document 12',
          String(b.libelle).slice(0, 12),
          'Fournisseur Inventé',
        ]),
        date: h.choix([
          jour,
          addDays(jour, -3),
          addDays(jour, -30),
          addDays(jour, 9),
          addDays(jour, 5),
          '',
        ]),
        ttc: h.choix([m, m, r2(m + 0.01), r2(m * 2), null]),
        tva: h.choix([r2(m / 6), r2(m / 11), 0, '']),
        montants: h.chance(0.5) ? [m, 12.34] : [],
        texte: h.chance(0.7) ? String(b.libelle).toLowerCase() + ' ' + h.choix(MOTS) : null,
        ajoute: jour,
        bankId: null,
      });
    });

  // bulletins créés par le logiciel : ils gardent le détail des cotisations
  // (le calcul lui-même est comparé à la v1 dans paie.spec.ts)
  d.salaries.slice(0, 5).forEach((s) => {
    for (let k = 0; k < 4; k++) {
      const mois = h.date(anneeMin, anneeMax).slice(0, 7);
      const variables = {
        mois,
        hs25: h.chance(0.3) ? h.entier(1, 12) : 0,
        hs50: h.chance(0.2) ? h.entier(1, 6) : 0,
        prime: h.chance(0.4) ? h.montant(50, 900) : 0,
        absence: h.chance(0.2) ? h.montant(20, 300) : 0,
        datePaie: endOfMonth(mois),
      };
      const B = calcBulletin(s, variables, d.taux);
      const { lignes, ...reste } = B;
      d.paie.push({
        id: h.hex(32),
        mois,
        salarie: s.nom,
        salId: s.id,
        brut: B.brut,
        net: B.net,
        pas: B.pas,
        cotSal: B.cotSal,
        cotPat: B.cotPat,
        genere: true,
        datePaie: variables.datePaie,
        variables,
        // les anciens bulletins rangeaient les lignes sous `L`
        detail: h.chance(0.25) ? { ...reste, L: lignes } : B,
      });
    }
  });

  const TYPES_DOC = [
    'kbis',
    'statuts',
    'urssaf',
    'rcpro',
    'decennale',
    'bail',
    'duerp',
    'rib',
    'divers',
    'inconnu',
    'fiscale',
  ];
  for (let i = 0; i < 14; i++) {
    const type = h.choix(TYPES_DOC);
    const id = h.hex(32);
    const doc: Dossier['documents'][number] = {
      id,
      type,
      nom: h.choix(['Document ', 'Élément ', 'attestation ']) + (i + 1),
      dateDoc: h.chance(0.85) ? h.date(anneeMin, anneeMax) : '',
      // autour du 15 juin 2026 : expiré, bientôt expiré, valable, ou sans date
      expire: h.choix([
        '',
        '2026-05-01',
        '2026-06-14',
        '2026-06-15',
        '2026-07-01',
        '2026-07-15',
        '2026-07-16',
        '2027-03-31',
      ]),
      note: h.chance(0.3) ? 'Note inventée' : '',
      fichier: {
        id: h.hex(32),
        name: h.choix(['scan.pdf', 'Photo du document.JPEG', 'sans-extension', 'tableau.xlsx']),
      },
      archive: false,
    };
    d.documents.push(doc);
    if (h.chance(0.35)) {
      // une ou deux anciennes versions gardées
      for (let k = 0; k < h.entier(1, 2); k++) {
        d.documents.push({
          ...doc,
          id: h.hex(32),
          dateDoc: h.date(anneeMin - 2, anneeMin),
          archive: true,
          lignee: id,
          remplaceLe: h.date(anneeMin, anneeMax),
          fichier: { id: h.hex(32), name: 'ancien.pdf' },
        });
      }
    }
  }

  d.soc = h.chance(0.3)
    ? {}
    : {
        retraite: h.chance(0.5) ? 'Caisse Exemple Retraite' : '',
        retraiteNum: 'R-000',
        prevoyance: h.chance(0.5) ? 'Prévoyance Exemple' : '',
        mutuelle: 'Mutuelle Exemple',
        sante: 'Service de santé au travail inventé',
        santeTel: '00 00 00 00 00',
        btp: h.choix(['oui', 'non', '']),
      };
  return fini(d, options);
}

/** Le même dossier après un passage en JSON : ce que la v1 et la v2 reçoivent toutes les deux. */
export const copieJson = <T>(valeur: T): T => JSON.parse(JSON.stringify(valeur)) as T;

/**
 * Un dossier dont la banque contient les encaissements des factures de vente,
 * sous toutes leurs formes : virement du montant exact (ou à l'arrondi près),
 * acomptes, un virement pour plusieurs factures, et de faux amis (hors délai,
 * déjà reliés, autre client).
 */
export function jeuVentes(graine: number, options: OptionsJeu = {}): Dossier {
  const d = jeu(graine, options);
  const h = hasard(graine * 104729 + 7);
  const mot = (client: string | undefined): string =>
    String(client ?? '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const recu = (
    f: Facture,
    montant: number,
    jours: number,
    lien?: Lien,
    libelle?: string,
  ): LigneBanque => {
    const b: LigneBanque = {
      id: 'b' + h.hex(16),
      date: addDays(String(f.date), jours),
      libelle:
        libelle ??
        (h.chance(0.75) ? 'VIR SEPA ' + mot(f.client) : 'VIR RECU ' + h.entier(1000, 9999)),
      montant,
    };
    if (lien) b.lien = lien;
    return b;
  };
  const lienAuHasard = (): Lien | undefined =>
    h.choix([
      undefined,
      undefined,
      undefined,
      { type: 'other', id: 'ventes' },
      { type: 'other', id: 'autre' },
      { type: 'other', id: 'fournitures' },
    ]);
  const delai = (): number =>
    h.choix([0, 1, 5, 12, 30, 45, 90, -3, -30, -119, -120, -121, 179, 180, 181, 200]);
  const nouvelles: LigneBanque[] = [];
  const abimee = d.factures[d.factures.length - 1];
  for (const f of d.factures) {
    const t = invT(f).ttc;
    if (!(t > 0)) continue;
    const r = h.n();
    if (r < 0.3) {
      // un virement du montant de la facture, parfois à quelques centimes près
      const ecart = h.choix([
        0,
        0,
        0,
        0.01,
        -0.01,
        0.02,
        r2(t * 0.002),
        r2(t * 0.002 + 0.01),
        1,
        1.01,
      ]);
      nouvelles.push(recu(f, r2(t + ecart), delai(), lienAuHasard()));
      // parfois un second virement identique, plus ou moins proche
      if (h.chance(0.25)) nouvelles.push(recu(f, t, delai(), lienAuHasard()));
    } else if (r < 0.45 && t > 10) {
      // acomptes : 2 à 5 virements dont la somme fait la facture
      const n = h.entier(2, 5);
      let reste = Math.round(t * 100);
      for (let i = 0; i < n; i++) {
        const part =
          i === n - 1 ? reste : Math.max(1, Math.floor((reste * h.entier(20, 60)) / 100));
        reste -= part;
        nouvelles.push(
          recu(
            f,
            part / 100,
            h.entier(-20, 60),
            lienAuHasard(),
            h.chance(0.9) ? 'VIR ACOMPTE ' + mot(f.client) : undefined,
          ),
        );
      }
      // et de faux acomptes du même client
      if (h.chance(0.5))
        nouvelles.push(recu(f, h.montant(1, 50), 3, undefined, 'VIR ' + mot(f.client)));
    }
  }
  // un virement pour plusieurs factures du même client
  const parClient = new Map<string, Facture[]>();
  d.factures.forEach((f) => {
    if (!(invT(f).ttc > 0)) return;
    const liste = parClient.get(String(f.client)) ?? [];
    liste.push(f);
    parClient.set(String(f.client), liste);
  });
  for (const liste of parClient.values()) {
    for (let k = 0; k < 2; k++) {
      const n = h.entier(2, 6);
      const debut = h.entier(0, Math.max(0, liste.length - n));
      const groupe = liste.slice(debut, debut + n);
      const premier = groupe[0];
      if (groupe.length < 2 || !premier) continue;
      const somme = r2(groupe.reduce((acc, f) => acc + invT(f).ttc, 0));
      nouvelles.push(
        recu(premier, somme, h.entier(0, 40), lienAuHasard(), 'VIR GROUPE ' + mot(premier.client)),
      );
    }
  }
  // cas d'école, avec des clients qui n'ont rien d'autre : acomptes, puis virement groupé
  // (montants énormes : aucun virement tiré au hasard ne peut leur ressembler)
  const annee = options.anneeMin ?? 2025;
  const facture = (numero: string, client: string, date: string, pu: number): Facture => ({
    id: h.hex(32),
    numero,
    client,
    date,
    taux: 20,
    lignes: [{ desc: 'Travaux', qte: 1, pu }],
    payee: false,
  });
  const chantier = facture('F-ACOMPTES', 'Maçonnerie Bertin SARL', annee + '-03-10', 1000000);
  d.factures.push(chantier);
  nouvelles.push(recu(chantier, 400000, -5, undefined, 'VIR ACOMPTE MACONNERIE BERTIN'));
  nouvelles.push(recu(chantier, 500000, 20, { type: 'other', id: 'ventes' }, 'VIR BERTIN SOLDE 1'));
  nouvelles.push(recu(chantier, 300000, 45, undefined, 'VIR MACONNERIE BERTIN SOLDE 2'));
  const groupees = [
    facture('F-GROUPE-1', 'Verrerie du Soleil', annee + '-05-02', 2000000),
    facture('F-GROUPE-2', 'Verrerie du Soleil', annee + '-05-09', 2750250.5),
    facture('F-GROUPE-3', 'Verrerie du Soleil', annee + '-05-20', 800000),
  ];
  d.factures.push(...groupees);
  nouvelles.push(
    recu(
      groupees[0] as Facture,
      r2((2000000 + 2750250.5 + 800000) * 1.2),
      30,
      undefined,
      'VIR SEPA VERRERIE DU SOLEIL',
    ),
  );

  // quelques factures déjà reliées à la main
  d.factures.slice(0, 4).forEach((f, i) => {
    const lien: Lien = { type: 'inv', id: f.id };
    if (i % 2) lien.ids = [f.id, d.factures[10]?.id ?? f.id];
    nouvelles.push(recu(f, invT(f).ttc || 10, 2, lien));
  });
  // mêlées aux autres lignes de la banque
  for (const b of nouvelles) d.banque.splice(h.entier(0, d.banque.length), 0, b);
  // des dates illisibles ne doivent rien casser
  if (abimee && graine % 3 === 0) abimee.date = '';
  return fini(relieesPayees(d), options);
}
