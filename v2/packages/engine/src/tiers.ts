/**
 * Comptes clients et fournisseurs à l'écran : la liste, le total comparé au
 * bilan, le détail de départ et les paiements à mettre au bon nom.
 */
import { ouvYear } from './bilan';
import { annualData } from './comptes-annuels';
import {
  type CompteTiers,
  type SensTiers,
  cleTiers,
  comptesDeLaPeriode,
  numeroTiers,
  soldesDeDepart,
} from './comptes-tiers';
import { noterPaiements } from './liens-paiements';
import { modifier, regler, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { candidates, compteDe, sansVentilation } from './plan-comptable';
import { cmp, eur } from './texte';
import type { Dossier, LigneBanque, SoldeTiers } from './types';

export interface ComptesTiers {
  sens: SensTiers;
  y: number;
  /** Premier exercice suivi. */
  y0: number;
  comptes: CompteTiers[];
  total: { depart: number; facture: number; paye: number; reste: number };
  /** Somme de ce qui est dû, et somme des avances et trop-payés. */
  du: number;
  avances: number;
  /** Vrai si le bilan dit le même total (toujours vrai : c'est un contrôle). */
  commeLeBilan: boolean;
  /** Ce que compte le bilan de départ, et la part qui ne dit pas à qui. */
  departBilan: number;
  departSansDetail: number;
}

export const TEXTES_TIERS: Readonly<
  Record<SensTiers, { titre: string; un: string; du: string; avances: string; aide: string }>
> = {
  clients: {
    titre: 'Comptes clients',
    un: 'client',
    du: 'Tes clients te doivent',
    avances: 'Avances et trop-payés de tes clients',
    aide: 'Ce que chaque client te doit : ce qui restait au début, plus tes factures, moins ce qui est arrivé en banque.',
  },
  fournisseurs: {
    titre: 'Comptes fournisseurs',
    un: 'fournisseur',
    du: 'Tu dois à tes fournisseurs',
    avances: 'Avances et trop-payés à tes fournisseurs',
    aide: 'Ce que tu dois à chaque fournisseur : ce qui restait au début, plus ses factures, moins ce que tu as payé.',
  },
};

/** Les comptes de l'année `y`, avec leur total comparé aux lignes du bilan. */
export function comptesTiers(d: Dossier, sens: SensTiers, y: number): ComptesTiers {
  const y0 = ouvYear(d, y);
  const comptes = y < y0 ? [] : comptesDeLaPeriode(d, sens, y0, y + '-01-01', y + '-12-31');
  const total = { depart: 0, facture: 0, paye: 0, reste: 0 };
  let du = 0;
  let avances = 0;
  for (const c of comptes) {
    for (const k of ['depart', 'facture', 'paye', 'reste'] as const) total[k] = r2(total[k] + c[k]);
    if (c.reste > 0) du = r2(du + c.reste);
    else avances = r2(avances - c.reste);
  }
  const net = netDuBilan(d, sens, y);
  const D = soldesDeDepart(d.ouv, sens);
  return {
    sens,
    y,
    y0,
    comptes,
    total,
    du,
    avances,
    commeLeBilan: net === null ? !comptes.length : Math.abs(net - total.reste) < 0.01,
    departBilan: D.total,
    departSansDetail: D.reste,
  };
}

/** Ce que le bilan compte pour les clients ou les fournisseurs, avances déduites. */
function netDuBilan(d: Dossier, sens: SensTiers, y: number): number | null {
  const B = annualData(d, y);
  if (!B || y < ouvYear(d, y)) return null;
  const { A, P } = B;
  if (sens === 'clients') return r2(A.clients - P.avancesRecues);
  return r2(P.fournisseurs - A.fournDeb - A.avances);
}

// ───────────── Le compte d'un client ou d'un fournisseur ─────────────

export const REMARQUE_SANS_ENCAISSEMENT =
  "Marquée payée, mais aucun encaissement n'est relié en banque : elle reste due ici et dans le bilan.";

/** Les factures marquées payées sans encaissement relié. */
export function payeesSansBanque(d: Dossier): Set<string> {
  const reliees = new Set(
    d.banque.flatMap((b) => (b.lien?.type === 'inv' ? [b.lien.id, ...(b.lien.ids ?? [])] : [])),
  );
  return new Set(d.factures.filter((f) => f.payee && !reliees.has(f.id)).map((f) => f.id));
}

/** Les noms déjà connus, pour proposer celui d'un paiement. */
export function nomsTiers(d: Dossier, sens: SensTiers): string[] {
  const noms =
    sens === 'clients'
      ? [...d.clients.map((c) => c.nom), ...d.factures.map((f) => f.client)]
      : d.achats.map((a) => a.fournisseur);
  const M = new Map<string, string>();
  for (const n of [...soldesDeDepart(d.ouv, sens).connus.map((t) => t.nom), ...noms]) {
    const nom = String(n ?? '').trim();
    if (nom && !M.has(cleTiers(nom))) M.set(cleTiers(nom), nom);
  }
  return [...M.values()].sort((a, b) => a.localeCompare(b, 'fr'));
}

// ───────────── Paiements à mettre au bon nom ─────────────

export interface PaiementTiers {
  b: LigneBanque;
  /** Montant toujours positif. */
  montant: number;
  /** Nom proposé (vide si rien ne ressemble). */
  nom: string;
  raison: string;
}

const RACINE: Readonly<Record<SensTiers, RegExp>> = { clients: /^41/, fournisseurs: /^40/ };

/** Le compte d'une opération classée par catégorie (vide si elle est à classer ou reliée). */
const compteLigne = (b: LigneBanque): string =>
  b.lien?.type === 'other' ? (compteDe(b.lien.id) ?? '471') : '';

const dansLesDates = (b: LigneBanque, y0: number, y: number): boolean =>
  String(b.date) >= y0 + '-01-01' && String(b.date) <= y + '-12-31';

/** Un paiement ventilé se corrige sur sa page, dans Banque. */
const simple = (b: LigneBanque): boolean => (b.ventilation?.length ?? 0) < 2;

/** Les paiements classés en 411 ou 401 sans dire de qui ou à qui. */
export function paiementsSansNom(d: Dossier, sens: SensTiers, y: number): PaiementTiers[] {
  const y0 = ouvYear(d, y);
  const noms = nomsTiers(d, sens);
  return d.banque
    .filter(
      (b) =>
        simple(b) &&
        !b.tiers &&
        dansLesDates(b, y0, y) &&
        compteLigne(b).startsWith(numeroTiers(sens)),
    )
    .sort((a, b) => cmp(String(a.date), String(b.date)))
    .map((b) => {
      const libelle = ` ${cleTiers(b.libelle)} `;
      const nom = noms.find((n) => cleTiers(n).length > 2 && libelle.includes(` ${cleTiers(n)} `));
      return {
        b,
        montant: r2(Math.abs(num(b.montant))),
        nom: nom ?? '',
        raison: nom ? 'même nom' : '',
      };
    });
}

/** Les classements qu'on prend souvent, par erreur, pour le règlement d'une facture d'avant. */
const CLASSEMENTS_TROMPEURS: Readonly<Record<SensTiers, RegExp>> = {
  clients: /^(41|471|70)/,
  fournisseurs: /^(40|471|6)/,
};

/**
 * Les paiements qui ressemblent au règlement d'une facture d'avant le premier
 * exercice : même nom ou même montant que ce qui restait dû au début. Classés en
 * vente ou en charge, ils compteraient deux fois. Rien n'est changé ici : chaque
 * paiement est proposé, puis accepté par l'utilisateur.
 */
export function reglementsDAvant(d: Dossier, sens: SensTiers, y: number): PaiementTiers[] {
  const y0 = ouvYear(d, y);
  const { connus } = soldesDeDepart(d.ouv, sens);
  const signe = sens === 'clients' ? 1 : -1;
  const montant = (b: LigneBanque): number => r2(signe * num(b.montant));
  const regles = new Map<string, number>();
  const libres: LigneBanque[] = [];
  for (const b of d.banque) {
    // un nom vide enregistré : « non, ce n'est pas ça »
    if (!dansLesDates(b, y0, y) || !simple(b) || b.tiers === '') continue;
    const c = compteLigne(b);
    if (b.tiers && RACINE[sens].test(c)) {
      const cle = cleTiers(b.tiers);
      regles.set(cle, r2((regles.get(cle) ?? 0) + montant(b)));
    } else if (montant(b) > 0 && (!b.lien || (c && CLASSEMENTS_TROMPEURS[sens].test(c)))) {
      // une facture d'ici au même montant passe d'abord : Banque la propose déjà
      if (!candidates(d, b).length) libres.push(b);
    }
  }
  const pris = new Set<string>();
  const L: PaiementTiers[] = [];
  for (const t of [...connus].sort((a, b) => b.montant - a.montant)) {
    let du = r2(t.montant - (regles.get(cleTiers(t.nom)) ?? 0));
    if (du <= 0) continue;
    const actif = avecFactures(d, sens, t.nom);
    const P = noterPaiements(
      libres.filter((b) => !pris.has(b.id)),
      { du, nom: t.nom, date: undefined, montant, raisonNom: 'même nom' },
    );
    for (const p of P) {
      const m = montant(p.b);
      const exact = Math.abs(m - du) < 0.011;
      // un montant différent : seulement si ce tiers n'a pas aussi des factures ici
      if (m > du + 0.011 || (!exact && actif)) continue;
      pris.add(p.b.id);
      L.push({ b: p.b, montant: m, nom: t.nom, raison: p.raisons.join(', ') });
      du = r2(du - m);
      if (du <= 0) break;
    }
  }
  return L.sort((a, b) => cmp(String(a.b.date), String(b.b.date)));
}

const avecFactures = (d: Dossier, sens: SensTiers, nom: string): boolean => {
  const cle = cleTiers(nom);
  return sens === 'clients'
    ? d.factures.some((f) => cleTiers(f.client) === cle)
    : d.achats.some((a) => cleTiers(a.fournisseur) === cle);
};

export const messagesTiers = {
  sansNom: 'Tape ou choisis un nom.',
  introuvable: "Cette opération de banque n'existe plus.",
  refuse: 'Noté : ce paiement ne sera plus proposé',
  range: (nom: string): string => `Paiement mis au nom de ${nom}`,
  soldes: 'Soldes de départ enregistrés',
  ligneSansNom: 'Il manque un nom sur une ligne qui a un montant.',
  montantVide: (nom: string): string => `Il manque le montant de ${nom}.`,
  sansTotal: (sens: SensTiers): string =>
    `Ton bilan de départ ne compte rien pour les ${sens} : remplis d'abord cette ligne dans Société › Bilan et liasse.`,
  trop: (somme: number, total: number): string =>
    `Ces lignes font ${eur(somme)}, mais ton bilan de départ compte ${eur(total)}. Corrige une ligne, ou le bilan de départ.`,
} as const;

/** Met un paiement au nom d'un client ou d'un fournisseur, dans le compte 411 ou 401. */
export function mettreAuNom(d: Dossier, sens: SensTiers, id: string, nom: string): ResultatSaisie {
  const b = d.banque.find((x) => x.id === id);
  if (!b) return { ok: false, message: messagesTiers.introuvable };
  const propre = nom.trim();
  if (!propre) return { ok: false, message: messagesTiers.sansNom };
  // le nom tel qu'il est déjà écrit ailleurs : un seul compte par personne
  const connu = nomsTiers(d, sens).find((n) => cleTiers(n) === cleTiers(propre)) ?? propre;
  const garde = compteLigne(b).startsWith(numeroTiers(sens));
  return {
    ok: true,
    modifications: [
      modifier('banque', id, {
        ...(garde ? {} : { lien: { type: 'other', id: numeroTiers(sens) }, ...sansVentilation(b) }),
        tiers: connu,
      }),
    ],
    message: messagesTiers.range(connu),
  };
}

/** « Non » : ce paiement ne règle pas une facture d'avant. Son classement ne change pas. */
export const refuserReglement = (id: string): ResultatSaisie => ({
  ok: true,
  modifications: [modifier('banque', id, { tiers: '' })],
  message: messagesTiers.refuse,
});

// ───────────── Qui devait quoi au départ ─────────────

export interface LigneSolde {
  nom: string;
  montant: string;
}

/** Les lignes à montrer : celles déjà connues, puis une ligne vide. */
export const lignesSoldes = (d: Dossier, sens: SensTiers): LigneSolde[] => [
  ...soldesDeDepart(d.ouv, sens).connus.map((t) => ({
    nom: t.nom,
    montant: t.montant.toFixed(2).replace('.', ','),
  })),
  { nom: '', montant: '' },
];

/** Total des lignes tapées, et ce qui manque pour arriver au bilan de départ. */
export function totalSoldes(
  d: Dossier,
  sens: SensTiers,
  L: readonly LigneSolde[],
): { somme: number; total: number; manque: number } {
  const somme = r2(L.reduce((s, l) => s + num(l.montant), 0));
  const { total } = soldesDeDepart(d.ouv, sens);
  return { somme, total, manque: r2(total - somme) };
}

/** Enregistre ce que devait chaque client, ou ce qui était dû à chaque fournisseur, au départ. */
export function enregistrerSoldes(
  d: Dossier,
  sens: SensTiers,
  L: readonly LigneSolde[],
): ResultatSaisie {
  const numero = numeroTiers(sens);
  const anciens = (d.ouv.tiers ?? []).filter((t) => t.compte === numero);
  const M = new Map<string, SoldeTiers>();
  for (const l of L) {
    const nom = l.nom.trim();
    const montant = r2(num(l.montant));
    if (!nom && !montant) continue;
    if (!nom) return { ok: false, message: messagesTiers.ligneSansNom };
    if (!montant) return { ok: false, message: messagesTiers.montantVide(nom) };
    const cle = cleTiers(nom);
    const deja = M.get(cle);
    if (deja) deja.montant = r2(num(deja.montant) + montant);
    else {
      const code = anciens.find((t) => cleTiers(t.nom) === cle)?.code;
      M.set(cle, { compte: numero, ...(code ? { code } : {}), nom, montant });
    }
  }
  const { somme, total } = totalSoldes(d, sens, L);
  if (M.size && !total) return { ok: false, message: messagesTiers.sansTotal(sens) };
  if (somme > total + 0.005) return { ok: false, message: messagesTiers.trop(somme, total) };
  const tiers = [...(d.ouv.tiers ?? []).filter((t) => t.compte !== numero), ...M.values()];
  return {
    ok: true,
    modifications: [regler('ouverture', { ...d.ouv, tiers })],
    message: messagesTiers.soldes,
  };
}

// ───────────── Pour la page « Bilan et liasse » ─────────────

export interface EtatTiers {
  /** Dû par les clients, et dû aux fournisseurs. */
  clients: number;
  fournisseurs: number;
  /** Ce qu'il reste à faire (vide : rien), et le côté concerné. */
  manque: string;
  sens: SensTiers;
}

/** Où en sont les comptes des clients et des fournisseurs. */
export function etatTiers(d: Dossier, y: number): EtatTiers {
  const C = comptesTiers(d, 'clients', y);
  const F = comptesTiers(d, 'fournisseurs', y);
  const etat = { clients: C.du, fournisseurs: F.du };
  for (const T of [C, F]) {
    const { sens } = T;
    const n = paiementsSansNom(d, sens, y).length + reglementsDAvant(d, sens, y).length;
    if (n) {
      const s = n > 1 ? 's' : '';
      return {
        ...etat,
        sens,
        manque: `${n} paiement${s} de ${sens} à mettre au bon nom.`,
      };
    }
    if (Math.abs(T.departSansDetail) >= 0.01) {
      return {
        ...etat,
        sens,
        manque: `Au départ, ${eur(Math.abs(T.departSansDetail))} de ${sens} sans dire qui : donne le détail.`,
      };
    }
  }
  return { ...etat, manque: '', sens: 'clients' };
}
