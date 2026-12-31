/**
 * Ranger dans le stock les articles d'une facture de vente ou d'achat
 * (nouveau, absent de la v1). Le logiciel lit les articles et propose ; rien
 * n'est enregistré sans que la personne ait vérifié la liste.
 *
 * Le montant de la facture ne change jamais : si les articles n'en font pas le
 * total, une ligne garde la différence.
 */
import { articlesEnEurosHt, type LectureArticles, type RepereMontants } from './lecture-articles';
import { modifier, remplacer, type Modification, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { entreesAchat, stockAt, type LigneStock } from './stock';
import { cleTiers, cmp, eur, normTxt } from './texte';
import { buyT, invT } from './totaux';
import { factureAchat } from './tva-achats';
import type {
  Achat,
  Dossier,
  Facture,
  FichierJoint,
  LigneVente,
  Produit,
  ProduitAchete,
} from './types';
import { ventilationAchat } from './ventilation';

export type GenreArticles = 'vente' | 'achat';

/** Où va un article : l'identifiant d'un produit, ou l'un des trois choix ci-dessous. */
export type ChoixArticle = string;
/** Un produit à créer dans le stock. */
export const NOUVEAU_PRODUIT = '+';
/** Achat : des frais (transport, douane) à ajouter au coût des articles. */
export const FRAIS_ACHAT = '~';
/** Rien pour le stock. */
export const PAS_UN_ARTICLE = '';

/** Une ligne de la liste à vérifier. */
export interface LigneArticle {
  designation: string;
  reference: string;
  /** Quantité et montant hors taxe, tels qu'ils sont tapés. */
  qte: string;
  montant: string;
  choix: ChoixArticle;
  /** Vente : ne sort rien du stock, parce que l'achat n'y est pas. */
  dejaVendu: boolean;
  /** Coût d'achat d'une unité, demandé quand le logiciel ne le connaît pas. */
  cout: string;
  /** Ligne déjà écrite sur la facture : seul son rangement change. */
  origine?: LigneVente;
}

export const messagesArticles = {
  rien: 'Cette facture ne touche pas au stock',
  nom: 'Donne un nom à chaque article, ou choisis « Pas un article »',
  quantite: (nom: string): string => `Indique la quantité de « ${nom} »`,
  vide: 'Ajoute au moins un article, ou choisis « Rien pour le stock »',
} as const;

/** La ligne qui garde la différence entre les articles et le total de la facture. */
export const RESTE_FACTURE = 'Reste de la facture, sans détail';

const enTexte = (n: number): string => String(n).replace('.', ',');

// ───────────── Reconnaître ce qui n'est pas un article ─────────────

/** Des frais qui font partie du coût d'une marchandise reçue. */
const TRANSPORT =
  /\b(transports?|livraisons?|frais|port|fret|freight|shipping|expeditions?|douanes?|emballages?|assurance|insurance|affretement)\b/;
/** Une prestation, n'importe où dans la ligne. */
const PRESTATION =
  /\b(main d'? ?oeuvre|main d'? ?œuvre|deplacements?|prestations?|honoraires|abonnements?|remises?|acomptes?|eco[- ]?(participation|contribution|taxe)|mise en service)\b/;
/** Une prestation si la ligne commence ainsi : « Pose de… », mais pas « Vanne de contrôle ». */
const TRAVAUX =
  /^(pose|installation|maintenance|entretien|controle|verification|montage|demontage|remplacement|reparation|depannage|intervention|nettoyage|location|etude|formation|essais?|audit|forfait|heures?|services?|conseils?|visite|reste de la facture|facture importee)\b/;

const estFrais = (nom: string): boolean => TRANSPORT.test(normTxt(nom));
const estPrestation = (nom: string): boolean => {
  const t = normTxt(nom);
  return PRESTATION.test(t) || TRAVAUX.test(t);
};

// ───────────── Reconnaître un produit ─────────────

const serre = (t: unknown): string => cleTiers(t).replace(/ /g, '');

/** Ce que la personne a déjà choisi pour chaque nom d'article, le plus récent en dernier. */
function choixPasses(d: Dossier): Map<string, ChoixArticle> {
  const existe = new Set(d.produits.map((p) => p.id));
  const L: { cle: string; date: string; choix: ChoixArticle }[] = [];
  for (const f of d.factures)
    for (const l of f.lignes ?? []) {
      const cle = cleTiers(l.desc);
      if (!cle || l.desc === RESTE_FACTURE) continue;
      if (l.pid && existe.has(l.pid)) L.push({ cle, date: f.date ?? '', choix: l.pid });
      else if (f.articles === 'ranges') L.push({ cle, date: f.date ?? '', choix: PAS_UN_ARTICLE });
    }
  for (const a of d.achats)
    for (const l of a.produits ?? []) {
      const cle = cleTiers(l.desc);
      if (!cle) continue;
      if (l.pid && existe.has(l.pid)) L.push({ cle, date: a.date ?? '', choix: l.pid });
      else if (l.horsStock) L.push({ cle, date: a.date ?? '', choix: PAS_UN_ARTICLE });
    }
  return new Map(L.sort((a, b) => cmp(a.date, b.date)).map((l) => [l.cle, l.choix]));
}

const mots = (t: string): Set<string> => new Set(cleTiers(t).split(' ').filter(Boolean));

/**
 * Le produit du stock que désigne une ligne de facture, ou `null` au moindre
 * doute : sa référence, son nom exact, ou tous les mots de son nom. Un chiffre
 * en plus (« 93°C » au lieu de « 68°C ») en fait un autre article.
 */
export function reconnaitreProduit(
  produits: readonly Produit[],
  a: { designation: string; reference: string },
): Produit | null {
  const ref = serre(a.reference);
  const nom = cleTiers(a.designation);
  const M = mots(a.designation);
  const par = (test: (p: Produit) => boolean): Produit | null => {
    const L = produits.filter(test);
    return L.length === 1 ? (L[0] as Produit) : null;
  };
  return (
    (ref ? par((p) => serre(p.ref) === ref) : null) ??
    (nom ? par((p) => cleTiers(p.nom) === nom) : null) ??
    par((p) => {
      const r = serre(p.ref);
      return (
        r.length >= 4 && /\d/.test(r) && a.designation.split(/\s+/).some((m) => serre(m) === r)
      );
    }) ??
    par((p) => {
      const N = mots(p.nom ?? '');
      return (
        N.size >= 2 &&
        [...N].every((m) => M.has(m)) &&
        [...M].every((m) => N.has(m) || !/\d/.test(m))
      );
    })
  );
}

// ───────────── Les factures à vérifier ─────────────

/** Une facture importée dont on ne connaît que le total, avec son fichier à lire. */
export const articlesALire = (f: Facture): boolean =>
  !!f.importee &&
  !!f.fichier?.id &&
  f.lignes?.length === 1 &&
  !f.lignes[0]?.pid &&
  /^Facture importée/.test(f.lignes[0]?.desc ?? '');

/** Vrai si une facture de vente a des articles qui ne sont pas encore reliés au stock. */
export function venteAVerifier(f: Facture, existe: (pid: string) => boolean): boolean {
  if (f.articles) return false;
  if (articlesALire(f)) return true;
  if (f.importee && f.lignes?.length === 1 && /^Facture importée/.test(f.lignes[0]?.desc ?? ''))
    return false;
  return (f.lignes ?? []).some(
    (l) =>
      !(l.pid && existe(l.pid)) &&
      num(l.qte) > 0 &&
      num(l.pu) > 0 &&
      !!l.desc?.trim() &&
      !estPrestation(l.desc) &&
      !estFrais(l.desc),
  );
}

/** Vrai si un achat de marchandises a une facture jointe dont les articles ne sont pas dans le stock. */
export const achatAVerifier = (a: Achat): boolean =>
  !a.articles &&
  !a.produits?.length &&
  a.type !== 'frais' &&
  !!a.justif?.id &&
  buyT(a).ht > 0 &&
  ventilationAchat(a).some((l) => l.compte.startsWith('607'));

/** Les factures dont les articles attendent d'être vérifiés, de la plus ancienne à la plus récente. */
export function articlesAVerifier(d: Dossier): { achats: Achat[]; ventes: Facture[] } {
  const existe = new Set(d.produits.map((p) => p.id));
  const parDate = (a: { date?: string }, b: { date?: string }): number =>
    cmp(a.date ?? '', b.date ?? '');
  return {
    achats: d.achats.filter(achatAVerifier).sort(parDate),
    ventes: d.factures.filter((f) => venteAVerifier(f, (pid) => existe.has(pid))).sort(parDate),
  };
}

// ───────────── La liste proposée ─────────────

/** Une ligne vide, quand un article manque. */
export const articleVide = (): LigneArticle => ({
  designation: '',
  reference: '',
  qte: '1',
  montant: '',
  choix: NOUVEAU_PRODUIT,
  dejaVendu: false,
  cout: '',
});

/** Ce qu'il reste d'un produit pour cette vente : à sa date, et aujourd'hui. */
function disponibles(d: Dossier, f: Facture): Map<string, number> {
  const sien = (l: LigneVente): number => (l.dejaVendu ? 0 : num(l.qte));
  const M = stockAt(d, '9999-12-31');
  const J = stockAt(d, f.date ?? '9999-12-31');
  return new Map(
    d.produits.map((p) => {
      const deja = (f.lignes ?? []).filter((l) => l.pid === p.id).reduce((s, l) => s + sien(l), 0);
      return [p.id, Math.min(M[p.id]?.stock ?? 0, J[p.id]?.stock ?? 0) + deja];
    }),
  );
}

/** Le document à ranger. */
export type DocumentArticles =
  { genre: 'vente'; facture: Facture } | { genre: 'achat'; achat: Achat };

/**
 * La liste à vérifier pour une facture, avec un rangement proposé pour chaque
 * article.
 *
 * Une vente ne sort du stock que s'il en reste assez, à sa date et
 * aujourd'hui. Sinon elle est notée « déjà vendu » : le stock ne devient
 * jamais négatif tout seul.
 *
 * @param lecture ce qui a été lu sur le fichier ; `null` : les lignes déjà enregistrées
 */
export function proposerArticles(
  d: Dossier,
  doc: DocumentArticles,
  lecture: LectureArticles | null,
): { lignes: LigneArticle[]; note: string } {
  const passes = choixPasses(d);
  const produits = new Map(d.produits.map((p) => [p.id, p]));
  const choisir = (designation: string, reference: string): ChoixArticle => {
    const connu = passes.get(cleTiers(designation));
    if (connu) return connu;
    const p = reconnaitreProduit(d.produits, { designation, reference });
    if (p) return p.id;
    if (connu === PAS_UN_ARTICLE) return PAS_UN_ARTICLE;
    if (doc.genre === 'achat' && estFrais(designation)) return FRAIS_ACHAT;
    return estFrais(designation) || estPrestation(designation) ? PAS_UN_ARTICLE : NOUVEAU_PRODUIT;
  };

  if (doc.genre === 'achat') {
    const a = doc.achat;
    if (!lecture) {
      return {
        note: '',
        lignes: (a.produits ?? []).map((l) => ({
          ...articleVide(),
          designation: l.desc || produits.get(l.pid ?? '')?.nom || '',
          qte: enTexte(num(l.qte)),
          montant: num(l.montant) ? enTexte(num(l.montant)) : '',
          choix: l.pid && produits.has(l.pid) ? l.pid : PAS_UN_ARTICLE,
        })),
      };
    }
    const { lignes, note } = articlesEnEurosHt(lecture, totauxArticles(doc));
    return {
      note,
      lignes: lignes.map((l) => ({
        ...articleVide(),
        designation: l.designation,
        reference: l.reference,
        qte: enTexte(l.qte),
        montant: enTexte(l.montant),
        choix: choisir(l.designation, l.reference),
      })),
    };
  }

  const f = doc.facture;
  const reste = disponibles(d, f);
  /** Prend la quantité dans ce qui reste ; faux s'il n'y en a pas assez. */
  const prendre = (choix: ChoixArticle, qte: number): boolean => {
    const dispo = reste.get(choix) ?? 0;
    if (dispo < qte) return false;
    reste.set(choix, dispo - qte);
    return true;
  };
  const estProduit = (c: ChoixArticle): boolean => produits.has(c) || c === NOUVEAU_PRODUIT;
  if (!lecture) {
    return {
      note: '',
      lignes: (f.lignes ?? []).map((l) => {
        const range = !!l.pid && produits.has(l.pid);
        const choix = range
          ? (l.pid as string)
          : f.articles === 'ranges'
            ? PAS_UN_ARTICLE
            : choisir(l.desc ?? '', '');
        const sorti = estProduit(choix) && prendre(choix, num(l.qte));
        return {
          ...articleVide(),
          designation: l.desc ?? '',
          qte: enTexte(num(l.qte)),
          montant: enTexte(r2(num(l.qte) * num(l.pu))),
          choix,
          // ce qui a déjà été choisi reste tel quel
          dejaVendu: range ? !!l.dejaVendu : estProduit(choix) && !sorti,
          origine: l,
        };
      }),
    };
  }
  const { lignes, note } = articlesEnEurosHt(lecture, totauxArticles(doc));
  return {
    note,
    lignes: lignes.map((l) => {
      const choix = choisir(l.designation, l.reference);
      return {
        ...articleVide(),
        designation: l.designation,
        reference: l.reference,
        qte: enTexte(l.qte),
        montant: enTexte(l.montant),
        choix,
        dejaVendu: estProduit(choix) && !prendre(choix, l.qte),
      };
    }),
  };
}

/** Le total des articles et ce qu'il en manque pour faire le montant hors taxe de la facture. */
export function totalArticles(
  L: readonly LigneArticle[],
  ht: number,
): { total: number; reste: number } {
  const total = r2(L.reduce((s, l) => s + num(l.montant), 0));
  return { total, reste: r2(ht - total) };
}

/** Vrai si le coût d'achat de ce produit n'est pas connu : sans lui, pas de marge. */
export const coutInconnu = (
  M: Readonly<Record<string, LigneStock>>,
  choix: ChoixArticle,
): boolean => choix === NOUVEAU_PRODUIT || (!!M[choix] && !M[choix].cump);

// ───────────── Enregistrer ─────────────

const pluriel = (n: number, un: string, plusieurs: string): string =>
  `${n} ${n > 1 ? plusieurs : un}`;

/** Crée les produits nouveaux (un seul par nom) et complète le prix ou le coût des autres. */
function rangerProduits(
  d: Dossier,
  L: readonly LigneArticle[],
  genre: GenreArticles,
  nouvelId: () => string,
): { modifications: Modification[]; pid: (l: LigneArticle) => string | null; crees: number } {
  const produits = new Map(d.produits.map((p) => [p.id, p]));
  const parNom = new Map(d.produits.map((p) => [cleTiers(p.nom), p.id]));
  const crees = new Map<string, Omit<Produit, 'id'>>();
  const changes = new Map<string, Partial<Produit>>();
  const M = stockAt(d, '9999-12-31');
  const prix = (l: LigneArticle): number =>
    genre === 'vente' && num(l.qte) ? r2(num(l.montant) / num(l.qte)) : 0;
  const trouves = new Map<LigneArticle, string>();
  for (const l of L) {
    if (l.choix === PAS_UN_ARTICLE || l.choix === FRAIS_ACHAT) continue;
    let id = l.choix;
    if (id === NOUVEAU_PRODUIT) {
      const cle = cleTiers(l.designation);
      id = parNom.get(cle) ?? nouvelId();
      if (!parNom.has(cle)) {
        parNom.set(cle, id);
        crees.set(id, {
          nom: l.designation.trim(),
          ref: l.reference.trim(),
          prixVente: prix(l),
          seuil: 0,
          stockInit: 0,
          coutInit: num(l.cout),
        });
      }
    }
    trouves.set(l, id);
    const neuf = crees.get(id);
    if (neuf) {
      if (!num(neuf.coutInit) && num(l.cout)) neuf.coutInit = num(l.cout);
      continue;
    }
    const p = produits.get(id);
    if (!p) continue;
    const c = { ...changes.get(id) };
    if (!num(p.prixVente) && prix(l) > 0) c.prixVente ??= prix(l);
    if (num(l.cout) && coutInconnu(M, id)) c.coutInit ??= num(l.cout);
    if (Object.keys(c).length) changes.set(id, c);
  }
  return {
    modifications: [
      ...[...crees].map(([id, p]) => remplacer('produits', id, p)),
      ...[...changes].map(([id, c]) => modifier('produits', id, c)),
    ],
    pid: (l) => trouves.get(l) ?? null,
    crees: crees.size,
  };
}

const vide = (l: LigneArticle): boolean => !l.origine && !l.designation.trim() && !num(l.montant);

function refus(L: readonly LigneArticle[]): string {
  if (!L.length) return messagesArticles.vide;
  for (const l of L) {
    if (!l.designation.trim() && l.choix !== PAS_UN_ARTICLE) return messagesArticles.nom;
    if (l.choix !== PAS_UN_ARTICLE && l.choix !== FRAIS_ACHAT && !num(l.qte))
      return messagesArticles.quantite(l.designation.trim());
  }
  return '';
}

/**
 * Enregistre les articles vérifiés d'une facture : les produits nouveaux, puis
 * ses lignes (vente) ou ses entrées en stock (achat).
 *
 * @param nouvelId donne l'identifiant d'un produit à créer
 */
export function rangerArticles(
  d: Dossier,
  doc: DocumentArticles,
  saisie: readonly LigneArticle[],
  nouvelId: () => string,
): ResultatSaisie {
  const L = saisie.filter((l) => !vide(l));
  const message = refus(L);
  if (message) return { ok: false, message };
  const P = rangerProduits(d, L, doc.genre, nouvelId);
  const dit = ['Articles vérifiés'];
  if (P.crees) dit.push(pluriel(P.crees, 'produit créé', 'produits créés'));

  if (doc.genre === 'achat') {
    const produits: ProduitAchete[] = L.flatMap((l): ProduitAchete[] => {
      const pid = P.pid(l);
      const commun = { desc: l.designation.trim(), qte: num(l.qte), montant: r2(num(l.montant)) };
      if (pid) return [{ pid, ...commun }];
      return l.choix === PAS_UN_ARTICLE && commun.montant
        ? [{ pid: null, ...commun, horsStock: true }]
        : [];
    });
    const entres = produits.filter((l) => l.pid).length;
    if (entres) dit.push(pluriel(entres, 'article entré en stock', 'articles entrés en stock'));
    return {
      ok: true,
      modifications: [
        ...P.modifications,
        modifier('achats', doc.achat.id, {
          produits: entres ? produits : [],
          articles: entres ? 'ranges' : 'aucun',
        }),
      ],
      message: dit.join(' · '),
    };
  }

  const f = doc.facture;
  let sortis = 0;
  let notes = 0;
  const lignes = L.map((l): LigneVente => {
    const pid = P.pid(l);
    if (pid && l.dejaVendu) notes++;
    else if (pid) sortis++;
    const suite = {
      pid,
      ...(pid && l.dejaVendu ? { dejaVendu: l.origine?.dejaVendu || true } : {}),
    };
    if (l.origine) {
      const o = { ...l.origine };
      delete o.dejaVendu;
      return { ...o, ...suite };
    }
    const qte = num(l.qte) || 1;
    return {
      desc: l.designation.trim(),
      qte,
      // assez de décimales pour que quantité × prix redonne le montant
      pu: Math.round((num(l.montant) / qte) * 1e6) / 1e6,
      ...suite,
    };
  });
  // le total de la facture ne bouge pas
  const { ht } = invT(f);
  const manque = r2(ht - lignes.reduce((s, l) => s + num(l.qte) * num(l.pu), 0));
  if (manque) lignes.push({ desc: RESTE_FACTURE, qte: 1, pu: manque, pid: null });
  if (sortis) dit.push(pluriel(sortis, 'article sorti du stock', 'articles sortis du stock'));
  if (notes)
    dit.push(pluriel(notes, 'vente notée sans', 'ventes notées sans') + ' toucher au stock');
  return {
    ok: true,
    modifications: [...P.modifications, modifier('factures', f.id, { lignes, articles: 'ranges' })],
    message: dit.join(' · '),
  };
}

/** « Rien pour le stock » : la facture n'est plus proposée, et ce qu'elle y avait mis en sort. */
export const rienPourLeStock = (doc: DocumentArticles): ResultatSaisie => ({
  ok: true,
  modifications: [
    doc.genre === 'vente'
      ? modifier('factures', doc.facture.id, {
          articles: 'aucun',
          ...(doc.facture.lignes?.some((l) => l.pid)
            ? {
                lignes: doc.facture.lignes.map((l) => {
                  const n = { ...l, pid: null };
                  delete n.dejaVendu;
                  return n;
                }),
              }
            : {}),
        })
      : modifier('achats', doc.achat.id, {
          articles: 'aucun',
          ...(doc.achat.produits?.length ? { produits: [] } : {}),
        }),
  ],
  message: messagesArticles.rien,
});

// ───────────── Des ventes « déjà vendu » dont l'achat est arrivé ─────────────

/** Des ventes d'un produit notées « déjà vendu », alors qu'un achat plus ancien est dans le stock. */
export interface VentesASortir {
  p: Produit;
  qte: number;
  ventes: { f: Facture; rang: number; qte: number }[];
}

/**
 * Les ventes à faire sortir du stock : sans cela, le stock compterait des
 * articles déjà partis, et le bénéfice serait trop haut.
 */
export function ventesASortir(d: Dossier): VentesASortir[] {
  const M = stockAt(d, '9999-12-31');
  const entrees = new Map<string, string>();
  for (const a of d.achats)
    for (const e of entreesAchat(a, (pid) => !!M[pid])) {
      const avant = entrees.get(e.pid);
      if (a.date && (!avant || a.date < avant)) entrees.set(e.pid, a.date);
    }
  return d.produits.flatMap((p) => {
    const depuis = entrees.get(p.id);
    let reste = M[p.id]?.stock ?? 0;
    if (!depuis || reste <= 0) return [];
    const ventes = d.factures
      .flatMap((f) =>
        (f.lignes ?? [])
          .map((l, rang) => ({ f, rang, l, qte: num(l.qte) }))
          .filter(
            ({ l, qte }) =>
              l.pid === p.id && l.dejaVendu === true && qte > 0 && (f.date ?? '') >= depuis,
          ),
      )
      .sort((a, b) => cmp(a.f.date ?? '', b.f.date ?? ''))
      .filter(({ qte }) => {
        if (qte > reste) return false;
        reste -= qte;
        return true;
      })
      .map(({ f, rang, qte }) => ({ f, rang, qte }));
    return ventes.length ? [{ p, ventes, qte: r2(ventes.reduce((s, v) => s + v.qte, 0)) }] : [];
  });
}

/** Répond à cette proposition : sortir ces ventes du stock, ou garder « déjà vendu » pour de bon. */
export function sortirDuStock(x: VentesASortir, oui: boolean): ResultatSaisie {
  const parFacture = new Map<Facture, Set<number>>();
  for (const v of x.ventes) parFacture.set(v.f, (parFacture.get(v.f) ?? new Set()).add(v.rang));
  return {
    ok: true,
    modifications: [...parFacture].map(([f, rangs]) =>
      modifier('factures', f.id, {
        lignes: (f.lignes ?? []).map((l, i) => {
          if (!rangs.has(i)) return l;
          const n = { ...l };
          if (oui) delete n.dejaVendu;
          else n.dejaVendu = 'confirme';
          return n;
        }),
      }),
    ),
    message: oui
      ? `${x.p.nom ?? 'Produit'} : ${enTexte(x.qte)} sorti${x.qte > 1 ? 's' : ''} du stock`
      : 'Ton stock ne change pas',
  };
}

// ───────────── L'histoire d'un produit ─────────────

export interface VenteProduit {
  f: Facture;
  qte: number;
  /** Prix de vente d'une unité, hors taxe. */
  pu: number;
  ca: number;
  /** Au coût moyen du produit ; `null` si son coût n'est pas connu. */
  marge: number | null;
  /** N'est pas sortie du stock. */
  dejaVendu: boolean;
}

export interface EntreeProduit {
  a: Achat;
  qte: number;
  /** Coût d'une unité, douane comprise. */
  unitaire: number;
  cout: number;
}

export interface HistoriqueProduit {
  m: LigneStock;
  /** De la plus récente à la plus ancienne. */
  ventes: VenteProduit[];
  entrees: EntreeProduit[];
  vendus: number;
  ca: number;
  /** `null` si le coût d'achat n'est pas connu. */
  marge: number | null;
}

/** Tout ce qui est entré et sorti d'un produit (`null` s'il n'existe pas). */
export function historiqueProduit(d: Dossier, id: string): HistoriqueProduit | null {
  const m = stockAt(d, '9999-12-31')[id];
  if (!m) return null;
  const recent = (a: string | undefined, b: string | undefined): number => cmp(b ?? '', a ?? '');
  const ventes = d.factures
    .flatMap((f) =>
      (f.lignes ?? [])
        .filter((l) => l.pid === id && num(l.qte))
        .map((l): VenteProduit => {
          const qte = num(l.qte);
          const ca = r2(qte * num(l.pu));
          return {
            f,
            qte,
            pu: num(l.pu),
            ca,
            marge: m.cump ? r2(ca - qte * m.cump) : null,
            dejaVendu: !!l.dejaVendu,
          };
        }),
    )
    .sort((a, b) => recent(a.f.date, b.f.date));
  const entrees = d.achats
    .flatMap((a) =>
      entreesAchat(a, (pid) => pid === id).length
        ? entreesAchat(a, (pid) => pid === id || d.produits.some((p) => p.id === pid))
            .filter((e) => e.pid === id)
            .map((e): EntreeProduit => ({
              a,
              qte: e.qte,
              cout: r2(e.cout),
              unitaire: e.cout / e.qte,
            }))
        : [],
    )
    .sort((a, b) => recent(a.a.date, b.a.date));
  return {
    m,
    ventes,
    entrees,
    vendus: r2(ventes.reduce((s, v) => s + v.qte, 0)),
    ca: r2(ventes.reduce((s, v) => s + v.ca, 0)),
    marge: m.cump ? m.marge : null,
  };
}

/** Ce que dit la carte des articles à vérifier. */
export function phraseArticles(n: { achats: number; ventes: number }): string {
  return [
    n.achats && pluriel(n.achats, "facture d'achat", "factures d'achat"),
    n.ventes && pluriel(n.ventes, 'facture de vente', 'factures de vente'),
  ]
    .filter(Boolean)
    .join(' et ');
}

/** Ce qui manque ou dépasse, en clair (vide si le compte est bon). */
export function phraseReste(genre: GenreArticles, reste: number): string {
  if (!reste) return '';
  if (reste < 0) return `Les articles dépassent le total de ${eur(-reste)} : vérifie les montants.`;
  return genre === 'vente'
    ? `${eur(reste)} de la facture sans détail : ils ne vont pas dans le stock.`
    : `${eur(reste)} de la facture sans détail : ils sont ajoutés au coût des articles.`;
}

/** Le fichier où lire les articles d'un document, s'il en a un. */
export const fichierArticles = (doc: DocumentArticles): FichierJoint | null =>
  (doc.genre === 'vente' ? doc.facture.fichier : doc.achat.justif) ?? null;

/** Vrai si les articles d'un document sont à lire sur son fichier : rien n'est encore écrit. */
export const fichierALire = (doc: DocumentArticles): boolean =>
  doc.genre === 'vente'
    ? articlesALire(doc.facture)
    : !doc.achat.produits?.length && !!doc.achat.justif?.id;

/** Les totaux d'un document : ceux que ses articles doivent faire. */
export function totauxArticles(doc: DocumentArticles): Required<RepereMontants> & { ht: number } {
  if (doc.genre === 'vente') return invT(doc.facture);
  // les prix des articles sont ceux de la facture, même si sa TVA n'est pas toute déduite
  const t = factureAchat(doc.achat);
  return { ht: t.ht, ttc: r2(t.ht + t.tva) };
}

/** « Aucune ne concerne le stock » : plus aucune de ces factures n'est proposée. */
export const toutEcarter = (docs: readonly DocumentArticles[]): ResultatSaisie => ({
  ok: true,
  modifications: docs.flatMap((doc) => {
    const r = rienPourLeStock(doc);
    return r.ok ? r.modifications : [];
  }),
  message:
    docs.length > 1 ? `${docs.length} factures écartées du stock` : 'Facture écartée du stock',
});
