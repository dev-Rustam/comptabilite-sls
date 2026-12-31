/**
 * Notes de frais (nouveau, absent de la v1) : une facture de l'entreprise payée
 * par un salarié, le dirigeant ou un associé, et le virement qui le rembourse.
 *
 * La note est un achat dont l'argent est dû à cette personne, pas au
 * fournisseur. TVA : seules les factures « régulièrement délivrées à
 * l'entreprise par ses fournisseurs » ouvrent droit à déduction
 * (BOI-TVA-DED-40-10-10, § 40, https://bofip.impots.gouv.fr/bofip/1111-PGP.html).
 * Une facture au nom de la personne est donc comptée TTC, sans TVA.
 */
import { etatAchatAvoir } from './avoirs';
import { nomAssocie } from './forme-societe';
import {
  achatSansPaiement,
  motsDuNom,
  noterPaiements,
  paiementsAchat,
  recents,
} from './liens-paiements';
import {
  modifier,
  remplacer,
  supprimer,
  type Modification,
  type ResultatSaisie,
} from './modifications';
import { tvaLue } from './nature-piece';
import { num, r2, type Nombre } from './nombres';
import { ecartPaiements, paye, type EcartPaiements, type PaiementPropose } from './paiements';
import { etiquetteReglement, reglementAchat, supprimerAchat } from './paiements-facture';
import { compteAvance, remboursementFrais } from './personnes';
import { canonAcc, sansVentilation } from './plan-comptable';
import { pieceToAchat } from './rapprochement';
import type { Etiquette } from './social';
import { cleTiers, cmp, eur } from './texte';
import { buyT } from './totaux';
import {
  avecMontants,
  factureAchat,
  messagesTvaAchat,
  recuperationAchat,
  type RecuperationAchat,
} from './tva-achats';
import type { Achat, Dossier, FichierJoint, LigneBanque, Personne, Piece } from './types';
import { proposerCompteAchat, ventilationAchat } from './ventilation';

export const messagesFrais = {
  personne: 'Choisis la personne qui a payé',
  date: 'Indique la date de la dépense',
  montant: 'Tape le montant TTC de la dépense',
  compte: 'Choisis le compte de charge : repas, carburant, fournitures…',
  tva: 'La TVA ne peut pas dépasser le montant TTC',
  fournisseur: 'Indique chez qui la dépense a été faite',
  payee: 'Cette facture est déjà payée par la banque de la société',
  annulee: 'Note de frais annulée : la facture est de nouveau sans paiement',
  pris: 'Un de ces paiements paie déjà autre chose',
  sansTva:
    'Pour récupérer la TVA, la facture doit être au nom de la société. Sinon toute la somme est comptée en dépense, sans TVA.',
} as const;

// ───────────── Les personnes ─────────────

/** Reconnaît une personne d'une note à l'autre. */
export const clePersonne = (p: Personne): string =>
  `${p.genre}:${p.genre === 'salarie' && p.id ? p.id : cleTiers(p.nom)}`;

/** Deux façons d'écrire le même nom, dans un ordre ou dans l'autre. */
export const memeNom = (a: string, b: string): boolean => {
  const mots = (t: string): string => cleTiers(t).split(' ').sort().join(' ');
  return !!mots(a) && mots(a) === mots(b);
};

/** Des personnes à choisir, rangées par rôle. */
export interface GroupePersonnes {
  titre: string;
  personnes: Personne[];
}

/**
 * Les personnes connues de l'entreprise : salariés, dirigeant, associés. Un
 * dirigeant associé n'apparaît qu'une fois, parmi les associés : l'argent qu'il
 * avance va sur son compte courant.
 */
export function personnesEntreprise(d: Dossier): GroupePersonnes[] {
  const associes = (d.fiscal.associes ?? [])
    .filter((a) => a.genre !== 'societe')
    .map((a): Personne => ({ genre: 'associe', id: a.cle ?? '', nom: nomAssocie(a).trim() }))
    .filter((p) => p.nom);
  const [nom = '', titre = ''] = String(d.cfg.dirigeant ?? '')
    .split(',')
    .map((x) => x.trim());
  const dirigeant: Personne[] =
    nom && !associes.some((a) => memeNom(a.nom, nom)) ? [{ genre: 'dirigeant', id: '', nom }] : [];
  const salaries = d.salaries
    .map((s): Personne => ({ genre: 'salarie', id: s.id, nom: String(s.nom ?? '').trim() }))
    .filter((p) => p.nom)
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return [
    { titre: 'Salariés', personnes: salaries },
    { titre: titre || 'Gérant', personnes: dirigeant },
    { titre: associes.length > 1 ? 'Associés' : 'Associé', personnes: associes },
  ].filter((g) => g.personnes.length);
}

/** Le rôle d'une personne, écrit en toutes lettres. */
export const ROLES: Readonly<Record<Personne['genre'], string>> = {
  salarie: 'Salarié',
  associe: 'Associé',
  dirigeant: 'Gérant',
  autre: 'Autre personne',
};

// ───────────── Créer une note ─────────────

/** Ce qui est tapé dans la fenêtre « Note de frais ». */
export interface SaisieNote {
  personne: Personne | null;
  date: string;
  fournisseur: string;
  libelle: string;
  /** Compte de charge, ou vide pour le compte proposé. */
  compte: string;
  /** Sa catégorie, quand le numéro ne suffit pas : carburant ou électricité, voyage ou péage. */
  cat?: string;
  ttc: Nombre;
  /** La TVA écrite sur la facture. */
  tva: Nombre;
  /** TVA à déduire, si elle a été choisie ; sinon ce que la règle permet. */
  deduite?: Nombre | null;
  /** La facture est au nom de la société : sa TVA se récupère, dans la mesure de la règle. */
  auNom: boolean;
  justif?: FichierJoint | null;
}

/** Vrai si le nom, le SIREN ou le numéro de TVA de la société se lit sur le document. */
export function auNomDeLaSociete(d: Dossier, p: Piece): boolean {
  const texte = cleTiers(p.texte);
  if (!texte) return false;
  const serre = texte.replace(/ /g, '');
  const siren = String(d.cfg.siret ?? '')
    .replace(/\D/g, '')
    .slice(0, 9);
  if (siren.length === 9 && serre.includes(siren)) return true;
  const mots = motsDuNom(d.cfg.nom);
  return mots.length > 0 && mots.every((m) => new RegExp(`\\b${m}\\b`).test(texte));
}

/** Le compte reconnu d'après le fournisseur ou la catégorie ; vide si c'est à choisir. */
function compteReconnu(d: Dossier, a: Achat): string {
  const { compte, raison } = proposerCompteAchat(d, a);
  return raison === 'compte habituel' ? '' : compte;
}

const apercuAchat = (p: Piece, aujourdhui: string): Achat => ({
  ...pieceToAchat({ ...p, achatId: undefined }, aujourdhui)?.achat,
  id: 'a' + p.id.slice(0, 18),
});

/**
 * La fenêtre remplie d'après la note ou l'achat déjà enregistré, sinon d'après
 * la facture reçue, sinon vide.
 */
export function noteDepuis(
  d: Dossier,
  p: Piece | null,
  aujourdhui: string,
  note: Achat | null = null,
): SaisieNote {
  const a = note ?? (p?.achatId ? d.achats.find((x) => x.id === p.achatId) : undefined);
  const achat = a ?? (p && apercuAchat(p, aujourdhui));
  if (!achat)
    return {
      personne: null,
      date: aujourdhui,
      fournisseur: '',
      libelle: '',
      compte: '',
      ttc: '',
      tva: '',
      auNom: false,
    };
  const t = buyT(achat);
  const R = recuperationAchat(d.cfg, achat);
  const deja = !!a?.avance;
  return {
    personne: a?.avance ?? p?.depot?.qui ?? null,
    date: achat.date || aujourdhui,
    fournisseur: achat.fournisseur ?? '',
    libelle: a ? (achat.libelle ?? '') : (p?.depot?.motif ?? achat.libelle ?? ''),
    compte: a ? (ventilationAchat(a)[0]?.compte ?? '') : compteReconnu(d, achat),
    ...(achat.cat ? { cat: achat.cat } : {}),
    ttc: (a ? t.paye : r2(num(p?.ttc))) || '',
    // une note comptée sans TVA garde celle lue sur la facture, au cas où elle serait récupérable
    tva: factureAchat(achat).tva || (p ? tvaLue(p) : 0) || '',
    ...(deja && R.deduite !== R.permise ? { deduite: R.deduite } : {}),
    auNom: deja ? R.lue > 0 : !!p && auNomDeLaSociete(d, p),
  };
}

/** Ce qui sera compté pour une note, et ce que la règle dit de sa TVA. */
export interface MontantsNote extends Pick<RecuperationAchat, 'lue' | 'permise' | 'note'> {
  ttc: number;
  ht: number;
  /** La TVA déduite. */
  tva: number;
}

/**
 * Ce qui sera compté : la TVA n'est gardée que si la facture est au nom de la société, et pour la
 * part qui se récupère. La personne est remboursée du montant payé, quelle que soit la TVA.
 */
export function montantsNote(
  d: Dossier,
  s: Pick<
    SaisieNote,
    'fournisseur' | 'libelle' | 'compte' | 'cat' | 'ttc' | 'tva' | 'deduite' | 'auNom'
  >,
): MontantsNote {
  const ttc = r2(num(s.ttc));
  const lue = s.auNom ? r2(num(s.tva)) : 0;
  const { permise, note } = recuperationAchat(d.cfg, {
    id: '',
    type: 'france',
    fournisseur: s.fournisseur,
    libelle: s.libelle,
    ht: r2(ttc - lue),
    tva: lue,
    ...(s.cat ? { cat: s.cat } : {}),
    ...(s.compte ? { ventilation: [{ compte: s.compte, ht: r2(ttc - lue) }] } : {}),
  });
  const tva = !lue || s.deduite == null ? permise : r2(num(s.deduite));
  return { ttc, tva, ht: r2(ttc - tva), lue, permise, note };
}

/**
 * Enregistre une note de frais, à partir d'une facture reçue (`p`), d'une note
 * déjà faite (`a`), ou de rien.
 */
export function enregistrerNote(
  d: Dossier,
  source: { p?: Piece | null; a?: Achat | null },
  s: SaisieNote,
  nouvelId: () => string,
): ResultatSaisie {
  const { p } = source;
  const existant =
    source.a ?? (p?.achatId ? d.achats.find((x) => x.id === p.achatId) : undefined) ?? null;
  const nom = s.personne?.nom.trim() ?? '';
  const ttc = r2(num(s.ttc));
  const lue = s.auNom ? r2(num(s.tva)) : 0;
  const refus = !nom
    ? messagesFrais.personne
    : !s.fournisseur.trim()
      ? messagesFrais.fournisseur
      : !/^\d{4}-\d{2}-\d{2}$/.test(s.date)
        ? messagesFrais.date
        : !(ttc > 0)
          ? messagesFrais.montant
          : lue < 0 || lue > ttc
            ? messagesFrais.tva
            : p?.bankId || (existant && paiementsAchat(d, existant).length)
              ? messagesFrais.payee
              : '';
  if (refus || !s.personne) return { ok: false, message: refus };
  const depart: Partial<Achat> = existant ?? (p ? apercuAchat(p, s.date) : {});
  const { id = nouvelId(), ventilation: _v, tvaFacture: _t, cat: _c, ...reste } = depart;
  const fiche: Omit<Achat, 'id'> = {
    droits: 0,
    base: 0,
    tvaImport: 0,
    produits: [],
    justif: null,
    ...reste,
    type: 'france',
    date: s.date,
    fournisseur: s.fournisseur.trim(),
    libelle: s.libelle.trim(),
    ht: r2(ttc - lue),
    tva: lue,
    ...(s.cat ? { cat: s.cat } : {}),
    ...(s.justif ? { justif: s.justif } : {}),
    avance: { ...s.personne, nom },
  };
  const compte = s.compte || compteReconnu(d, { ...fiche, id });
  if (!compte) return { ok: false, message: messagesFrais.compte };
  const M = montantsNote(d, { ...s, compte });
  if (M.tva < 0 || M.tva > M.lue) return { ok: false, message: messagesTvaAchat.trop };
  const range: Achat = { ...fiche, id };
  const suite = avecMontants(range, M, M.tva);
  const { id: _id, ...note } = { ...suite, ventilation: [{ compte, ht: suite.ht }] };
  return {
    ok: true,
    modifications: [
      remplacer('achats', id, note),
      ...(p ? [modifier('pieces', p.id, { achatId: id, sens: 'achat' })] : []),
    ],
    message: `Note de frais enregistrée · ${eur(M.ttc)} à rembourser à ${nom}`,
  };
}

/** Annule la note : sa facture déposée reste, et attend de nouveau un paiement. */
export function annulerNote(d: Dossier, a: Achat): ResultatSaisie {
  const pieces = d.pieces.filter((p) => p.achatId === a.id);
  if (!pieces.length) return { ...supprimerAchat(d, a), message: 'Note de frais supprimée' };
  return {
    ok: true,
    modifications: [
      supprimer('achats', a.id),
      ...pieces.map((p) => modifier('pieces', p.id, { achatId: '' })),
    ],
    message: messagesFrais.annulee,
  };
}

// ───────────── Ce que l'entreprise doit à chacun ─────────────

/** Une note, et ce qu'il en reste à rembourser. */
export interface LigneNote {
  a: Achat;
  ttc: number;
  reste: number;
  etat: Etiquette;
}

/** Le compte d'une personne : ses notes et ce qui lui a été remboursé. */
export interface CompteFrais extends EcartPaiements {
  cle: string;
  personne: Personne;
  /** « Salarié », « Associé »… */
  role: string;
  /** Le compte comptable où sa dette est suivie. */
  compte: string;
  /** Ses notes, de la plus récente à la plus ancienne. */
  notes: LigneNote[];
  remboursements: LigneBanque[];
  /** Total de ses notes. */
  du: number;
}

const REMBOURSEE: Etiquette = { niveau: 'ok', texte: 'Remboursée' };

/**
 * Le compte de chacun. Un virement peut rembourser plusieurs notes : il est
 * compté sur les plus anciennes d'abord.
 */
export function comptesFrais(d: Dossier): CompteFrais[] {
  const M = new Map<string, { personne: Personne; notes: Achat[]; lignes: LigneBanque[] }>();
  const de = (personne: Personne) => {
    const cle = clePersonne(personne);
    const c = M.get(cle) ?? { personne, notes: [], lignes: [] };
    M.set(cle, c);
    return c;
  };
  for (const a of d.achats) if (a.avance) de(a.avance).notes.push(a);
  for (const b of d.banque) if (b.frais && remboursementFrais(b)) de(b.frais).lignes.push(b);
  return [...M]
    .map(([cle, { personne, notes, lignes }]): CompteFrais => {
      const salarie =
        personne.genre === 'salarie' ? d.salaries.find((s) => s.id === personne.id) : undefined;
      let verse = r2(lignes.reduce((s, b) => s + paye(b), 0));
      const L = [...notes]
        .sort((a, b) => cmp(a.date ?? '', b.date ?? ''))
        .map((a): LigneNote => {
          const ttc = buyT(a).paye;
          const pris = Math.max(0, Math.min(verse, ttc));
          verse = r2(verse - pris);
          const reste = r2(ttc - pris);
          return {
            a,
            ttc,
            reste,
            etat: !reste
              ? REMBOURSEE
              : {
                  niveau: 'alerte',
                  texte: pris ? `Il reste ${eur(reste)}` : 'À rembourser',
                },
          };
        });
      const du = r2(L.reduce((s, n) => s + n.ttc, 0));
      const E = ecartPaiements(du, lignes);
      return {
        cle,
        personne: { ...personne, nom: salarie?.nom?.trim() || personne.nom },
        role: ROLES[personne.genre] ?? ROLES.autre,
        compte: compteAvance(personne),
        notes: L.reverse(),
        remboursements: recents([...lignes]),
        du,
        ...E,
        etiquette: !E.ecart
          ? { niveau: 'ok', texte: 'Tout est remboursé' }
          : E.ecart > 0
            ? { niveau: 'alerte', texte: `À rembourser : ${eur(E.ecart)}` }
            : { niveau: 'alerte', texte: `${eur(-E.ecart)} remboursés en trop` },
      };
    })
    .sort((a, b) => b.ecart - a.ecart || a.personne.nom.localeCompare(b.personne.nom, 'fr'));
}

/** Tout ce que l'entreprise doit encore rembourser. */
export const totalFrais = (L: readonly CompteFrais[]): number =>
  r2(L.reduce((s, c) => s + Math.max(0, c.ecart), 0));

// ───────────── Relier les remboursements ─────────────

/** Les dépenses qui peuvent rembourser cette personne : celles qui ne paient pas déjà autre chose. */
export const remboursementsFraisPossibles = (d: Dossier, cle: string): LigneBanque[] => {
  const pieces = new Set(d.pieces.flatMap((p) => (p.bankId ? [p.bankId] : [])));
  const salaires = new Set(d.paie.flatMap((x) => x.virements ?? []));
  return recents(
    d.banque.filter(
      (b) =>
        num(b.montant) < 0 &&
        !b.justif &&
        !pieces.has(b.id) &&
        !salaires.has(b.id) &&
        (!b.lien || b.lien.type === 'other') &&
        (!b.frais || !remboursementFrais(b) || clePersonne(b.frais) === cle),
    ),
  );
};

/** Les virements proposés : au nom de la personne, du total dû ou du montant d'une note. */
export function proposerRemboursementsFrais(d: Dossier, c: CompteFrais): PaiementPropose[] {
  const possibles = remboursementsFraisPossibles(d, c.cle).filter(
    (b) => !c.remboursements.includes(b),
  );
  const ouvertes = c.notes.filter((n) => n.reste > 0);
  const debut = ouvertes.at(-1)?.a.date;
  const chercher = (du: number, date: string | undefined, raison: string): PaiementPropose[] =>
    du > 0
      ? noterPaiements(possibles, {
          du,
          nom: c.personne.nom,
          date,
          montant: paye,
          raisonNom: 'nom de la personne',
        })
          .filter((x) => !date || String(x.b.date) >= date)
          .map((x) => ({
            ...x,
            raisons: x.raisons.map((r) => (r === 'même montant' ? raison : r)),
          }))
      : [];
  const M = new Map<string, PaiementPropose>();
  for (const x of [
    ...chercher(c.ecart, debut, 'tout ce qui est dû'),
    ...ouvertes.flatMap((n) => chercher(n.reste, n.a.date, 'montant d’une note')),
  ])
    if ((M.get(x.b.id)?.note ?? -1) < x.note) M.set(x.b.id, x);
  return [...M.values()]
    .sort((a, b) => b.note - a.note || cmp(String(b.b.date), String(a.b.date)))
    .slice(0, 12);
}

/** Relie ces virements, et seulement eux, aux notes de cette personne. */
export function relierRemboursementsFrais(
  d: Dossier,
  c: CompteFrais,
  ids: readonly string[],
): ResultatSaisie {
  const possibles = remboursementsFraisPossibles(d, c.cle);
  if (ids.some((id) => !possibles.some((b) => b.id === id)))
    return { ok: false, message: messagesFrais.pris };
  const lien = { type: 'other' as const, id: canonAcc(c.compte) };
  const modifications: Modification[] = [
    ...c.remboursements
      .filter((b) => !ids.includes(b.id))
      .map((b) => modifier('banque', b.id, { lien: null, frais: null, ...sansVentilation(b) })),
    ...possibles
      .filter((b) => ids.includes(b.id) && !c.remboursements.includes(b))
      .map((b) =>
        modifier('banque', b.id, { lien, frais: c.personne, tva: null, ...sansVentilation(b) }),
      ),
  ];
  const { ecart } = ecartPaiements(
    c.du,
    possibles.filter((b) => ids.includes(b.id)),
  );
  return {
    ok: true,
    modifications,
    message: !ids.length
      ? 'Lien retiré'
      : ecart > 0
        ? `Remboursement relié · il reste ${eur(ecart)} à rembourser à ${c.personne.nom}`
        : `Remboursement relié · tout est remboursé à ${c.personne.nom}`,
  };
}

// ───────────── Dans la liste des achats ─────────────

/**
 * Où en est le règlement d'un achat, en une étiquette : payé, note de frais,
 * avoir, facture annulée. `null` si rien n'est encore relié.
 */
export function etatReglementAchat(d: Dossier, a: Achat): Etiquette | null {
  if (a.avoir) return etatAchatAvoir(d, a);
  if (a.avance) return { niveau: 'ok', texte: 'Note de frais · ' + a.avance.nom };
  const e = etiquetteReglement(reglementAchat(d, a));
  return e ?? (achatSansPaiement(d, a) ? { niveau: 'ok', texte: 'Annulée par un avoir' } : null);
}
