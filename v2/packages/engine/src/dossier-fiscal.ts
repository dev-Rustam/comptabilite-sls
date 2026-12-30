/**
 * Page « Bilan et liasse » de Société : ce que la liasse demande et que la
 * comptabilité ne donne pas toute seule (capital, parts, associés, date de
 * clôture, bilan de départ), ce qui est déjà rempli, d'où ça vient, et ce qui
 * manque encore.
 *
 * Les cases citées sont celles du formulaire n° 2033-SD (millésime 2026, cerfa
 * 15948*08, https://www.impots.gouv.fr/formulaire/2033-sd/liasse-bicsi-regime-rsi-tableaux-ndeg-2033-sd-2033-g-sd).
 */
import {
  type SaisieApports,
  alerteBienAncien,
  apportsDe,
  argentAttendu,
  associesAvecCle,
  capitalConnu,
  modificationsBiens,
  ouvertureAvecCapital,
  ouvertureNouvelle,
  phraseNouvelle,
  refusBiens,
  refusNouvelle,
  refusRetrait,
  suivreAssocies,
  versementsCapital,
} from './apports';
import { bilanData, ouvYear } from './bilan';
import { MOIS, frDate, inYear, pad } from './dates';
import {
  type ChampDepart,
  type PropositionDepart,
  type ReponseLue,
  CHAMPS_DEPART,
  biensAuDepart,
  libelleDepart,
  ouvertureDepuisDepart,
  resteNouvelle,
} from './depart';
import { type FichierDepose, enregistrerDocument, finProposee } from './documents';
import { formeEtCapital, nomAssocie, sansAssocies } from './forme-societe';
import { type QuestionFiscale, questionsFiscales, reponseEnClair } from './liasse-questions';
import { avecReponses, lignesReponse } from './liasse-reponses';
import { type Modification, type ResultatSaisie, regler } from './modifications';
import { num, r2 } from './nombres';
import type { LectureStatuts } from './statuts';
import { stockValue } from './stock';
import { eur, normTxt } from './texte';
import { etatTiers } from './tiers';
import type {
  Associe,
  ConfigFiscale,
  Dossier,
  Ouverture,
  SoldeTiers,
  SourceFiscale,
} from './types';

// ───────────── Forme et capital ─────────────

const FORMAT_CAPITAL = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const nombreSimple = (n: number): string =>
  FORMAT_CAPITAL.format(r2(n)).replace(/[\u202f\u00a0]/g, ' ');

/** La mention des factures : « SAS au capital de 5 000 € ». */
export function mentionForme(forme: string, capital: number): string {
  const f = formeEtCapital(forme).forme;
  return f && capital > 0 ? `${f} au capital de ${nombreSimple(capital)} €` : f;
}

/** Un bilan de départ a été commencé : un montant au moins est rempli. */
const departCommence = (O: Readonly<Ouverture>): boolean => CHAMPS_DEPART.some((k) => num(O[k]));

/**
 * Le capital se tape une seule fois : il est dans la mention « … au capital de
 * … » des factures, et dans le bilan de départ. Tant que le bilan de départ
 * n'est pas commencé, il n'y est pas mis : seul, il ferait un bilan bancal.
 */
function modificationsCapital(d: Dossier, forme: string, capital: number | null): Modification[] {
  const M: Modification[] = [];
  // sans capital donné, celui qui est déjà connu est gardé
  const mention = mentionForme(forme, capital ?? capitalConnu(d));
  if (mention !== (d.cfg.forme ?? '')) M.push(regler('societe', { ...d.cfg, forme: mention }));
  if (capital && departCommence(d.ouv) && num(d.ouv.capital) !== capital) {
    M.push(regler('ouverture', ouvertureAvecCapital(d, capital)));
  }
  return M;
}

/** La fiche de la société enregistrée avec un autre capital : le bilan de départ suit. */
export function capitalDeLaFiche(d: Dossier, forme: string): Modification[] {
  const { capital } = formeEtCapital(forme);
  return capital &&
    capital !== formeEtCapital(d.cfg.forme ?? '').capital &&
    num(d.ouv.capital) &&
    num(d.ouv.capital) !== capital
    ? [regler('ouverture', ouvertureAvecCapital(d, capital))]
    : [];
}

/** Le bilan de départ corrigé avec un autre capital : la mention des factures suit. */
export function mentionDuBilan(d: Dossier, capital: number): Modification[] {
  const { forme, capital: ecrit } = formeEtCapital(d.cfg.forme ?? '');
  return ecrit !== null && capital > 0 && ecrit !== capital && num(d.ouv.capital) !== capital
    ? [regler('societe', { ...d.cfg, forme: mentionForme(forme, capital) })]
    : [];
}

// ───────────── Clôture ─────────────

/** « 12-31 » → « 31 décembre ». */
export function clotureLisible(mmjj: string | undefined): string {
  const m = (mmjj ?? '').match(/^(\d{2})-(\d{2})$/);
  if (!m) return '';
  const j = Number(m[2]);
  return `${j === 1 ? '1er' : j} ${MOIS[Number(m[1]) - 1] ?? ''}`;
}

/** Les jours de clôture proposés : le 31 décembre d'abord, puis chaque fin de mois. */
export const CLOTURES: readonly (readonly [valeur: string, libelle: string])[] = [
  12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
].map((m) => {
  const v = pad(m) + '-' + pad(new Date(Date.UTC(2023, m, 0)).getUTCDate());
  return [v, clotureLisible(v)] as const;
});

// ───────────── Associés ─────────────

export const CHAMPS_ASSOCIE = [
  'genre',
  'titre',
  'nom',
  'prenom',
  'nomUsage',
  'naissance',
  'naissanceDep',
  'naissanceCommune',
  'naissancePays',
  'forme',
  'siren',
  'parts',
  'apportArgent',
  'apportStock',
  'numero',
  'voie',
  'cp',
  'commune',
  'pays',
] as const;

export type SaisieAssocie = Record<(typeof CHAMPS_ASSOCIE)[number], string>;

/** Ce que la fenêtre d'un associé montre (vide pour un nouveau). */
export function ficheAssocie(a: Associe | undefined): SaisieAssocie {
  const s = {} as SaisieAssocie;
  for (const k of CHAMPS_ASSOCIE) s[k] = String(a?.[k] ?? '');
  for (const k of ['apportArgent', 'apportStock'] as const) s[k] = s[k].replace('.', ',');
  s.genre ||= 'personne';
  if (!a) {
    s.titre = 'M';
    s.pays = 'France';
    s.naissancePays = 'France';
  }
  return s;
}

/** Part du capital détenue, en % (deux décimales), ou `null` si le total est inconnu. */
export const pourcentage = (a: Associe, total: number): number | null =>
  total > 0 ? r2((num(a.parts) / total) * 100) : null;

/**
 * Ce qui manque à un associé pour le tableau 2033-F. L'identité complète n'est
 * demandée que pour ceux qui ont au moins 10 % du capital (article 38 de
 * l'annexe III au CGI, repris dans la notice n° 2033-NOT-SD 2026).
 */
export function manqueAssocie(a: Associe, total: number): string[] {
  const M: string[] = [];
  const vide = (k: keyof Associe): boolean => !String(a[k] ?? '').trim();
  if (vide('nom')) M.push('nom');
  if (num(a.parts) <= 0) M.push('nombre de parts');
  const p = pourcentage(a, total);
  if (p !== null && p < 10) return M;
  if (a.genre === 'societe') {
    if (vide('forme')) M.push('forme juridique');
    // une société étrangère n'a pas de SIREN
    if (vide('siren') && /^(|france)$/.test(normTxt(a.pays))) M.push('SIREN');
  } else {
    if (vide('prenom')) M.push('prénom');
    if (vide('naissance')) M.push('date de naissance');
    if (vide('naissanceCommune')) M.push('ville de naissance');
  }
  if (vide('voie') || vide('commune')) M.push('adresse');
  return M;
}

export const messagesAssocie = {
  sansNom: "Tape le nom de l'associé.",
  sansParts: 'Tape le nombre de parts ou d’actions (un nombre entier).',
  siren: 'Un SIREN a 9 chiffres.',
  naissance: 'La date de naissance est dans le futur.',
  apport: 'Un apport ne peut pas être négatif.',
  supprime: 'Associé retiré',
} as const;

const sommeParts = (L: readonly Associe[]): number => L.reduce((s, a) => s + num(a.parts), 0);

const avecSource = (
  F: ConfigFiscale,
  cles: readonly (keyof NonNullable<ConfigFiscale['sources']>)[],
  source: SourceFiscale,
): ConfigFiscale => ({
  ...F,
  sources: { ...F.sources, ...Object.fromEntries(cles.map((k) => [k, source])) },
});

/**
 * Enregistre un associé (nouveau si `rang` est `null`) et ce qu'il a apporté.
 *
 * @param apports les biens durables apportés ; sans eux, ceux déjà enregistrés sont gardés
 */
export function enregistrerAssocie(
  d: Dossier,
  rang: number | null,
  s: SaisieAssocie,
  aujourdhui: string,
  apports: SaisieApports = { biens: [], retires: [] },
): ResultatSaisie {
  const societe = s.genre === 'societe';
  const a: Record<string, unknown> = { genre: societe ? 'societe' : 'personne' };
  const pour = (k: keyof SaisieAssocie): boolean =>
    societe ? !/^(titre|prenom|nomUsage|naissance)/.test(k) : k !== 'forme' && k !== 'siren';
  for (const k of CHAMPS_ASSOCIE) {
    const v = s[k].trim();
    if (!/^(genre|parts|apport)/.test(k) && v && pour(k)) a[k] = v;
  }
  if (!a.nom) return { ok: false, message: messagesAssocie.sansNom };
  const parts = num(s.parts);
  if (!(parts > 0) || !Number.isInteger(parts)) {
    return { ok: false, message: messagesAssocie.sansParts };
  }
  a.parts = parts;
  if (typeof a.siren === 'string') {
    a.siren = a.siren.replace(/\D/g, '');
    if ((a.siren as string).length !== 9) return { ok: false, message: messagesAssocie.siren };
  }
  if (typeof a.naissance === 'string' && a.naissance > aujourdhui) {
    return { ok: false, message: messagesAssocie.naissance };
  }
  for (const k of ['apportArgent', 'apportStock'] as const) {
    if (!s[k].trim()) continue;
    const v = r2(num(s[k]));
    if (v < 0) return { ok: false, message: messagesAssocie.apport };
    a[k] = v;
  }
  // chacun a sa clé, pour lui rattacher ses biens même si la liste change
  const L = associesAvecCle({
    ...d,
    fiscal: {
      ...d.fiscal,
      associes:
        rang === null
          ? [...(d.fiscal.associes ?? []), a]
          : (d.fiscal.associes ?? []).map((x, i) => (i === rang ? { ...a, cle: x.cle } : x)),
    },
  });
  const moi = L[rang ?? L.length - 1] as Associe;
  const B = modificationsBiens(
    d,
    moi.cle as string,
    apports,
    r2(L.reduce((t, x) => t + num(x.apportStock), 0)),
  );
  if ('refus' in B) return { ok: false, message: B.refus };
  const F = { ...d.fiscal, associes: L };
  // le total des parts suit tant que personne ne l'a donné
  const total = num(F.parts) ? {} : { parts: sommeParts(L) };
  return {
    ok: true,
    modifications: [
      regler('fiscal', avecSource({ ...F, ...total }, ['associes'], 'saisie')),
      ...B.modifications,
    ],
    message: rang === null ? 'Associé ajouté' : 'Associé enregistré',
  };
}

/** Retire un associé de la liste. Les biens qu'il a apportés restent à la société. */
export function retirerAssocie(d: Dossier, rang: number): ResultatSaisie {
  const refus = refusRetrait(d, d.fiscal.associes?.[rang]);
  if (refus) return { ok: false, message: refus };
  const associes = (d.fiscal.associes ?? []).filter((_, i) => i !== rang);
  return {
    ok: true,
    modifications: [regler('fiscal', { ...d.fiscal, associes })],
    message: messagesAssocie.supprime,
  };
}

// ───────────── Capital, parts et exercice ─────────────

export interface SaisieCapital {
  forme: string;
  capital: string;
  /** `parts` ou `actions`. */
  nature: string;
  parts: string;
  /** MM-JJ. */
  cloture: string;
  /** AAAA-MM-JJ. */
  premierExercice: string;
}

/** Les sociétés par actions (SAS, SASU, SA, SCA) ont des actions, les autres des parts. */
export const natureDe = (forme: string): 'actions' | 'parts' =>
  /^(sasu?|sca|sa)\b|actions/.test(normTxt(forme)) ? 'actions' : 'parts';

export function ficheCapital(d: Dossier): SaisieCapital {
  const { forme } = formeEtCapital(d.cfg.forme ?? '');
  const capital = capitalConnu(d);
  return {
    forme,
    capital: capital ? nombreSimple(capital) : '',
    nature: d.fiscal.nature || natureDe(forme),
    parts: num(d.fiscal.parts) ? String(num(d.fiscal.parts)) : '',
    cloture: d.fiscal.cloture ?? '',
    premierExercice: d.fiscal.premierExercice ?? '',
  };
}

export const messagesCapital = {
  forme: 'Tape la forme de la société (SAS, SARL…).',
  capital: 'Tape un montant pour le capital.',
  parts: 'Le nombre de parts ou d’actions est un nombre entier.',
  enregistre: 'Capital et exercice enregistrés',
} as const;

function refusCapital(d: Dossier, s: SaisieCapital): string {
  if (!s.forme.trim()) return messagesCapital.forme;
  if (s.capital.trim() && !(num(s.capital) > 0)) return messagesCapital.capital;
  if (s.parts.trim() && !(num(s.parts) > 0 && Number.isInteger(num(s.parts)))) {
    return messagesCapital.parts;
  }
  const capital = r2(num(s.capital));
  return d.ouv.nouvelle === 'oui' && capital ? refusBiens(d, { capital }) : '';
}

/** Les champs du capital vers les réglages : la source ne change que pour ce qui a changé. */
function reglagesCapital(
  d: Dossier,
  s: SaisieCapital,
  source: SourceFiscale,
): { modifications: Modification[]; fiscal: ConfigFiscale } {
  const avant = ficheCapital(d);
  const capital = r2(num(s.capital)) || null;
  let F: ConfigFiscale = { ...d.fiscal, nature: s.nature === 'parts' ? 'parts' : 'actions' };
  const poser = (k: 'parts' | 'cloture' | 'premierExercice', v: string | number): void => {
    if (v) (F as Record<string, unknown>)[k] = v;
    else delete F[k];
  };
  poser('parts', num(s.parts));
  poser('cloture', s.cloture.trim());
  poser('premierExercice', s.premierExercice.trim());
  const change = (k: 'capital' | 'parts' | 'cloture'): boolean =>
    s[k].trim() !== '' &&
    (k === 'cloture' ? s[k] !== avant[k] : num(s[k]) !== num(avant[k]) || !d.fiscal.sources?.[k]);
  F = avecSource(F, (['capital', 'parts', 'cloture'] as const).filter(change), source);
  return { modifications: modificationsCapital(d, s.forme.trim(), capital), fiscal: F };
}

/** Enregistre la forme, le capital, les parts et l'exercice tapés à la main. */
export function enregistrerCapital(d: Dossier, s: SaisieCapital): ResultatSaisie {
  const refus = refusCapital(d, s);
  if (refus) return { ok: false, message: refus };
  const R = reglagesCapital(d, s, 'saisie');
  return {
    ok: true,
    modifications: [...R.modifications, regler('fiscal', R.fiscal)],
    message: messagesCapital.enregistre,
  };
}

// ───────────── Statuts lus ─────────────

/** Ce qui est proposé après la lecture des statuts : ce qui n'a pas été trouvé garde sa valeur actuelle. */
export function proposerStatuts(
  d: Dossier,
  S: LectureStatuts,
): {
  saisie: SaisieCapital;
  /** Ce que la lecture n'a pas trouvé. */
  absents: string[];
  /** La valeur actuelle, quand elle est différente de ce qui est lu. */
  avant: Partial<Record<keyof SaisieCapital, string>>;
} {
  const a = ficheCapital(d);
  // « SAS » suffit à écraser « SAS, société par actions simplifiée » : on garde le libellé déjà choisi
  const memeForme =
    !!S.forme &&
    normTxt(a.forme)
      .split(/[^a-z]+/)
      .includes(normTxt(S.forme));
  const saisie: SaisieCapital = {
    forme: memeForme ? a.forme : S.forme || a.forme,
    capital: S.capital ? nombreSimple(S.capital) : a.capital,
    nature: S.nature || a.nature,
    parts: S.parts ? String(S.parts) : a.parts,
    cloture: S.cloture || a.cloture,
    premierExercice: S.premierExercice || a.premierExercice,
  };
  const absents: string[] = [];
  if (!S.forme) absents.push('la forme de la société');
  if (!S.capital) absents.push('le capital');
  if (!S.parts) absents.push('le nombre de parts ou d’actions');
  if (!S.cloture) absents.push('la date de clôture');
  if (!S.associes.length && !sansAssocies(saisie.forme)) absents.push('les associés');
  const avant: Partial<Record<keyof SaisieCapital, string>> = {};
  const noter = (k: 'capital' | 'parts' | 'cloture', montrer: (v: string) => string): void => {
    if (a[k] && a[k] !== saisie[k]) avant[k] = montrer(a[k]);
  };
  noter('capital', (v) => v + ' €');
  noter('parts', (v) => v);
  noter('cloture', clotureLisible);
  return { saisie, absents, avant };
}

/** Le document lu, à ranger aussi dans l'onglet Documents. */
export interface DocumentLu {
  fichier: FichierDepose;
  /** Date et heure de l'ajout (ISO), et jour. */
  maintenant: string;
  aujourdhui: string;
}

/** Range le document lu dans Documents ; une version précédente est archivée. */
function ranger(d: Dossier, type: 'statuts' | 'liasse', doc: DocumentLu | null): Modification[] {
  if (!doc) return [];
  const meme = d.documents.filter((x) => x.type === type && !x.archive);
  // déjà rangé (relecture d'un document déposé auparavant)
  if (meme.some((x) => x.fichier?.id === doc.fichier.id)) return [];
  // une liasse par an : elle ne remplace pas celle d'une autre année
  const ancien = type === 'statuts' ? meme.at(-1) : undefined;
  const nom = type === 'statuts' ? 'Statuts à jour' : 'Liasse fiscale et comptes annuels';
  const R = enregistrerDocument(
    d,
    ancien ? { remplace: ancien.id } : { type },
    {
      type,
      nom: ancien?.nom ?? nom,
      dateDoc: doc.aujourdhui,
      expire: finProposee(type, doc.aujourdhui),
      note: '',
    },
    doc.fichier,
    doc.maintenant,
    doc.aujourdhui,
  );
  return R.ok ? R.modifications : [];
}

/** Les associés relus dans les statuts gardent les apports déjà remplis pour eux. */
function garderApports(d: Dossier, lus: readonly Associe[]): Associe[] {
  const cle = (a: Associe): string => normTxt(nomAssocie(a));
  const anciens = d.fiscal.associes ?? [];
  return lus.map((a) => {
    const x = anciens.find((y) => cle(y) === cle(a));
    return {
      ...a,
      ...(x?.cle ? { cle: x.cle } : {}),
      ...(x?.apportArgent !== undefined ? { apportArgent: x.apportArgent } : {}),
      ...(x?.apportStock !== undefined ? { apportStock: x.apportStock } : {}),
    };
  });
}

/**
 * Enregistre ce qui a été lu dans les statuts, après vérification.
 *
 * @param associes les associés à enregistrer, ou `null` pour garder ceux qui sont déjà là
 */
export function enregistrerStatuts(
  d: Dossier,
  s: SaisieCapital,
  associes: readonly Associe[] | null,
  doc: DocumentLu | null,
): ResultatSaisie {
  const refus = refusCapital(d, s);
  if (refus) return { ok: false, message: refus };
  const R = reglagesCapital(d, s, 'statuts');
  const L = associes?.length ? garderApports(d, associes) : null;
  const F = L ? avecSource({ ...R.fiscal, associes: L }, ['associes'], 'statuts') : R.fiscal;
  return {
    ok: true,
    modifications: [
      ...(L ? suivreAssocies(d, R.modifications, L) : R.modifications),
      regler('fiscal', F),
      ...ranger(d, 'statuts', doc),
    ],
    message: 'Statuts enregistrés',
  };
}

// ───────────── Bilan de départ ─────────────

export const messagesDepart = {
  capital: "Tape d'abord le capital de la société.",
  enregistre: 'Bilan de départ enregistré',
  champs: 'Tape au moins un montant.',
} as const;

/**
 * Société créée pendant ce premier exercice : pas de bilan avant, seulement le
 * capital. Si l'argent est arrivé sur un compte suivi ici, il est « à verser »
 * au départ (compte 456) et se solde avec l'opération de banque ; sinon il était
 * déjà en banque. Les biens apportés entrent avec leur propre écriture.
 */
export function enregistrerNouvelle(
  d: Dossier,
  annee: number,
  dansReleves: boolean,
): ResultatSaisie {
  if (!capitalConnu(d)) return { ok: false, message: messagesDepart.capital };
  const refus = refusNouvelle(d, annee);
  if (refus) return { ok: false, message: refus };
  return {
    ok: true,
    modifications: [
      regler('ouverture', ouvertureNouvelle(d, annee, dansReleves)),
      regler('fiscal', avecSource(d.fiscal, ['ouverture'], 'saisie')),
    ],
    message: messagesDepart.enregistre,
  };
}

/** Le bilan de départ enregistré, pour le corriger ou le taper à la main. */
export function departActuel(d: Dossier, annee: number): PropositionDepart {
  const vide = !departCommence(d.ouv);
  return {
    annee: ouvYear(d, annee),
    champs: CHAMPS_DEPART.map((cle) => {
      const v =
        cle === 'capitalNonVerse'
          ? // les biens apportés ont leur propre ligne : ici, seulement l'argent
            argentAttendu(d)
          : num(d.ouv[cle]) || (vide && cle === 'capital' ? capitalConnu(d) : 0);
      return {
        cle,
        libelle: libelleDepart(cle),
        valeur: v ? v.toFixed(2).replace('.', ',') : '',
        detail: '',
        avant: '',
      };
    }),
    alertes: [],
  };
}

/** Enregistre le bilan de départ lu dans la liasse ou le FEC (ou tapé), après vérification. */
export function enregistrerDepart(
  d: Dossier,
  origine: SourceFiscale,
  annee: number,
  saisie: Readonly<Partial<Record<ChampDepart, string>>>,
  tiers: readonly SoldeTiers[],
  doc: DocumentLu | null,
  reponses: readonly ReponseLue[] = [],
): ResultatSaisie {
  if (!CHAMPS_DEPART.some((k) => num(saisie[k]))) {
    return { ok: false, message: messagesDepart.champs };
  }
  const O = ouvertureDepuisDepart(annee, saisie, tiers);
  if (resteNouvelle(d, origine, saisie)) {
    const refus = refusNouvelle({ ...d, ouv: O }, annee);
    if (refus) return { ok: false, message: refus };
    O.nouvelle = 'oui';
    const biens = biensAuDepart(d, origine, saisie);
    if (biens) O.capitalNonVerse = r2(num(O.capitalNonVerse) + biens);
  }
  const capital = num(O.capital);
  const F = avecReponses(
    avecSource(d.fiscal, ['ouverture'], origine),
    annee,
    reponses.map((r) => r.cle),
    reponses.flatMap((r) => lignesReponse(r.cle, r.choix, r.montants, origine)),
  );
  return {
    ok: true,
    modifications: [
      regler('ouverture', O),
      // un ancien bilan peut porter un ancien capital : seul un montant tapé change la mention des factures
      ...(origine === 'saisie' ? mentionDuBilan(d, capital) : []),
      regler(
        'fiscal',
        // le capital lu dans le bilan ne cache pas celui des statuts
        capital && !F.sources?.capital ? avecSource(F, ['capital'], origine) : F,
      ),
      ...ranger(d, 'liasse', doc),
    ],
    message: messagesDepart.enregistre,
  };
}

// ───────────── Où en est le dossier ─────────────

/** Ce qu'ouvre un clic sur un point. */
export type ActionFiscale =
  | 'infos'
  | 'capital'
  | 'associes'
  | 'depart'
  | 'banque'
  | 'stock'
  | 'clients'
  | 'fournisseurs'
  | 'bilan'
  | 'question';

export interface PointFiscal {
  cle: string;
  libelle: string;
  /** Ce qui est rempli, en clair. */
  valeur: string;
  rempli: boolean;
  /** « Lu dans les statuts », « Calculé », « Tapé par toi »… */
  source: string;
  /** Ce qu'il faut faire quand le point n'est pas rempli. */
  manque: string;
  /** Où cela va dans la liasse. */
  cases: string;
  action: ActionFiscale;
  /** La question à poser, quand c'en est une. */
  question?: QuestionFiscale;
}

export interface EtatFiscal {
  annee: number;
  groupes: { titre: string; points: PointFiscal[] }[];
  remplis: number;
  total: number;
  phrase: string;
  alertes: string[];
}

export const LIBELLE_SOURCE: Readonly<Record<string, string>> = {
  statuts: 'Lu dans les statuts',
  liasse: 'Lu dans la dernière liasse',
  fec: 'Lu dans le FEC',
  saisie: 'Tapé par toi',
  propose: 'Proposé, accepté par toi',
};
const FICHE = 'Fiche de la société';
const CALCUL = 'Calculé';

/** Ce qui est rempli et ce qui manque pour le bilan et la liasse de l'année `y`. */
export function etatFiscal(d: Dossier, y: number): EtatFiscal {
  const c = d.cfg;
  const F = d.fiscal;
  const O = d.ouv;
  const y0 = ouvYear(d, y);
  const annee = Math.max(y, y0);
  const src = (k: keyof NonNullable<ConfigFiscale['sources']>, defaut: string): string =>
    LIBELLE_SOURCE[F.sources?.[k] ?? ''] ?? defaut;
  const alertes: string[] = [];
  const point = (
    p: Pick<PointFiscal, 'cle' | 'libelle' | 'valeur' | 'manque' | 'cases' | 'action'> & {
      source: string;
      rempli?: boolean;
    },
  ): PointFiscal => {
    const rempli = p.rempli ?? !!p.valeur;
    return { ...p, rempli, source: rempli ? p.source : '', manque: rempli ? '' : p.manque };
  };

  const mention = formeEtCapital(c.forme ?? '');
  const individuelle = sansAssocies(mention.forme);
  const siret = String(c.siret ?? '').replace(/\D/g, '');
  const societe = [
    point({
      cle: 'nom',
      libelle: 'Nom et forme',
      valeur: c.nom && mention.forme ? `${c.nom}, ${mention.forme}` : '',
      source: FICHE,
      manque: c.nom ? 'Il manque la forme (SAS, SARL…).' : 'Il manque le nom.',
      cases: 'En-tête de chaque tableau',
      action: 'infos',
    }),
    point({
      cle: 'adresse',
      libelle: 'Adresse',
      valeur: c.adr && c.ville ? `${c.adr}, ${c.ville}` : '',
      source: FICHE,
      manque: 'Il manque l’adresse ou la ville.',
      cases: 'En-tête de chaque tableau',
      action: 'infos',
    }),
    point({
      cle: 'siret',
      libelle: 'SIRET',
      valeur: siret.length === 14 ? siret : '',
      source: FICHE,
      manque: siret ? 'Un SIRET a 14 chiffres.' : 'Il manque le SIRET.',
      cases: 'En-tête de chaque tableau',
      action: 'infos',
    }),
    point({
      cle: 'cloture',
      libelle: 'Clôture de l’exercice',
      valeur: clotureLisible(F.cloture),
      source: src('cloture', LIBELLE_SOURCE.saisie as string),
      manque: 'La date est écrite dans les statuts (souvent le 31 décembre).',
      cases: 'En-tête de chaque tableau',
      action: 'capital',
    }),
  ];

  const commence = departCommence(O);
  // avant le bilan de départ, le capital connu est celui des factures
  const capital = individuelle || commence ? num(O.capital) : capitalConnu(d);
  const parts = num(F.parts);
  const L = F.associes ?? [];
  const mot = F.nature === 'parts' ? 'parts' : 'actions';
  const incomplets = L.map((a) => ({ a, m: manqueAssocie(a, parts) })).filter((x) => x.m.length);
  const somme = sommeParts(L);
  const premierIncomplet = incomplets[0];
  const capitalEtAssocies = [
    point({
      cle: 'capital',
      libelle: individuelle ? "Capital (compte de l'exploitant)" : 'Capital social',
      valeur: capital ? eur(capital) : '',
      source: src('capital', LIBELLE_SOURCE.saisie as string),
      manque: mention.capital
        ? `${eur(mention.capital)} sur tes factures : enregistre-le ici pour le mettre aussi dans le bilan.`
        : 'Il est écrit dans les statuts.',
      cases: '2033-A, case 120',
      action: individuelle ? 'depart' : 'capital',
    }),
  ];
  if (!individuelle) {
    capitalEtAssocies.push(
      point({
        cle: 'parts',
        libelle: `Nombre ${mot === 'parts' ? 'de parts' : "d'actions"}`,
        valeur: parts
          ? `${nombreSimple(parts)} ${mot}` + (capital ? `, ${eur(capital / parts)} chacune` : '')
          : '',
        source: src('parts', LIBELLE_SOURCE.saisie as string),
        manque: 'Il est écrit dans les statuts.',
        cases: '2033-F, cases 902, 904 et 906',
        action: 'capital',
      }),
      point({
        cle: 'associes',
        libelle: 'Associés',
        rempli: L.length > 0 && !incomplets.length && (!parts || somme === parts),
        valeur: L.length ? L.map(nomAssocie).join(', ') : '',
        source: src('associes', LIBELLE_SOURCE.saisie as string),
        manque: !L.length
          ? 'Dépose les statuts, ou ajoute les associés à la main.'
          : premierIncomplet
            ? `${nomAssocie(premierIncomplet.a) || 'Un associé'} : il manque ${premierIncomplet.m.join(', ')}.`
            : `Tes associés ont ${nombreSimple(somme)} ${mot} en tout, et la société en compte ${nombreSimple(parts)}.`,
        cases: '2033-F',
        action: 'associes',
      }),
    );
  }

  const B = bilanData(d, annee);
  const vide = !commence;
  // seul le capital connu : le reste du bilan de départ n'a pas encore été donné
  const nouvelle = O.nouvelle === 'oui';
  const seulCapital = !nouvelle && CHAMPS_DEPART.every((k) => k === 'capital' || !num(O[k]));
  const ecart = B?.ouv.ecart ?? 0;
  const malClasse =
    nouvelle && argentAttendu(d) > 0
      ? versementsCapital(d, y0).find((v) => !/^45/.test(v.compte))
      : undefined;
  // le stock apporté est le stock de départ des fiches produits
  const A = apportsDe(d);
  const stock = stockValue(d, `${y0 - 1}-12-31`);
  const stockFaux = nouvelle && A.stock > 0 && Math.abs(stock - A.stock) >= 0.01;
  const depart = [
    point({
      cle: 'depart',
      libelle: `Bilan de départ au 1er janvier ${y0}`,
      rempli: !vide && !seulCapital && Math.abs(ecart) < 0.01 && !malClasse && !stockFaux,
      valeur: nouvelle ? phraseNouvelle(d, y0) : `${eur(B?.ouv.actif ?? 0)} de chaque côté`,
      source: src('ouverture', LIBELLE_SOURCE.saisie as string),
      manque:
        vide || seulCapital
          ? 'Dépose la dernière liasse ou le FEC, ou dis que la société vient d’être créée.'
          : stockFaux
            ? `Le stock apporté vaut ${eur(A.stock)}, et le stock de départ de tes produits ${eur(stock)} : complète-le dans Stock (quantité et coût de départ).`
            : malClasse
              ? `Dans Banque${d.bis ? ' bis' : ''}, classe le versement du capital du ${frDate(malClasse.date)} en « Apport ou retrait d'associé ».`
              : `Il reste un écart de ${eur(Math.abs(ecart))} entre l'actif et le passif.`,
      cases: '2033-A',
      action: stockFaux ? 'stock' : malClasse ? 'banque' : 'depart',
    }),
  ];

  const mouvements = d.banque.some((b) => inYear(b.date, annee));
  const attente = r2(B?.attente ?? 0);
  const equilibre = !!B && Math.abs(B.ecart) < 0.01;
  const T = etatTiers(d, annee);
  const chiffres = [
    point({
      cle: 'banque',
      libelle: `Opérations de banque jusqu'à fin ${annee}`,
      rempli: mouvements && Math.abs(attente) < 0.01,
      valeur: 'Toutes classées',
      source: CALCUL,
      manque: mouvements
        ? `${eur(Math.abs(attente))} pas encore classés dans ${d.bis ? 'Banque bis' : "l'onglet Banque"}.`
        : `Aucune opération de banque en ${annee} pour l'instant.`,
      cases: '2033-A et 2033-B',
      action: 'banque',
    }),
    point({
      cle: 'tiers',
      libelle: 'Comptes clients et fournisseurs',
      rempli: !vide && !T.manque,
      valeur: `Tes clients te doivent ${eur(T.clients)}, tu dois ${eur(T.fournisseurs)} à tes fournisseurs`,
      source: CALCUL,
      manque: vide
        ? 'Ils se calculent tout seuls dès que le bilan de départ est rempli.'
        : T.manque,
      cases: '2033-A, cases 068 et 166',
      action: T.sens,
    }),
    point({
      cle: 'bilan',
      libelle: `Bilan au 31 décembre ${annee}`,
      rempli: equilibre && !vide,
      valeur: B ? `Équilibré : ${eur(B.A.net)} de chaque côté` : '',
      source: CALCUL,
      manque: vide
        ? 'Il se calcule tout seul dès que le bilan de départ est rempli.'
        : `Il reste un écart de ${eur(Math.abs(B?.ecart ?? 0))} entre l'actif et le passif.`,
      cases: '2033-A, case 180',
      action: 'bilan',
    }),
  ];

  const questions = questionsFiscales(d, y).map((q): PointFiscal => ({
    cle: 'question-' + q.cle,
    libelle: q.question,
    rempli: !!q.reponse,
    valeur: q.reponse ? reponseEnClair(d, q, q.reponse) : '',
    source: q.reponse ? (LIBELLE_SOURCE[q.reponse.source] ?? '') : '',
    manque: q.reponse
      ? ''
      : q.proposition
        ? `Proposé : ${reponseEnClair(d, q, q.proposition)} (${q.proposition.pourquoi}).`
        : 'À toi de répondre.',
    cases: q.cases,
    action: 'question',
    question: q,
  }));

  // ce qu'il faut savoir, sans que ce soit une case à remplir
  if (F.cloture && F.cloture !== '12-31') {
    alertes.push(
      `Ta société clôture le ${clotureLisible(F.cloture)}, mais le logiciel compte du 1er janvier au 31 décembre. Les chiffres de la liasse ne correspondront pas à ton exercice : vois avec ton expert-comptable.`,
    );
  }
  const creation = String(c.creation ?? '');
  const fin1 = String(F.premierExercice ?? '');
  if (/^\d{4}/.test(creation) && /^\d{4}/.test(fin1) && creation.slice(0, 4) < fin1.slice(0, 4)) {
    alertes.push(
      `Ton premier exercice va du ${frDate(creation)} au ${frDate(fin1)} : il couvre plusieurs années civiles, que le logiciel compte séparément. Pour cette première liasse, vois avec ton expert-comptable.`,
    );
  }
  if (capital && mention.capital && mention.capital !== capital) {
    alertes.push(
      `Le capital est de ${eur(mention.capital)} sur tes factures et de ${eur(capital)} dans ton bilan de départ. S'il a changé depuis, c'est normal ; sinon, ouvre « Capital social » et enregistre le bon.`,
    );
  }

  // seulement quand tous les associés sont là, chacun avec ses apports
  if (!individuelle && L.length && somme === parts && A.lignes.every((l) => l.rempli) && !A.juste) {
    alertes.push(`Apports des associés : ${A.phrase}`);
  }
  const ancien = alerteBienAncien(d);
  if (ancien) alertes.push(ancien);

  const groupes = [
    { titre: 'Ta société', points: societe },
    { titre: individuelle ? 'Capital' : 'Capital et associés', points: capitalEtAssocies },
    { titre: 'Bilan de départ', points: depart },
    { titre: `Tes chiffres de ${annee}`, points: chiffres },
    { titre: 'Quelques questions', points: questions },
  ];
  const tous = groupes.flatMap((g) => g.points);
  const remplis = tous.filter((p) => p.rempli).length;
  return {
    annee,
    groupes,
    remplis,
    total: tous.length,
    phrase:
      remplis === tous.length
        ? 'Tout est rempli.'
        : `${remplis} information${remplis > 1 ? 's' : ''} remplie${remplis > 1 ? 's' : ''} sur ${tous.length}`,
    alertes,
  };
}
