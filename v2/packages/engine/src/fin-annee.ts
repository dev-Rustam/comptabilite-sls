/**
 * Immobilisations et écritures de fin d'année : écran, plan d'amortissement
 * et formulaires (`11-immobilisations` et `12-securite-societes` de la v1).
 */
import { frDate } from './dates';
import { entries, type Ecriture } from './ecritures';
import {
  IMMO_CPT,
  amortissable,
  coefDeg,
  immoSituation,
  plan,
  type LignePlan,
  type SituationImmo,
} from './immobilisations';
import { OD_T } from './inventaire';
import { ajouter, remplacer, type Modification, type ResultatSaisie } from './modifications';
import { num, r2, type Nombre } from './nombres';
import { CATS, accLab, canonAcc, pickLab, pickVal } from './plan-comptable';
import { eur, normTxt } from './texte';
import { invT } from './totaux';
import { bankTva, ventilationBanque } from './tva';
import type { Dossier, EcritureInventaire, Facture, Immobilisation, LigneBanque } from './types';

const pluriel = (n: number): string => (n > 1 ? 's' : '');

/** « 5 ans linéaire », « 3 ans dégressif » ou « non amortie ». */
export const dureeImmo = (im: Immobilisation): string =>
  amortissable(im)
    ? String(im.duree) + ' ans ' + (im.mode === 'degressif' ? 'dégressif' : 'linéaire')
    : 'non amortie';

// ───────────── Écran ─────────────

export interface EcranImmos {
  /** Les immobilisations, par date d'achat, avec leur situation dans l'année. */
  lignes: (SituationImmo & {
    /** « cédée le … » si le bien est sorti. */
    cedee: string;
    service: string;
    duree: string;
  })[];
  total: { v: number; d: number; c: number; n: number };
  /** Paiements d'immobilisation dont la TVA n'est pas déduite, faute de facture. */
  sansTva: LigneBanque[];
  alerteTva: string;
  /** Paiements classés en immobilisation qui n'ont pas encore de fiche. */
  sansFiche: LigneBanque[];
  alerteFiches: {
    debut: string;
    /** Les quatre premiers paiements, chacun ouvre la fiche à créer. */
    liens: { bankId: string; texte: string }[];
    fin: string;
  } | null;
}

/** Le tableau des immobilisations de l'année et ce qu'il reste à régler. */
export function ecranImmos(d: Dossier, y: number): EcranImmos {
  const { rows, tot } = immoSituation(d, y);
  const sansFiche = d.banque.filter((b) => {
    const V = ventilationBanque(d, b);
    if (V?.some((l) => /^2[0-3]/.test(l.compte)))
      return num(b.montant) < 0 && !d.immos.some((i) => i.bankId === b.id);
    if (V) return false;
    const cat = b.lien && b.lien.type === 'other' ? CATS[b.lien.id] : undefined;
    return (
      num(b.montant) < 0 &&
      !!cat &&
      /^2[0-3]/.test(cat[1]) &&
      !d.immos.some((i) => i.bankId === b.id)
    );
  });
  const sansTva = d.immos
    .map((im) => (im.bankId ? d.banque.find((b) => b.id === im.bankId) : undefined))
    .filter((b): b is LigneBanque => !!b && num(b.tva) > 0 && !bankTva(d, b));
  return {
    lignes: rows.map((r) => ({
      ...r,
      cedee: r.im.sortie && r.im.sortie.date ? 'cédée le ' + frDate(r.im.sortie.date) : '',
      service: frDate(r.im.dateService || r.im.dateAcq),
      duree: dureeImmo(r.im),
    })),
    total: tot,
    sansTva,
    alerteTva: sansTva.length
      ? `TVA non déduite sur ${sansTva.map((b) => b.libelle).join(', ')} : il manque la facture. Dépose-la dans Justificatifs pour récupérer la TVA (l'immobilisation est sinon comptée TTC).`
      : '',
    sansFiche,
    alerteFiches: sansFiche.length
      ? {
          debut: `${sansFiche.length} paiement${pluriel(sansFiche.length)} classé${pluriel(sansFiche.length)} en immobilisation sans fiche : `,
          liens: sansFiche.slice(0, 4).map((b) => ({
            bankId: b.id,

            texte: frDate(b.date) + ' ' + b.libelle + ' ' + eur(-num(b.montant)),
          })),
          fin: ". Crée la fiche pour calculer l'amortissement.",
        }
      : null,
  };
}

export const AUCUNE_IMMO = {
  titre: 'Aucune immobilisation',
  texte:
    'Ajoute les biens durables achetés (ordinateur, véhicule, machine, agencements) : la dotation aux amortissements est calculée et passée en écriture au 31 décembre.',
} as const;

/** Le plan d'amortissement d'un bien, exercice par exercice. */
export function planImmo(
  im: Immobilisation,
  y: number,
): { titre: string; resume: string; lignes: (LignePlan & { enCours: boolean })[] } {
  return {
    titre: "Plan d'amortissement · " + String(im.libelle ?? ''),
    resume:
      String(im.compte ?? '') +
      ' · ' +
      eur(num(im.valeur)) +
      ' HT · ' +
      (amortissable(im)
        ? String(im.duree) +
          ' ans ' +
          (im.mode === 'degressif'
            ? 'dégressif (coefficient ' + String(coefDeg(num(im.duree))).replace('.', ',') + ')'
            : 'linéaire, prorata à partir du ' + frDate(im.dateService || im.dateAcq))
        : 'non amortie'),
    lignes: plan(im).map((r) => ({ ...r, enCours: r.y === y })),
  };
}

export interface EcranFinAnnee {
  aide: string;
  /** Écritures saisies pour l'année. */
  saisies: { o: EcritureInventaire; libelle: string; type: string; montant: number }[];
  /** « Journal des opérations diverses au 31/12/2026 (et extournes du 01/01) ». */
  titreJournal: string;
  journal: Ecriture[];
  debit: number;
  credit: number;
}

export const aucuneEcritureFinAnnee = (y: number): string =>
  "Aucune écriture de fin d'année pour " + y + '.';

/**
 * Écritures de fin d'année : celles saisies, puis le journal des opérations
 * diverses au 31 décembre (et les extournes du 1er janvier).
 */
export function ecranFinAnnee(d: Dossier, y: number): EcranFinAnnee {
  const E = entries(d, (date) => !!date && (date === y + '-12-31' || date === y + '-01-01')).filter(
    (e) => e.j === 'OD' && /^(DOT|STK|INV|EXT|CES)-/.test(e.p),
  );
  return {
    aide: "Automatiques : dotations aux amortissements, variation de stock de marchandises, extourne au 1er janvier des régularisations de l'an passé. À saisir : dépréciations, provisions, charges à payer, produits à recevoir, charges et produits constatés d'avance, congés payés, créances irrécouvrables. L'impôt sur les sociétés reste une estimation calculée à part.",
    saisies: d.odinv
      .filter((o) => +(o.annee as number) === y)
      .map((o) => {
        const T = OD_T[o.type ?? ''];
        // un type inconnu faisait planter l'écran en v1 : ici son nom est affiché tel quel
        const type = T ? T.l : String(o.type ?? '');
        return { o, libelle: o.libelle || type, type, montant: num(o.montant) };
      }),
    titreJournal:
      `Journal des opérations diverses au 31/12/${y}` +
      (E.some((e) => e.d === y + '-01-01') ? ' (et extournes du 01/01)' : ''),
    journal: E,
    debit: E.reduce((s, e) => s + e.de, 0),
    credit: E.reduce((s, e) => s + e.cr, 0),
  };
}

// ───────────── Fiche d'une immobilisation ─────────────

const AIDE_DUREES =
  "Durées d'usage habituelles : informatique 3 ans, véhicule 4 à 5 ans, matériel 5 à 10 ans, mobilier et agencements 10 ans. L'amortissement linéaire commence à la mise en service, au prorata des jours.";

/** Durée proposée pour un compte d'immobilisation (vide si le bien ne s'amortit pas) et aide affichée. */
export function dureeProposee(compte: string): { duree: string; aide: string } {
  const c = IMMO_CPT.find((z) => z[0] === compte);
  return {
    duree: c && c[2] ? String(c[2]) : '',
    aide: c && !c[2] ? "Ce bien ne s'amortit pas." : AIDE_DUREES,
  };
}

export interface FicheImmo {
  nouveau: boolean;
  titre: string;
  libelle: string;
  compte: string;
  /** Les comptes proposés : numéro et libellé. */
  comptes: (readonly [compte: string, libelle: string])[];
  valeur: string;
  dateAcq: string;
  dateService: string;
  duree: string;
  mode: string;
  horsBanque: boolean;
  tva: string;
  sortieDate: string;
  sortiePrix: string;
  /** Paiement bancaire d'où vient la fiche. */
  bankId: string;
  aide: string;
}

/**
 * La fiche d'une immobilisation telle que le formulaire l'ouvre. Une fiche
 * neuve créée depuis un paiement reprend son libellé, sa date, son montant
 * hors taxe et sa TVA, et le compte de son classement.
 */
export function ficheImmo(
  d: Dossier,
  id: string | null | undefined,
  bankId: string | null | undefined,
  aujourdhui: string,
): FicheImmo {
  const im = d.immos.find((x) => x.id === id);
  const b = bankId ? d.banque.find((x) => x.id === bankId) : undefined;
  const nouveau = !im;
  // opération ventilée : seule sa part en immobilisation fait la fiche
  const part = b ? ventilationBanque(d, b)?.find((l) => /^2[0-3]/.test(l.compte)) : undefined;
  const cat = b && b.lien ? CATS[b.lien.id] : undefined;
  const x: Omit<Immobilisation, 'id'> = im || {
    libelle: b ? b.libelle : '',
    compte: part ? part.compte : cat ? cat[1] : '2183',
    dateAcq: b ? b.date : aujourdhui,
    dateService: b ? b.date : aujourdhui,
    valeur: part ? part.ht : b ? r2(-num(b.montant) - num(b.tva || 0)) : '',
    tva: part ? part.tva : b ? num(b.tva || 0) : '',
    duree: '',
    mode: 'lineaire',
    bankId: bankId || '',
    horsBanque: !b,
  };
  const compte = String(x.compte ?? '');
  const propose = dureeProposee(compte);
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- valeurs simples, comme en v1
  const texte = (v: unknown): string => String(v ?? '');
  const duree = texte(x.duree);
  return {
    nouveau,
    titre: nouveau ? 'Ajouter une immobilisation' : 'Immobilisation',
    libelle: texte(x.libelle),
    compte,
    comptes: IMMO_CPT.some((c) => c[0] === compte)
      ? IMMO_CPT.map((c) => [c[0], c[1]] as const)
      : [
          [compte, accLab(compte) || compte] as const,
          ...IMMO_CPT.map((c) => [c[0], c[1]] as const),
        ],
    valeur: texte(x.valeur),
    dateAcq: texte(x.dateAcq),
    dateService: texte(x.dateService || ''),
    duree: !duree && nouveau ? propose.duree : duree,
    mode: x.mode === 'degressif' ? 'degressif' : 'lineaire',
    horsBanque: !!x.horsBanque,
    tva: texte(x.tva || ''),
    sortieDate: texte(x.sortie ? x.sortie.date : ''),
    sortiePrix: texte(x.sortie ? x.sortie.prix : ''),
    bankId: texte(x.bankId || ''),
    aide: propose.aide,
  };
}

export interface SaisieImmo {
  libelle: string;
  compte: string;
  valeur: Nombre;
  dateAcq: string;
  /** Vide : la date d'achat. */
  dateService: string;
  duree: Nombre;
  mode: string;
  horsBanque: boolean;
  tva: Nombre;
  sortieDate: string;
  sortiePrix: Nombre;
}

/**
 * Enregistre une immobilisation (création ou modification).
 *
 * @param bankId le paiement d'où vient la fiche (celui de `ficheImmo`)
 */
export function enregistrerImmo(
  im: Immobilisation | null | undefined,
  s: SaisieImmo,
  bankId: string,
): ResultatSaisie {
  const body = {
    libelle: s.libelle.trim(),
    compte: s.compte,
    valeur: num(s.valeur),
    dateAcq: s.dateAcq,
    dateService: s.dateService || s.dateAcq,
    duree: num(s.duree),
    mode: s.mode,
    horsBanque: s.horsBanque,
    tva: num(s.tva),
    bankId: bankId || '',
    sortie: s.sortieDate ? { date: s.sortieDate, prix: num(s.sortiePrix) } : null,
  };
  return {
    ok: true,
    modifications: [im ? remplacer('immos', im.id, body) : ajouter('immos', body)],
    message: 'Immobilisation enregistrée',
  };
}

export const messagesFinAnnee = {
  immoSupprimee: 'Immobilisation supprimée',
  ecritureSupprimee: 'Écriture supprimée',
} as const;

// ───────────── Écriture de fin d'année ─────────────

/** Ce que le formulaire montre selon le type d'écriture choisi. */
export function champsEcriture(type: string): {
  aide: string;
  facture: boolean;
  pourcentage: boolean;
  tva: boolean;
  compte: boolean;
  taux: boolean;
  libelleMontant: string;
  /** Compte proposé si rien n'est tapé. */
  compteParDefaut: string;
} {
  const T = OD_T[type];
  return {
    aide: (T && T.aide) || '',
    facture: type === 'depclient' || type === 'irrecouvrable',
    pourcentage: type === 'depclient',
    tva: ['fnp', 'fae', 'irrecouvrable'].includes(type),
    compte: ['fnp', 'fae', 'cca', 'pca', 'provrisque'].includes(type),
    taux: type === 'conges',
    libelleMontant:
      T && T.provision
        ? 'Montant total à la clôture '
        : type === 'conges'
          ? 'Montant brut des congés '
          : 'Montant HT ',
    compteParDefaut: type === 'provrisque' ? '1511 · Provisions pour litiges' : '',
  };
}

export interface FicheEcriture {
  nouveau: boolean;
  titre: string;
  annee: number;
  type: string;
  types: [cle: string, libelle: string][];
  /** Factures clients pas encore payées. */
  factures: { id: string; texte: string }[];
  ref: string;
  pct: string;
  libelle: string;
  montant: string;
  tva: string;
  compte: string;
  taux: string;
}

/** La fiche d'une écriture de fin d'année telle que le formulaire l'ouvre. */
export function ficheEcriture(d: Dossier, id: string | null | undefined, y: number): FicheEcriture {
  const o = d.odinv.find((x) => x.id === id);
  const nouveau = !o;
  const x: Omit<EcritureInventaire, 'id'> = o || {
    type: 'depclient',
    annee: y,
    montant: '',
    tva: '',
    compte: '',
    libelle: '',
    taux: 42,
  };
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- valeurs simples, comme en v1
  const texte = (v: unknown): string => String(v ?? '');
  const factures = d.factures.filter((f) => !f.payee);
  return {
    nouveau,
    titre: nouveau ? "Écriture de fin d'année " + texte(x.annee) : "Écriture de fin d'année",
    annee: +(x.annee as number),
    // un type inconnu s'ouvre sur le premier de la liste, comme en v1
    type: x.type && OD_T[x.type] ? x.type : 'depclient',
    types: Object.entries(OD_T).map(([k, t]) => [k, t.l]),
    factures: factures.map((f) => ({
      id: f.id,

      texte: f.numero + ' · ' + f.client + ' · ' + eur(invT(f).ttc) + ' TTC',
    })),
    ref: factures.some((f) => f.id === x.ref) ? (x.ref as string) : '',
    pct: texte(x.pct || ''),
    libelle: texte(x.libelle),
    montant: texte(x.montant),
    tva: texte(x.tva || ''),
    compte: x.compte ? pickLab(canonAcc(x.compte)) || x.compte : '',
    taux: texte(x.taux || 42),
  };
}

/**
 * Quand on choisit la facture concernée : le montant (la part risquée pour une
 * dépréciation, sinon tout le hors taxe et sa TVA) et un libellé si rien n'est tapé.
 * Rend seulement les champs à changer.
 */
export function reprendreFacture(
  f: Facture | undefined,
  type: string,
  pct: Nombre,
  libelle: string,
): { montant?: string; tva?: string; libelle?: string } {
  if (!f) return {};
  const t = invT(f);
  const out: { montant?: string; tva?: string; libelle?: string } = {};
  if (type === 'depclient') {
    const p = num(pct);
    if (p) out.montant = String(r2((t.ht * p) / 100));
  } else {
    out.montant = String(t.ht);
    out.tva = String(t.tva);
  }

  if (!libelle) out.libelle = f.client + ' · facture ' + f.numero;
  return out;
}

export interface SaisieEcriture {
  type: string;
  /** Facture choisie (vide si aucune). */
  ref: string;
  pct: Nombre;
  libelle: string;
  montant: Nombre;
  tva: Nombre;
  /** Compte tapé ou choisi dans la liste. */
  compte: string;
  taux: Nombre;
}

/**
 * Enregistre une écriture de fin d'année. Pour une créance irrécouvrable déjà
 * dépréciée, la dépréciation est soldée la même année si ce n'est pas déjà fait.
 *
 * @param annee l'année de l'écriture (celle de `ficheEcriture`)
 */
export function enregistrerEcriture(
  d: Dossier,
  o: EcritureInventaire | null | undefined,
  annee: number,
  s: SaisieEcriture,
): ResultatSaisie {
  const t = s.type;
  const fid = s.ref;
  const f = d.factures.find((z) => z.id === fid);
  const cv = pickVal(s.compte);
  const cpt = cv
    ? (CATS[cv.split('|')[1] ?? '']?.[1] ?? '')
    : (s.compte.match(/^\d{3,6}/) || [''])[0];
  const body: Omit<EcritureInventaire, 'id'> = {
    type: t,
    annee: +annee,
    libelle: s.libelle.trim(),
    montant: num(s.montant),
    tva: num(s.tva),
    compte: cpt,
    taux: num(s.taux),
    ref: fid || '',
    pct: num(s.pct),
  };
  const modifications: Modification[] = [];
  if (t === 'depclient') {
    if (!f) return { ok: false, message: 'Choisis la facture' };
    body.cle = 'depclient-' + fid;
    body.ttc = invT(f).ttc;
  }
  if (t === 'depstock') body.cle = 'depstock';
  if (t === 'provrisque') {
    body.cle = 'prov-' + normTxt(body.libelle || 'risque').replace(/\s+/g, '-');
  }
  if (t === 'irrecouvrable' && fid) {
    body.douteuse = d.odinv.some((z) => z.cle === 'depclient-' + fid);
    if (
      body.douteuse &&
      !d.odinv.some((z) => z.cle === 'depclient-' + fid && +(z.annee as number) === +annee)
    ) {
      modifications.push(
        ajouter('odinv', {
          type: 'depclient',
          annee: +annee,
          cle: 'depclient-' + fid,
          montant: 0,
          libelle: 'Solde de la dépréciation ' + (f ? String(f.numero) : ''),
          ref: fid,
        }),
      );
    }
  }
  modifications.push(o ? remplacer('odinv', o.id, body) : ajouter('odinv', body));
  return { ok: true, modifications, message: 'Écriture enregistrée' };
}
