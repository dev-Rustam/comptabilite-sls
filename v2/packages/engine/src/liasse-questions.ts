/**
 * Les questions de la liasse : ce que la comptabilité ne peut pas savoir seule
 * (une amende, une voiture de tourisme, des pertes d'avant…). Chacune arrive
 * avec une réponse déjà proposée quand le logiciel a un indice, et n'est posée
 * que si elle concerne la société. Rien ne compte avant d'être accepté.
 */
import { ouvYear } from './bilan';
import {
  aLImpotSocietes,
  comptesAnnuels,
  detailComptes,
  LIMITES_VOITURE,
  NATURES_IMMO,
  SEUIL_VALEUR_AJOUTEE,
  dureeExercice,
  effectifMoyen,
  euros,
  natureImmo,
  partNonDeductible,
  repartitionDepart,
  somme,
} from './liasse';
import { inYear } from './dates';
import { formeEtCapital, impotDeLaForme, sansAssocies } from './forme-societe';
import { plan } from './immobilisations';
import { avecReponses, corrigerCase, lignesReponse, reponseFiscale } from './liasse-reponses';
import { type Modification, type ResultatSaisie, regler } from './modifications';
import { num, r2 } from './nombres';
import { compteDe } from './plan-comptable';
import { eur } from './texte';
import { invT } from './totaux';
import type { ConfigFiscale, Dossier, Filiale } from './types';
import { ventilationVente } from './ventilation';

/** Un choix et les montants qui vont avec (clé vide : le montant de la question). */
export interface ReponseDonnee {
  choix: string;
  montants: Readonly<Record<string, number>>;
}

export interface MontantDemande {
  cle: string;
  libelle: string;
  /** `montant` en euros, `nombre` de personnes. */
  genre: 'montant' | 'nombre';
}

export interface QuestionFiscale {
  cle: string;
  /** L'année où la réponse est rangée. */
  annee: number;
  question: string;
  aide: string;
  /** Où va la réponse dans la liasse. */
  cases: string;
  choix: readonly (readonly [valeur: string, libelle: string])[];
  /** Les choix qui demandent un montant. */
  avecMontants: readonly string[];
  montants: readonly MontantDemande[];
  /** Un montant à zéro est-il refusé quand il est demandé ? */
  montantRequis: boolean;
  reponse: (ReponseDonnee & { source: string }) | null;
  /** La réponse proposée, et l'indice qui la donne. */
  proposition: (ReponseDonnee & { pourquoi: string }) | null;
}

const OUI_NON = [
  ['non', 'Non'],
  ['oui', 'Oui'],
] as const;
const MONTANT: readonly MontantDemande[] = [{ cle: '', libelle: 'Montant', genre: 'montant' }];

type Definition = Pick<QuestionFiscale, 'cle' | 'question' | 'aide' | 'cases'> &
  Partial<QuestionFiscale>;

/** Les questions qui concernent la société pour la liasse de l'année `y`. */
export function questionsFiscales(d: Dossier, y: number): QuestionFiscale[] {
  const y0 = ouvYear(d, y);
  const an = Math.max(y, y0);
  const K = comptesAnnuels(d, y0, an);
  const F = d.fiscal;
  const O = d.ouv;
  const Q: QuestionFiscale[] = [];
  const mouvement = (re: RegExp): number => somme(detailComptes(K, re, an, an));
  const societes = aLImpotSocietes(d, an);
  const individuelle = sansAssocies(formeEtCapital(d.cfg.forme ?? '').forme);

  const poser = (q: Definition): void => {
    const annee = q.annee ?? an;
    const montants = q.montants ?? MONTANT;
    const r = reponseFiscale(F, annee, q.cle);
    Q.push({
      annee,
      choix: OUI_NON,
      avecMontants: ['oui'],
      montantRequis: true,
      proposition: null,
      ...q,
      montants,
      reponse: r
        ? {
            choix: r.texte ?? 'oui',
            source: r.source ?? '',
            montants: Object.fromEntries(
              montants.map((m) => [
                m.cle,
                num(m.cle ? reponseFiscale(F, annee, `${q.cle}:${m.cle}`)?.montant : r.montant),
              ]),
            ),
          }
        : null,
    });
  };
  const non = (pourquoi: string): QuestionFiscale['proposition'] => ({
    choix: 'non',
    montants: {},
    pourquoi,
  });
  const oui = (montant: number, pourquoi: string): QuestionFiscale['proposition'] => ({
    choix: 'oui',
    montants: { '': r2(montant) },
    pourquoi,
  });

  const impot = impotDeLaForme(d.cfg.forme);
  if (impot !== 'is') {
    poser({
      cle: 'impot',
      question: "Quel impôt paie l'entreprise ?",
      aide:
        impot === 'choix'
          ? "Une EURL est à l'impôt sur le revenu si son associé est une personne, sauf si elle a choisi l'impôt sur les sociétés. C'est écrit dans les statuts ou sur ta dernière liasse."
          : "D'office, c'est l'impôt sur le revenu : le bénéfice va dans ta déclaration personnelle. Certaines entreprises ont choisi l'impôt sur les sociétés.",
      cases: '2033-B, cases 018 et 306',
      choix: [
        ['ir', "L'impôt sur le revenu"],
        ['is', "L'impôt sur les sociétés"],
      ],
      avecMontants: [],
      montants: [],
      proposition:
        impot === 'ir'
          ? { choix: 'ir', montants: {}, pourquoi: "c'est la règle pour cette forme" }
          : null,
    });
  }

  // ── ce qui est payé par la société mais ne se déduit pas ──
  const auCompte = mouvement(/^6582/);
  const banque = parLibelle(d, an, /\bamendes?\b|\bantai\b|contravention/i, /^6582/);
  poser({
    cle: 'amendes',
    question: `As-tu payé des amendes ou des pénalités en ${an} ?`,
    aide: "Contraventions, majorations des impôts ou de l'URSSAF : la société les paie, mais elles ne diminuent pas son impôt (article 39, 2 du CGI).",
    cases: '2033-B, case 330',
    proposition:
      auCompte + banque.total > 0
        ? oui(
            auCompte + banque.total,
            [
              auCompte > 0 ? `${eur(auCompte)} au compte 6582` : '',
              banque.n ? `${banque.n} opération${banque.n > 1 ? 's' : ''} de banque` : '',
            ]
              .filter(Boolean)
              .join(' et '),
          )
        : non('rien trouvé dans tes comptes'),
  });
  const perso = individuelle ? 'de toi' : 'du dirigeant ou d’un associé';
  poser({
    cle: 'perso',
    question: `L'entreprise a-t-elle payé des dépenses personnelles ${perso} ?`,
    aide: 'Seulement celles qui sont restées dans les charges. Une dépense classée en « Apport ou retrait d’associé » n’y est déjà plus.',
    cases: '2033-B, case 316',
    proposition: non('rien ne le montre dans tes comptes'),
  });
  const dons = parLibelle(d, an, /\bdons?\b/i, /^$/);
  poser({
    cle: 'dons',
    question: `As-tu fait des dons à des associations en ${an} ?`,
    aide: "Un don ne diminue pas le bénéfice imposable : il donne une réduction d'impôt (article 238 bis du CGI), à demander à part. Garde le reçu de l'association.",
    cases: '2033-B, case 330',
    proposition: dons.total
      ? oui(dons.total, `${dons.n} opération${dons.n > 1 ? 's' : ''} de banque`)
      : non('rien trouvé dans tes comptes'),
  });

  // ── les voitures ──
  const voitures = d.immos.filter(
    (im) => String(im.compte).startsWith('2182') && plan(im).some((l) => l.y === an && l.dot),
  );
  const taxe = mouvement(/^63514/);
  if (societes && (taxe > 0 || voitures.length)) {
    poser({
      cle: 'taxevoiture',
      question: `As-tu payé la taxe sur les voitures de la société en ${an} ?`,
      aide: "Les deux taxes annuelles sur les véhicules de tourisme (l'ancienne TVS). Elles ne se déduisent pas du bénéfice imposé à l'impôt sur les sociétés.",
      cases: '2033-B, case 324',
      proposition:
        taxe > 0 ? oui(taxe, `${eur(taxe)} au compte 63514`) : non('rien au compte 63514'),
    });
  }
  for (const im of voitures) {
    // sous la plus basse des limites, tout est déductible
    if (num(im.valeur) <= Math.min(...LIMITES_VOITURE.map(([, , l]) => l))) continue;
    const nom = im.libelle || 'Ce véhicule';
    poser({
      cle: 'voiture:' + im.id,
      question: `« ${nom} » est-il une voiture de tourisme ?`,
      aide: "L'amortissement d'une voiture de tourisme n'est déductible que jusqu'à un prix fixé par la loi, qui dépend de son CO2 (case V.7 de la carte grise). Un utilitaire (« CTTE » en case J.1) n'est pas concerné.",
      cases: '2033-B, case 318',
      choix: [
        ['non', 'Non : utilitaire, camion, deux-roues…'],
        ...LIMITES_VOITURE.map(([k, l]) => [k, 'Oui. ' + l] as const),
      ],
      avecMontants: [],
      montants: [],
      proposition: /utilitaire|camion|fourgon|scooter|moto|v[ée]lo|remorque/i.test(nom)
        ? non('d’après son nom')
        : null,
    });
  }
  if (mouvement(/^(6122|6135)/) > 0) {
    poser({
      cle: 'loyervoiture',
      question: `Loues-tu une voiture de tourisme (LOA, LLD de plus de 3 mois) ?`,
      aide: "Une partie du loyer n'est pas déductible si la voiture coûte plus cher que la limite. Le loueur doit t'indiquer ce montant : il est sur l'échéancier ou la facture (« amortissement non déductible »).",
      cases: '2033-B, case 330',
      montants: [{ cle: '', libelle: `Part non déductible des loyers de ${an}`, genre: 'montant' }],
    });
  }

  // ── pertes, emprunts, associés ──
  if (societes && O.nouvelle !== 'oui') {
    const creee = String(d.cfg.creation ?? '').startsWith(y0 + '-');
    const pertes = num(O.ran) < 0;
    poser({
      cle: 'deficits',
      annee: y0,
      question: `Reste-t-il des pertes d'avant ${y0} à déduire des bénéfices ?`,
      aide: `Le montant est sur la liasse ${y0 - 1}, tableau 2033-D, case 870. Elles diminuent l'impôt des bonnes années. Les pertes faites depuis ${y0} sont déjà comptées toutes seules.`,
      cases: '2033-D, case 982',
      proposition: creee
        ? non(`ta société a été créée en ${y0}`)
        : pertes || !num(O.capital)
          ? null
          : non('ton bilan de départ ne montre pas de perte'),
    });
  }
  const du = r2(num(O.emprunts) - somme(detailComptes(K, /^1[67]/, y0, an)));
  if (du > 0) {
    const rembourse = somme(detailComptes(K, /^16/, an, an, 'debit'));
    const reste = r2(du - rembourse);
    poser({
      cle: 'emprunts',
      question: `Sur les ${eur(du)} d'emprunts restant dus, combien seront remboursés après le 31 décembre ${an + 1} ?`,
      aide: "Le tableau de remboursement de ta banque le dit : c'est le capital qui reste dû à cette date.",
      cases: '2033-A, case 195',
      choix: [
        ['non', `Rien : tout sera remboursé en ${an + 1}`],
        ['oui', 'Voici le montant'],
      ],
      proposition:
        rembourse > 0
          ? reste > 0
            ? oui(reste, `estimation : tu as remboursé ${eur(rembourse)} cette année`)
            : non(`tu as remboursé ${eur(rembourse)} cette année`)
          : null,
    });
  }
  const interets = mouvement(/^6615/);
  if (interets > 0) {
    poser({
      cle: 'interets',
      question: `Sur les ${eur(interets)} d'intérêts versés aux associés, une part dépasse-t-elle le taux maximum ?`,
      aide: "La loi fixe un taux maximum déductible pour les comptes courants d'associés (article 39, 1-3° du CGI) : il est publié chaque trimestre sur impots.gouv.fr. Ce qui dépasse n'est pas déductible.",
      cases: '2033-B, cases 247 et 330',
      montants: [{ cle: '', libelle: 'Intérêts au-dessus du maximum', genre: 'montant' }],
    });
  }
  const provisions = somme(detailComptes(K, /^(15|39|49|59)/, an, an, 'credit'));
  if (provisions > 0) {
    const risques = somme(detailComptes(K, /^15/, an, an, 'credit'));
    poser({
      cle: 'provisions',
      question: `Tes provisions de ${an} (${eur(provisions)}) sont-elles toutes déductibles ?`,
      aide: 'Une provision est déductible si la perte est précise et probable. Ne le sont pas, par exemple : une amende à venir, une perte future sur le stock, une créance douteuse calculée au pourcentage.',
      cases: '2033-D, case 780, et 2033-B, case 322',
      choix: [
        ['non', 'Oui, toutes'],
        ['oui', 'Non, une partie ne l’est pas'],
      ],
      montants: [{ cle: '', libelle: 'Provisions non déductibles', genre: 'montant' }],
      proposition: risques ? null : non('créances ou stock seulement'),
    });
  }

  // ── d'où viennent les montants du bilan de départ ──
  if (num(O.immoBrut) > 0) {
    const P = immosConnuesAvant(d, y0);
    const brut = r2(Object.values(P).reduce((s, x) => s + x.brut, 0));
    poser({
      cle: 'immosdepart',
      annee: y0,
      question: `Au 1er janvier ${y0}, de quoi étaient faits les ${eur(num(O.immoBrut))} d'immobilisations ?`,
      aide: `Le détail est sur la liasse ${y0 - 1}, tableau 2033-C (dernière colonne), ou dans le tableau des immobilisations de ton expert-comptable. Ce que tu ne répartis pas va dans « Autres immobilisations corporelles ».`,
      cases: '2033-C, première colonne',
      choix: [['oui', 'Voici la répartition']],
      montants: NATURES_IMMO.filter((n) => n.cle !== 'financieres').flatMap((n) => [
        { cle: n.cle + ':brut', libelle: n.libelle, genre: 'montant' as const },
        { cle: n.cle + ':amort', libelle: 'dont amortissements', genre: 'montant' as const },
      ]),
      montantRequis: false,
      proposition:
        brut > 0 && brut <= num(O.immoBrut)
          ? {
              choix: 'oui',
              montants: Object.fromEntries(
                Object.entries(P).flatMap(([k, x]) => [
                  [k + ':brut', x.brut],
                  [k + ':amort', x.amort],
                ]),
              ),
              pourquoi: 'd’après tes biens achetés avant, dans Immobilisations',
            }
          : null,
    });
    // une répartition plus grande que le bilan de départ, corrigé depuis, ne vaut plus
    if (!repartitionDepart(d, y0)) (Q.at(-1) as QuestionFiscale).reponse = null;
  }

  // ── ventes, personnel, filiales ──
  const E = ventesSansTva(d, an);
  if (E.total) {
    poser({
      cle: 'etranger',
      question: `Tes ventes sans TVA de ${an} (${eur(E.total)}) ont-elles été faites à l'étranger ?`,
      aide: 'Export hors de l’Union européenne, ou livraison à une entreprise d’un autre pays de l’Union.',
      cases: '2033-B, cases 209, 215 et 217',
      montants: [
        { cle: '209', libelle: 'Marchandises', genre: 'montant' },
        { cle: '215', libelle: 'Biens que tu fabriques', genre: 'montant' },
        { cle: '217', libelle: 'Services', genre: 'montant' },
      ],
      proposition: E.etranger
        ? {
            choix: 'oui',
            montants: E.cases,
            pourquoi: 'd’après le numéro de TVA de tes clients',
          }
        : E.toutes
          ? non('aucune de tes ventes n’a de TVA')
          : null,
    });
  }
  const ventes = (-mouvement(/^70|^751/) * 12) / (dureeExercice(d, an) || 12);
  if (ventes > SEUIL_VALEUR_AJOUTEE) {
    const loyers = mouvement(/^61[23]/);
    if (loyers > 0) {
      poser({
        cle: 'loyers',
        question: `Sur tes ${eur(loyers)} de loyers de ${an}, combien viennent de locations de plus de 6 mois ?`,
        aide: 'Un bail commercial, une LOA, une LLD ou un crédit-bail durent plus de 6 mois. Une location de quelques jours (matériel, voiture) non.',
        cases: '2033-E, case 310',
        choix: [
          ['non', 'Aucun'],
          ['oui', 'Voici le montant'],
        ],
        proposition: oui(loyers, 'tous tes loyers'),
      });
    }
    if (effectifMoyen(d, an) > 0) {
      const apprentis = effectifMoyen(d, an, true);
      poser({
        cle: 'apprentis',
        question: `As-tu eu des apprentis ou des salariés handicapés en ${an} ?`,
        aide: 'En moyenne sur l’année : une personne présente six mois compte pour 0,5.',
        cases: '2033-E, cases 657 et 651',
        montants: [
          { cle: '657', libelle: 'Apprentis', genre: 'nombre' },
          { cle: '651', libelle: 'Salariés handicapés', genre: 'nombre' },
        ],
        proposition: apprentis
          ? {
              choix: 'oui',
              montants: { '657': apprentis, '651': 0 },
              pourquoi: 'd’après les contrats de tes salariés',
            }
          : non('aucun contrat d’apprentissage'),
      });
    }
  }
  if (!individuelle) {
    const F10 = F.filiales ?? [];
    poser({
      cle: 'filiales',
      question: 'La société détient-elle au moins 10 % d’une autre société ?',
      aide: 'Des parts ou des actions au nom de ta société, pas à ton nom.',
      cases: '2033-G',
      avecMontants: [],
      montants: [],
      proposition: mouvement(/^26/) ? null : non('aucun titre acheté dans tes comptes'),
    });
    // les filiales ajoutées sont la réponse
    const q = Q.at(-1) as QuestionFiscale;
    if (F10.length) q.reponse = { choix: 'oui', montants: {}, source: 'saisie' };
    else if (q.reponse?.choix === 'oui') q.reponse = null;
  }
  return Q;
}

/** Les paiements de l'année dont le libellé convient, classés en charges ailleurs que dans `sauf`. */
function parLibelle(
  d: Dossier,
  an: number,
  re: RegExp,
  sauf: RegExp,
): { total: number; n: number } {
  const L = d.banque.filter((b) => {
    const c = b.lien?.type === 'other' ? (compteDe(b.lien.id) ?? '') : '';
    return (
      inYear(b.date, an) &&
      num(b.montant) < 0 &&
      re.test(b.libelle ?? '') &&
      c.startsWith('6') &&
      !sauf.test(c)
    );
  });
  return { total: r2(L.reduce((s, b) => s - num(b.montant), 0)), n: L.length };
}

/** Les biens de l'onglet Immobilisations achetés avant le premier exercice suivi, par nature. */
function immosConnuesAvant(
  d: Dossier,
  y0: number,
): Record<string, { brut: number; amort: number }> {
  const P: Record<string, { brut: number; amort: number }> = {};
  for (const im of d.immos) {
    const n = natureImmo(String(im.compte ?? ''));
    if (!n || n === 'financieres' || !im.dateAcq || im.dateAcq >= y0 + '-01-01') continue;
    const x = (P[n] ??= { brut: 0, amort: 0 });
    x.brut = r2(x.brut + num(im.valeur));
    x.amort = r2(
      x.amort +
        (plan(im)
          .filter((l) => l.y < y0)
          .at(-1)?.cum ?? 0),
    );
  }
  return P;
}

/** Les factures sans TVA de l'année, et celles dont le client a un numéro de TVA étranger. */
function ventesSansTva(
  d: Dossier,
  an: number,
): { total: number; toutes: boolean; etranger: boolean; cases: Record<string, number> } {
  const F = d.factures.filter((f) => inYear(f.date, an));
  const sans = F.filter((f) => !invT(f).tva && invT(f).ht);
  const dehors = sans.filter((f) => /^(?!FR)[A-Z]{2}/i.test((f.clientTva ?? '').trim()));
  const cases: Record<string, number> = { '209': 0, '215': 0, '217': 0 };
  for (const f of dehors) {
    for (const v of ventilationVente(f)) {
      const c = /^707/.test(v.compte) ? '209' : /^70[123]/.test(v.compte) ? '215' : '217';
      if (/^70/.test(v.compte)) cases[c] = r2((cases[c] as number) + v.ht);
    }
  }
  return {
    total: r2(sans.reduce((s, f) => s + invT(f).ht, 0)),
    toutes: sans.length === F.length,
    etranger: dehors.length > 0,
    cases,
  };
}

/** Une réponse en clair : « Oui : 580,00 € ». */
export function reponseEnClair(d: Dossier, q: QuestionFiscale, r: ReponseDonnee): string {
  const choix = q.choix.find(([v]) => v === r.choix)?.[1] ?? r.choix;
  if (q.cle.startsWith('voiture:')) {
    const im = d.immos.find((x) => 'voiture:' + x.id === q.cle);
    const x = im ? partNonDeductible(im, q.annee, r.choix) : 0;
    return choix + (x ? ` : ${eur(x)} d'amortissement non déductibles` : '');
  }
  if (q.cle === 'filiales' && r.choix === 'oui') {
    return (d.fiscal.filiales ?? []).map(nomFiliale).join(', ') || choix;
  }
  if (!q.avecMontants.includes(r.choix)) return choix;
  const M = q.montants
    .filter((m) => r.montants[m.cle])
    .map((m) => {
      const v = r.montants[m.cle] as number;
      const n = m.genre === 'nombre' ? String(v).replace('.', ',') : eur(v);
      return m.cle ? `${m.libelle.toLowerCase()} ${n}` : n;
    });
  return M.length ? `${choix} : ${M.join(', ')}` : choix;
}

export const messagesQuestion = {
  choix: 'Choisis une réponse.',
  montant: 'Tape un montant.',
  case: 'Tape un nombre (0 pour une case vide).',
  corrigee: 'Case corrigée',
  calculee: 'Montant calculé remis',
  repartition: (total: string): string =>
    `Tu répartis plus que le total du bilan de départ (${total}).`,
  enregistree: 'Réponse enregistrée',
  acceptees: 'Réponses acceptées',
  filialeSansNom: 'Tape le nom de la société.',
  filialesRestantes: "Retire d'abord les sociétés de la liste « Sociétés détenues ».",
  filialePart: 'Tape la part détenue : un nombre entre 10 et 100.',
  siren: 'Un SIREN a 9 chiffres.',
  filiale: 'Société enregistrée',
} as const;

/** Les lignes à enregistrer : sans montant quand le choix n'en demande pas. */
const lignesDe = (
  q: QuestionFiscale,
  r: ReponseDonnee,
  source: string,
): ReturnType<typeof lignesReponse> =>
  lignesReponse(q.cle, r.choix, q.avecMontants.includes(r.choix) ? r.montants : {}, source);

/** Enregistre la réponse à une question. */
export function repondre(
  d: Dossier,
  q: QuestionFiscale,
  choix: string,
  saisie: Readonly<Record<string, string>>,
): ResultatSaisie {
  if (!q.choix.some(([v]) => v === choix)) return { ok: false, message: messagesQuestion.choix };
  // tant qu'une société détenue est dans la liste, la réponse reste « oui »
  if (q.cle === 'filiales' && choix === 'non' && d.fiscal.filiales?.length) {
    return { ok: false, message: messagesQuestion.filialesRestantes };
  }
  const montants = Object.fromEntries(q.montants.map((m) => [m.cle, r2(num(saisie[m.cle]))]));
  if (q.avecMontants.includes(choix)) {
    const V = Object.values(montants);
    if (V.some((v) => v < 0) || (q.montantRequis && !V.some((v) => v > 0))) {
      return { ok: false, message: messagesQuestion.montant };
    }
    if (q.cle === 'immosdepart') {
      for (const [quoi, total] of [
        ['brut', d.ouv.immoBrut],
        ['amort', d.ouv.immoAmort],
      ] as const) {
        const s = r2(
          q.montants
            .filter((m) => m.cle.endsWith(':' + quoi))
            .reduce((t, m) => t + (montants[m.cle] as number), 0),
        );
        if (s > r2(num(total))) {
          return { ok: false, message: messagesQuestion.repartition(eur(num(total))) };
        }
      }
    }
  }
  return {
    ok: true,
    modifications: [
      regler(
        'fiscal',
        avecReponses(d.fiscal, q.annee, [q.cle], lignesDe(q, { choix, montants }, 'saisie')),
      ),
    ],
    message: messagesQuestion.enregistree,
  };
}

/** Les cases que remplit une question : `B330`, `A195`… */
export function casesDeLaQuestion(q: QuestionFiscale): string[] {
  if (q.cle === 'immosdepart') {
    return NATURES_IMMO.flatMap((n) =>
      n.cle === 'financieres' ? [] : [n.brut[0], ...(n.usure ? [n.usure[0]] : [])],
    );
  }
  return q.cases
    .split('2033-')
    .slice(1)
    .flatMap((t) => (t.match(/\d{3}/g) ?? []).map((no) => t.slice(0, 1) + no));
}

/** Enregistre la correction tapée pour une case, à l'euro (un effectif garde ses décimales). */
export function saisirCase(d: Dossier, y: number, cle: string, saisie: string): ResultatSaisie {
  const t = saisie.replace(/[\s\u00a0\u202f€]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!/^-?\d+([.,]\d+)?$/.test(t)) return { ok: false, message: messagesQuestion.case };
  const v = num(t);
  return {
    ok: true,
    modifications: [corrigerCase(d, y, cle, EN_NOMBRE.has(cle) ? v : euros(v))],
    message: messagesQuestion.corrigee,
  };
}
const EN_NOMBRE = new Set(['E376', 'E657', 'E651', 'E861', 'E023']);

/** Accepte les réponses proposées aux questions restées sans réponse (toutes, ou une seule). */
export function accepterPropositions(d: Dossier, y: number, cle?: string): ResultatSaisie {
  let F: ConfigFiscale = d.fiscal;
  for (const q of questionsFiscales(d, y)) {
    if (q.reponse || !q.proposition || (cle !== undefined && q.cle !== cle)) continue;
    F = avecReponses(F, q.annee, [q.cle], lignesDe(q, q.proposition, 'propose'));
  }
  return {
    ok: true,
    modifications: [regler('fiscal', F)],
    message: cle === undefined ? messagesQuestion.acceptees : messagesQuestion.enregistree,
  };
}

// ───────────── Filiales (2033-G) ─────────────

export const nomFiliale = (f: Filiale): string => (f.nom ?? '') + (f.forme ? ` (${f.forme})` : '');

export const CHAMPS_FILIALE = [
  'nom',
  'forme',
  'siren',
  'pourcentage',
  'numero',
  'voie',
  'cp',
  'commune',
  'pays',
] as const;
export type SaisieFiliale = Record<(typeof CHAMPS_FILIALE)[number], string>;

export function ficheFiliale(f: Filiale | undefined): SaisieFiliale {
  const s = {} as SaisieFiliale;
  for (const k of CHAMPS_FILIALE)
    s[k] = String(f?.[k] ?? '').replace('.', k === 'pourcentage' ? ',' : '.');
  if (!f) s.pays = 'France';
  return s;
}

/** Enregistre une société détenue (nouvelle si `rang` est `null`). */
export function enregistrerFiliale(
  d: Dossier,
  rang: number | null,
  s: SaisieFiliale,
): ResultatSaisie {
  const f: Record<string, unknown> = {};
  for (const k of CHAMPS_FILIALE) if (k !== 'pourcentage' && s[k].trim()) f[k] = s[k].trim();
  if (!f.nom) return { ok: false, message: messagesQuestion.filialeSansNom };
  const part = num(s.pourcentage);
  if (part < 10 || part > 100) return { ok: false, message: messagesQuestion.filialePart };
  f.pourcentage = part;
  if (typeof f.siren === 'string') {
    f.siren = f.siren.replace(/\D/g, '');
    if ((f.siren as string).length !== 9) return { ok: false, message: messagesQuestion.siren };
  }
  const L = [...(d.fiscal.filiales ?? [])];
  if (rang === null) L.push(f);
  else L[rang] = f;
  return {
    ok: true,
    modifications: [regler('fiscal', { ...d.fiscal, filiales: L })],
    message: messagesQuestion.filiale,
  };
}

export const retirerFiliale = (d: Dossier, rang: number): Modification =>
  regler('fiscal', {
    ...d.fiscal,
    filiales: (d.fiscal.filiales ?? []).filter((_, i) => i !== rang),
  });
