/**
 * L'onglet Situation : la comptabilité complète, faite seulement avec Banque bis (v2).
 *
 * « Comptabilité bis » sort les mêmes documents que Comptabilité. Pour cela, Banque bis est
 * transformée en un dossier ordinaire (`dossierSituation`) : le bilan, la liasse, le FEC et les autres
 * passent ensuite par les mêmes calculs, sans copie des règles.
 */
import { journalBis, lireBis, memoireBis, partBis, semblables, empreinteBis } from './banque-bis';
import { type OperationLue, idImport } from './banque-import';
import { inQ } from './dates';
import { REFUS_DROITS, toucheSituation } from './droits';
import { type Ecriture, ecrituresDe } from './ecritures';
import {
  type Collection,
  type Modification,
  type Reglage,
  modifier,
  regler,
  remplacer,
} from './modifications';
import { num, r2, type Nombre } from './nombres';
import { accLab, canonAcc } from './plan-comptable';
import { cmp } from './texte';
import { compteVente, tvaBis, ventilerBanque } from './tva';
import { recuperation } from './tva-proposee';
import {
  type Achat,
  type Dossier,
  type Facture,
  type LigneBanque,
  type LigneBis,
  type MarqueBis,
  type PartBis,
  dossierVide,
} from './types';

// ───────────── Qui ouvre l'onglet ─────────────

/**
 * Ce que le super administrateur ouvre à un comptable, pour tous ses dossiers : `plus` (les onglets
 * habituels et la Situation) ou `seule` (la Situation et la page Société, rien d'autre). Vide : fermé.
 */
export const MODES_SITUATION = ['plus', 'seule'] as const;
export type ModeSituation = (typeof MODES_SITUATION)[number];

export const TEXTES_SITUATION: Readonly<
  Record<ModeSituation | 'fermee', { nom: string; texte: string }>
> = {
  fermee: { nom: 'Fermée', texte: 'Il ne voit pas l’onglet Situation.' },
  plus: {
    nom: 'Situation en plus',
    texte: 'Il garde tous ses onglets, et l’onglet Situation s’ajoute.',
  },
  seule: {
    nom: 'Situation seule',
    texte:
      'Il ne voit que Situation (Banque bis et Comptabilité bis) et la page Société : pour un comptable qui travaille sur papier.',
  },
};

export const REFUS_SITUATION_SEULE =
  'Ton accès est réglé sur « Situation seule » : cette partie du logiciel n’est pas ouverte pour toi.';

const LISTES_SEULE: ReadonlySet<Collection> = new Set(['banqueBis', 'immos', 'odinv', 'documents']);
const REGLAGES_SEULE: ReadonlySet<Reglage> = new Set([
  'situation',
  'societe',
  'ouverture',
  'fiscal',
  'social',
]);

/** Le refus d'une modification selon le mode de la Situation, ou `null` si elle est permise. */
export function refusSituation(mode: ModeSituation | null, m: Modification): string | null {
  if (mode === 'plus') return null;
  if (!mode) return toucheSituation(m) ? REFUS_DROITS.situation : null;
  const permise =
    m.op === 'regler' ? REGLAGES_SEULE.has(m.reglage) : LISTES_SEULE.has(m.collection);
  return permise ? null : REFUS_SITUATION_SEULE;
}

/**
 * Le dossier tel qu'un comptable le lit. Situation fermée : sans Banque bis. Situation seule :
 * Banque bis, la société et ce qui entre dans son bilan ; ni les factures, ni la banque.
 */
export function dossierPourMode(d: Dossier, mode: ModeSituation | null): Dossier {
  if (mode === 'plus') return d;
  if (!mode) return { ...d, banqueBis: [], situation: {} };
  return {
    ...dossierVide(),
    banqueBis: d.banqueBis,
    situation: d.situation,
    cfg: d.cfg,
    taux: d.taux,
    ouv: d.ouv,
    soc: d.soc,
    fiscal: d.fiscal,
    immos: d.immos,
    odinv: d.odinv,
    documents: d.documents,
    paie: d.paie,
    salaries: d.salaries,
    // du reste, seulement ce qui sert à compter le stock
    produits: d.produits,
    factures: d.factures.flatMap(({ id, date, lignes }) => {
      const L = (lignes ?? []).filter((l) => l.pid != null);
      return L.length ? [{ id, date, lignes: L.map((l) => ({ ...l, desc: '' })) }] : [];
    }),
    achats: d.achats.flatMap(({ id, type, date, ht, tva, droits, produits }) =>
      produits?.length ? [{ id, type, date, ht, tva, droits, produits }] : [],
    ),
  };
}

// ───────────── Le dossier de la situation ─────────────

/** Ce que le journal met dans la colonne « Justificatif ». */
const pieceDe = (l: LigneBis): string =>
  l.justif?.name || (l.papierManquant ? 'MANQUANT' : 'Dossier papier');

const total = (V: readonly PartBis[], k: 'ht' | 'tva'): number =>
  r2(V.reduce((s, v) => s + v[k], 0));

/** Une vente lue dans Banque bis, pour le tableau « Ventes ». */
function venteBis(b: LigneBanque, numero: string, V: readonly PartBis[]): Facture[] {
  const L = V.filter((v) => /^70/.test(v.compte));
  if (!L.length) return [];
  const s = num(b.montant) < 0 ? -1 : 1;
  const ht = r2(s * total(L, 'ht'));
  const tva = r2(s * total(L, 'tva'));
  return [
    {
      id: b.id,
      numero,
      client: b.libelle,
      date: b.date,
      datePaiement: b.date,
      payee: true,
      importee: true,
      totaux: { ht, tva, ttc: r2(ht + tva) },
    },
  ];
}

/** Un achat lu dans Banque bis, pour le tableau « Achats ». */
function achatBis(b: LigneBanque, piece: string, V: readonly PartBis[]): Achat[] {
  const L = V.filter((v) => /^(2|60|61|62|65)/.test(v.compte));
  if (!L.length) return [];
  const s = num(b.montant) < 0 ? 1 : -1;
  return [
    {
      id: b.id,
      type: 'france',
      date: b.date,
      fournisseur: b.libelle,
      libelle: [...new Set(L.map((v) => v.libelle || accLab(v.compte)))].join(', '),
      ht: r2(s * total(L, 'ht')),
      tva: r2(s * total(L, 'tva')),
      ...(piece === 'MANQUANT' ? {} : { justif: { id: '', name: piece } }),
    },
  ];
}

/** Le stock compté à la main, par date de fin d'année. */
const stocksComptes = (d: Dossier): Record<string, number> =>
  Object.fromEntries(
    (d.situation.stocks ?? []).flatMap((s) =>
      num(s.annee) && s.montant != null ? [[`${num(s.annee)}-12-31`, r2(num(s.montant))]] : [],
    ),
  );

/**
 * Le dossier dont se servent les documents de « Comptabilité bis ». Ses opérations de banque sont les
 * lignes de Banque bis, avec leur répartition (validée, sinon proposée). Les factures et les achats du
 * dossier n'y sont pas : leurs paiements y sont déjà, ils compteraient deux fois. Le reste (société,
 * bilan de départ, immobilisations, paie, stock, fin d'année) est celui du dossier.
 */
export function dossierSituation(d: Dossier): Dossier {
  if (d.bis) return d;
  const M = memoireBis(d);
  const lignes: Record<string, MarqueBis['lignes'][string]> = {};
  const banque: LigneBanque[] = [];
  const ventes: Facture[] = [];
  const achats: Achat[] = [];
  const actives = d.banqueBis
    .filter((l) => !l.retiree && l.date && num(l.montant))
    .sort((a, b) => cmp(a.date ?? '', b.date ?? '') || cmp(a.numero ?? '', b.numero ?? ''));
  for (const l of actives) {
    const { parts, etat } = lireBis(l, M);
    const V = parts.map(partBis);
    const piece = pieceDe(l);
    // l'identifiant de Banque est gardé : une fiche d'immobilisation retrouve son paiement
    const id = l.banqueId || l.id;
    const b: LigneBanque = {
      id,
      date: l.date,
      libelle: l.libelle,
      montant: num(l.montant),
      lien: etat === 'inconnu' ? null : { type: 'other', id: canonAcc(V[0]?.compte ?? '471') },
      ventilation: V.map((v) => ({
        compte: v.compte,
        ...(v.libelle ? { libelle: v.libelle } : {}),
        ht: v.ht,
        tva: v.tva,
      })),
      // la TVA compte sans document joint : la facture est dans le dossier papier
      justif: { id: l.justif?.id ?? '', name: piece },
    };
    const numero = l.numero ?? '';
    lignes[id] = { numero, caisse: journalBis(l) === 'caisse', piece, etat, V };
    banque.push(b);
    ventes.push(...venteBis(b, numero, V));
    achats.push(...achatBis(b, piece, V));
  }
  return {
    ...d,
    factures: [],
    achats: [],
    pieces: [],
    devis: [],
    banque,
    bis: { lignes, ventes, achats, origine: d, stocks: stocksComptes(d) },
  };
}

/** Les écritures d'une ligne de Banque bis telle qu'elle est tapée, avant de l'enregistrer. */
export const apercuBis = (d: Dossier, l: LigneBis): Ecriture[] =>
  ecrituresDe(dossierSituation({ ...d, banqueBis: [l] }), 'banque', l.banqueId || l.id);

/** Le nom d'un document de la Situation. Celui du FEC est imposé par l'administration : il ne change pas. */
export const nomSituation = (nom: string): string =>
  /^\d{9}FEC\d{8}\.txt$/.test(nom) ? nom : 'situation-' + nom;

// ───────────── La TVA de la période, taux par taux ─────────────

export interface TvaSituation {
  /** Les ventes, un taux par ligne, du plus fort au plus faible. */
  ventes: { taux: number; ht: number; tva: number }[];
  collectee: number;
  /** TVA déduite sur les immobilisations, puis sur le reste. */
  immobilisations: number;
  autres: number;
  /** Achats dont la TVA est autoliquidée : leur montant, et la TVA à la fois due et déduite. */
  baseAuto: number;
  auto: number;
  /** Positif : à payer. Négatif : crédit. */
  net: number;
}

/** La TVA d'un trimestre, ou de l'année (`q` = 0), dans un dossier de situation. */
export function tvaSituation(d: Dossier, y: number, q: number): TvaSituation {
  const o = { collectee: 0, immobilisations: 0, autres: 0, baseAuto: 0, auto: 0 };
  const taux = new Map<number, { ht: number; tva: number }>();
  const bis = d.bis;
  for (const b of bis ? d.banque.filter((x) => inQ(x.date, y, q)) : []) {
    const t = tvaBis(bis as MarqueBis, b);
    o.collectee = r2(o.collectee + t.coll);
    o.immobilisations = r2(o.immobilisations + t.immo);
    o.autres = r2(o.autres + t.ded - t.immo);
    o.baseAuto = r2(o.baseAuto + t.base);
    o.auto = r2(o.auto + t.auto);
    const s = num(b.montant) < 0 ? -1 : 1;
    for (const v of bis?.lignes[b.id]?.V ?? []) {
      if (!compteVente(v.compte) || (!v.tva && !/^70/.test(v.compte))) continue;
      const x = taux.get(v.taux) ?? { ht: 0, tva: 0 };
      taux.set(v.taux, { ht: r2(x.ht + s * v.ht), tva: r2(x.tva + s * v.tva) });
    }
  }
  return {
    ventes: [...taux].map(([t, x]) => ({ taux: t, ...x })).sort((a, b) => b.taux - a.taux),
    ...o,
    net: r2(o.collectee - o.immobilisations - o.autres),
  };
}

// ───────────── Le stock compté à la main ─────────────

/** Le stock tapé pour une fin d'année, ou `null`. */
export const stockCompte = (d: Dossier, annee: number): number | null =>
  stocksComptes(d)[`${annee}-12-31`] ?? null;

/** Enregistre le stock compté à une fin d'année ; `null` : celui des produits du dossier. */
export function enregistrerStockCompte(
  d: Dossier,
  annee: number,
  montant: Nombre | null,
): Modification[] {
  const autres = (d.situation.stocks ?? []).filter((s) => num(s.annee) !== annee);
  const stocks = montant === null ? autres : [...autres, { annee, montant: r2(num(montant)) }];
  return [
    regler('situation', {
      ...d.situation,
      stocks: stocks.sort((a, b) => num(a.annee) - num(b.annee)),
    }),
  ];
}

// ───────────── Passer au dossier complet ─────────────

/** Ce que « Passer au dossier complet » fait dans Banque. */
export interface PassageBanque {
  modifications: Modification[];
  /** Opérations ajoutées à Banque. */
  ajoutees: number;
  /** Opérations rangées dans leur compte, parmi celles ajoutées ou déjà là. */
  classees: number;
  /** Opérations laissées « à classer » : pas validées, ou à un taux que Banque ne prend pas. */
  aClasser: number;
  /** Lignes de caisse : Banque n'a pas de caisse, elles restent ici. */
  caisse: number;
}

/**
 * Copie Banque bis dans Banque, pour un client qui passe aux justificatifs scannés. Une opération déjà
 * classée dans Banque n'est jamais changée, et Banque bis reste telle quelle.
 */
export function versBanque(d: Dossier): PassageBanque {
  const M = memoireBis(d);
  const R: PassageBanque = { modifications: [], ajoutees: 0, classees: 0, aClasser: 0, caisse: 0 };
  const parId = new Map(d.banque.map((b) => [b.id, b]));
  const reprises = new Set(d.banqueBis.map((l) => l.banqueId));
  const libres = semblables(d.banque.filter((b) => !reprises.has(b.id)));
  const rangs = new Map<string, number>();
  const ids = new Set(parId.keys());

  /** Le compte et la répartition à mettre dans Banque ; rien s'il faut y passer à la main. */
  const classer = (l: LigneBis, b: LigneBanque): object | null => {
    if (!l.validee) return null;
    const { parts } = lireBis(l, M);
    const L = parts
      .map(partBis)
      .map(({ compte, libelle, ht, tva }) => ({ compte, libelle, ht, tva }));
    const r = ventilerBanque(d, b, L);
    const premiere = r.ok ? r.modifications[0] : undefined;
    if (premiere?.op !== 'modifier') return null;
    // une TVA refusée ici, que Banque ne peut pas deviner, reste refusée quand la facture arrive
    const [p] = parts;
    const refusee =
      parts.length === 1 &&
      p?.recup === 'non' &&
      recuperation(l.libelle ?? '', canonAcc(p.compte), M.utilitaires).recup === 'oui';
    return refusee ? { ...premiere.donnees, ventilation: L } : premiere.donnees;
  };

  const lignes = d.banqueBis
    .filter((l) => !l.retiree && l.date && num(l.montant))
    .sort((a, b) => cmp(a.date ?? '', b.date ?? '') || cmp(a.numero ?? '', b.numero ?? ''));
  for (const l of lignes) {
    if (journalBis(l) === 'caisse') {
      R.caisse++;
      continue;
    }
    const la = l.banqueId ? parId.get(l.banqueId) : libres.get(empreinteBis(l))?.shift();
    if (la && la.id !== l.banqueId)
      R.modifications.push(modifier('banqueBis', l.id, { banqueId: la.id }));
    if (la?.lien) continue;
    const joint = l.justif?.id && !la?.justif ? { justif: l.justif } : {};
    if (la) {
      const classement = classer(l, { ...la, ...joint });
      if (classement) R.classees++;
      else R.aClasser++;
      if (classement || 'justif' in joint)
        R.modifications.push(modifier('banque', la.id, { ...classement, ...joint }));
      continue;
    }
    // le même identifiant que si l'opération venait d'un relevé : l'importer plus tard ne la double pas
    const o: OperationLue = {
      date: l.date ?? '',
      libelle: l.libelle ?? '',
      montant: r2(num(l.montant)),
    };
    const suivant = (): string => {
      const rang = (rangs.get(empreinteBis(o)) ?? 0) + 1;
      rangs.set(empreinteBis(o), rang);
      return idImport(o, rang);
    };
    let id = suivant();
    while (ids.has(id)) id = suivant();
    ids.add(id);
    const classement = classer(l, { id, ...o, lien: null, ...joint });
    R.ajoutees++;
    if (classement) R.classees++;
    else R.aClasser++;
    R.modifications.push(
      remplacer('banque', id, { ...o, lien: null, ...classement, ...joint }),
      modifier('banqueBis', l.id, { banqueId: id }),
    );
  }
  return R;
}
