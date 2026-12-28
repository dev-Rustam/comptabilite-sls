/**
 * Une facture ou un devis dessiné avec le modèle de la société (v2).
 *
 * Même contenu que la présentation d'origine : numéro, dates, identité des deux
 * parties, quantité, désignation, prix unitaire hors taxe, taux et montant de
 * la TVA ne se désactivent pas (article 242 nonies A de l'annexe II au CGI,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000050811276).
 */
import { frDate } from '../dates';
import type { LogoPdf } from '../image';
import {
  type ColonneModele,
  MENTIONS,
  type ModeleFacture,
  POLICES,
  encreModele,
  encreSur,
  estParticulier,
  rvb,
} from '../modele-facture';
import { num, type Nombre } from '../nombres';
import { montantPdf } from '../texte';
import { invT } from '../totaux';
import type { ConfigSociete, Devis, Facture } from '../types';
import { ecrivable } from './facture-lisible';
import type { Couleur, FabriquePdf, ResultatPdf } from './surface';

/** Une partie de la facture qu'on peut régler : l'aperçu la rend cliquable. */
export type ZoneFacture =
  | 'logo'
  | 'societe'
  | 'titre'
  | 'client'
  | 'tableau'
  | 'totaux'
  | 'reglement'
  | 'message'
  | 'mentions';

/** La place d'une zone, en millimètres depuis le coin en haut à gauche de sa page. */
export interface PlaceZone {
  zone: ZoneFacture;
  page: number;
  x: number;
  y: number;
  l: number;
  h: number;
}

export type FactureDessinee = Extract<ResultatPdf, { ok: true }> & { zones: PlaceZone[] };

export interface FactureADessiner {
  cfg: ConfigSociete;
  modele: ModeleFacture;
  f: Facture | Devis;
  isDev?: boolean;
  logo?: LogoPdf | null;
}

const PAGE = 210;
const GAUCHE = 15;
const DROITE = 195;
const LARGEUR = DROITE - GAUCHE;
const HAUT = 14;
/** Bas de la zone écrite ; le numéro de page est en dessous. */
const BAS = 284;
const LOGO_HAUTEUR_MAX = 38;
const LIGNE = 4.6;

const NOIR: Couleur = [0, 0, 0];
const GRIS: Couleur = [95, 95, 95];
const FILET: Couleur = [215, 215, 215];

const LIBRE = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });
const nombre = (n: Nombre): string => ecrivable(LIBRE.format(num(n)));
const euros = (n: Nombre): string => montantPdf(n) + ' €';

/** Une couleur éclaircie : `part` de la couleur, le reste en blanc. */
const teinte = (c: Couleur, part: number): Couleur => [
  Math.round(255 - (255 - c[0]) * part),
  Math.round(255 - (255 - c[1]) * part),
  Math.round(255 - (255 - c[2]) * part),
];

/** La taille du logo sur la page : la largeur choisie, réduite si l'image est très haute. */
export function tailleLogo(logo: LogoPdf, largeur: number): { l: number; h: number } {
  const h = (largeur * logo.hauteur) / logo.largeur;
  return h > LOGO_HAUTEUR_MAX
    ? { l: (LOGO_HAUTEUR_MAX * logo.largeur) / logo.hauteur, h: LOGO_HAUTEUR_MAX }
    : { l: largeur, h };
}

export function dessinerFacture(
  nouveau: FabriquePdf,
  { cfg, modele: M, f, isDev = false, logo = null }: FactureADessiner,
): FactureDessinee {
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const police = POLICES[M.police];
  const couleur = rvb(M.couleur);
  const surCouleur = encreSur(couleur);
  const accent = encreModele(couleur);
  const zones: PlaceZone[] = [];
  let page = 1;
  let y = HAUT;

  const style = (taille: number, gras = false, encre: Couleur = NOIR): void => {
    P.setFont(police, gras ? 'bold' : 'normal');
    P.setFontSize(taille);
    P.setTextColor(...encre);
  };
  const zone = (nom: ZoneFacture, x: number, haut: number, l: number, bas: number): void => {
    if (bas > haut) zones.push({ zone: nom, page, x, y: haut, l, h: bas - haut });
  };
  const nouvellePage = (): void => {
    P.addPage();
    page++;
    y = 20;
  };
  /** Passe à la page suivante s'il ne reste pas cette hauteur. */
  const place = (hauteur: number): boolean => {
    if (y + hauteur <= BAS) return false;
    nouvellePage();
    return true;
  };
  const couper = (t: string, largeur: number): string[] => P.splitTextToSize(ecrivable(t), largeur);
  /** Écrit des lignes l'une sous l'autre, contre un bord. */
  const bloc = (lignes: readonly string[], cote: 'gauche' | 'droite', x: number, pas: number) => {
    for (const l of lignes) {
      P.text(l, x, y, cote === 'droite' ? { align: 'right' } : undefined);
      y += pas;
    }
  };

  // ── en haut : la société d'un côté, le titre de l'autre, le logo où on l'a mis
  const societeCote = M.titrePlace === 'droite' ? 'gauche' : 'droite';
  const image = logo && M.logo ? { logo, ...tailleLogo(logo, M.logoLargeur) } : null;
  const largeurColonne = image && M.logoPlace === 'centre' ? (LARGEUR - image.l) / 2 - 5 : 86;
  const xDe = (cote: 'gauche' | 'droite'): number => (cote === 'gauche' ? GAUCHE : DROITE);
  const logoAvecNom = image && M.logoPlace === societeCote;
  const logoAvecTitre = image && M.logoPlace === M.titrePlace;

  style(16, true);
  const nom = couper(cfg.nom || 'Ma société', largeurColonne);
  const titre = isDev ? 'DEVIS' : 'FACTURE';
  style(10);
  const numero = couper('N° ' + (f.numero ?? ''), largeurColonne);
  const hauteurNom = logoAvecNom ? image.h : nom.length * 6.6;
  const hauteurTitre = (logoAvecTitre ? image.h + 5 : 0) + 8 + numero.length * LIGNE;
  const tete = Math.max(hauteurNom, hauteurTitre, image ? image.h : 0);
  const bandeau = M.entete === 'bandeau';
  const encreTete = bandeau ? surCouleur : NOIR;
  if (bandeau) {
    P.setFillColor(...couleur);
    P.rect(0, 0, PAGE, HAUT + tete + 6, 'F');
  }
  if (image) {
    const x =
      M.logoPlace === 'centre'
        ? (PAGE - image.l) / 2
        : M.logoPlace === 'gauche'
          ? GAUCHE
          : DROITE - image.l;
    if (bandeau && M.logoFond) {
      // un logo foncé resterait illisible sur l'aplat : il est posé sur du blanc
      P.setFillColor(255, 255, 255);
      P.roundedRect(x - 2, HAUT - 2, image.l + 4, image.h + 4, 1.5, 1.5, 'F');
    }
    try {
      P.addImage(image.logo.donnees, image.logo.format, x, HAUT, image.l, image.h, 'logo', 'FAST');
      zone('logo', x, HAUT, image.l, HAUT + image.h);
    } catch {
      // une image abîmée n'empêche pas de sortir la facture
    }
  }
  if (!logoAvecNom) {
    style(16, true, encreTete);
    y = HAUT + 5;
    bloc(nom, societeCote, xDe(societeCote), 6.6);
  }
  style(20, true, bandeau ? surCouleur : accent);
  y = HAUT + 6 + (logoAvecTitre ? image.h + 5 : 0);
  const hautTitre = y - 6;
  bloc([titre], M.titrePlace, xDe(M.titrePlace), 6.4);
  style(10, true, encreTete);
  bloc(numero, M.titrePlace, xDe(M.titrePlace), LIGNE);

  // ── sous le titre : l'identité de la société et les dates
  const sousTete = HAUT + tete + (bandeau ? 13 : 5);
  y = sousTete;
  if (logoAvecNom) {
    style(11, true);
    bloc(nom, societeCote, xDe(societeCote), 5);
  }
  style(9, false, GRIS);
  for (const l of [
    cfg.forme,
    cfg.adr,
    cfg.ville,
    cfg.siret ? 'SIRET ' + cfg.siret : '',
    cfg.tvai ? 'TVA ' + cfg.tvai : '',
    cfg.mail,
  ])
    if (l) bloc(couper(l, 86), societeCote, xDe(societeCote), 4.3);
  const finSociete = y;
  const xBloc = (cote: 'gauche' | 'droite'): number => (cote === 'gauche' ? GAUCHE : DROITE - 86);
  zone('societe', xBloc(societeCote), logoAvecNom ? sousTete - 4 : HAUT, 86, finSociete);

  y = sousTete;
  style(10);
  const fin = isDev ? (f as Devis).validite : (f as Facture).echeance;
  const dates = [
    'Date : ' + frDate(f.date),
    fin ? (isDev ? "Valable jusqu'au " : 'Échéance : ') + frDate(fin) : '',
  ].filter(Boolean);
  bloc(dates, M.titrePlace, xDe(M.titrePlace), 5);
  zone('titre', xBloc(M.titrePlace), hautTitre, 86, y - 2);
  y = Math.max(y, finSociete);

  // ── le client
  y = Math.max(y + 7, 50);
  const xClient = M.clientPlace === 'droite' ? 115 : GAUCHE;
  const hautClient = y - 4;
  style(9, true, accent);
  P.text(isDev ? 'Client' : 'Facturé à', xClient, y);
  y += 5.5;
  style(11, true);
  bloc(couper(f.client ?? '', 80), 'gauche', xClient, 5);
  style(10);
  for (const l of [
    ...(f.clientAdr ?? '').split('\n'),
    f.clientSiret ? 'SIREN ' + f.clientSiret.slice(0, 9) : '',
    f.clientTva ? 'TVA ' + f.clientTva : '',
  ])
    if (l.trim()) bloc(couper(l, 80), 'gauche', xClient, LIGNE);
  zone('client', xClient - 2, hautClient, 84, y - 2);
  y += 7;

  // ── le tableau
  const cles: ColonneModele[] = [
    'desc',
    'qte',
    'pu',
    ...(M.colonneTva ? ['tva' as const] : []),
    'total',
  ];
  const mini: Record<ColonneModele, number> = { desc: 0, qte: 18, pu: 30, tva: 16, total: 32 };
  style(9.5, true);
  const largeurs = cles.map((c) =>
    c === 'desc' ? 0 : Math.min(42, Math.max(mini[c], P.getTextWidth(ecrivable(M.titres[c])) + 5)),
  );
  largeurs[0] = LARGEUR - largeurs.reduce((s, l) => s + l, 0);
  const bords = largeurs.map(
    (_, i) => GAUCHE + largeurs.slice(0, i + 1).reduce((s, l) => s + l, 0),
  );
  /** Le texte d'une case : la désignation à gauche, les nombres à droite. */
  const cellule = (t: string | string[], i: number): void => {
    if (i === 0) P.text(t, GAUCHE + 2, y);
    else P.text(t, (bords[i] as number) - 2, y, { align: 'right' });
  };
  const aplat = M.tableau !== 'lignes';
  let hautTableau = 0;
  const entetes = (): void => {
    style(9.5, true, aplat ? surCouleur : accent);
    const titres = cles.map((c, i) => couper(M.titres[c], (largeurs[i] as number) - 4));
    const h = Math.max(...titres.map((t) => t.length)) * 4.2 + 3.8;
    hautTableau = y - 5;
    if (aplat) {
      P.setFillColor(...couleur);
      P.rect(GAUCHE, y - 5, LARGEUR, h, 'F');
    }
    titres.forEach((t, i) => cellule(t, i));
    y += h - 5;
    if (!aplat) {
      P.setDrawColor(...accent);
      P.setLineWidth(0.5);
      P.line(GAUCHE, y, DROITE, y);
    }
    y += 5.5;
  };
  /** Page suivante : le tableau y reprend avec ses titres. */
  const suite = (hauteur: number): void => {
    if (y + hauteur <= BAS) return;
    zone('tableau', GAUCHE, hautTableau, LARGEUR, y - 3);
    nouvellePage();
    entetes();
  };
  place(24);
  entetes();
  const pale = teinte(couleur, 0.14);
  (f.lignes ?? []).forEach((l, rang) => {
    style(9.5);
    const desc = couper(l.desc || '', (largeurs[0] as number) - 4);
    const cases: Record<Exclude<ColonneModele, 'desc'>, string> = {
      qte: nombre(l.qte),
      pu: euros(l.pu),
      tva: nombre(f.taux ?? 20) + ' %',
      total: euros(num(l.qte) * num(l.pu)),
    };
    const lignes = desc.length ? desc : [''];
    // une ligne courte ne se coupe pas entre deux pages
    suite(Math.min(lignes.length, 6) * LIGNE + 1);
    lignes.forEach((texte, k) => {
      suite(LIGNE);
      if (M.tableau === 'zebre' && rang % 2) {
        P.setFillColor(...pale);
        const plus = k === lignes.length - 1 ? 1.6 : 0;
        P.rect(GAUCHE, y - 4, LARGEUR, LIGNE + plus, 'F');
      }
      style(9.5);
      cellule(texte, 0);
      if (k === 0)
        cles.forEach((c, i) => {
          if (c !== 'desc') cellule(cases[c], i);
        });
      y += LIGNE;
    });
    if (M.tableau !== 'zebre') {
      P.setDrawColor(...FILET);
      P.setLineWidth(0.2);
      P.line(GAUCHE, y - 2.6, DROITE, y - 2.6);
    }
    y += 1.6;
  });
  zone('tableau', GAUCHE, hautTableau, LARGEUR, y - 3);
  y += 4;

  // ── les totaux à droite, le règlement à gauche
  const montre = (cle: (typeof MENTIONS)[number]['cle']): string => {
    const m = MENTIONS.find((x) => x.cle === cle);
    const r = M[cle];
    if (!m || !r.actif || (m.factureSeule && isDev)) return '';
    if (estParticulier(f) && !r.particuliers) return '';
    return cle === 'iban' ? (cfg.iban ? 'IBAN ' + cfg.iban : '') : r.texte.trim();
  };
  const t = invT(f);
  style(9);
  const reglement = [montre('conditions'), montre('iban')]
    .filter(Boolean)
    .flatMap((x) => couper(x, 92));
  const hauteurReglement = reglement.length ? 6 + reglement.length * 4.3 : 0;
  place(Math.min(Math.max(hauteurReglement, 26), 200));
  const hautTotaux = y - 4;
  const X = 122;
  for (const [libelle, montant] of [
    ['Total HT', t.ht],
    ['TVA ' + nombre(f.taux ?? 20) + ' %', t.tva],
  ] as const) {
    style(10);
    P.text(libelle, X, y);
    P.text(euros(montant), DROITE - 2, y, { align: 'right' });
    y += 6;
  }
  if (aplat) {
    P.setFillColor(...couleur);
    P.rect(X - 3, y - 4, DROITE - X + 3, 9, 'F');
  } else {
    P.setDrawColor(...accent);
    P.setLineWidth(0.5);
    P.line(X - 3, y - 3.6, DROITE, y - 3.6);
  }
  style(12, true, aplat ? surCouleur : accent);
  P.text('Total TTC', X, y + 2);
  P.text(euros(t.ttc), DROITE - 2, y + 2, { align: 'right' });
  const finTotaux = y + 5;
  zone('totaux', X - 3, hautTotaux, DROITE - X + 3, finTotaux);
  y = hautTotaux + 4;
  if (reglement.length) {
    style(9, true, accent);
    P.text('Règlement', GAUCHE, y);
    y += 5;
    style(9);
    bloc(reglement, 'gauche', GAUCHE, 4.3);
    zone('reglement', GAUCHE - 2, hautTotaux, 98, y - 1);
  }
  y = Math.max(y, finTotaux) + 7;

  // ── la signature d'un devis, puis le mot de la fin
  if (isDev) {
    place(24);
    style(9);
    P.text('Bon pour accord (date, signature et cachet) :', 120, y);
    P.setDrawColor(...FILET);
    P.setLineWidth(0.2);
    P.rect(120, y + 3, 75, 16);
    y += 26;
  }
  const mot = montre('message');
  if (mot) {
    style(10, true, accent);
    const lignes = couper(mot, LARGEUR);
    place(lignes.length * 5);
    const haut = y - 4;
    bloc(lignes, 'gauche', GAUCHE, 5);
    zone('message', GAUCHE - 2, haut, LARGEUR + 4, y - 2);
    y += 3;
  }

  // ── en bas de la dernière page : les mentions, puis l'identité de la société
  style(8, false, GRIS);
  const mentions = [
    // mention de la v1, reprise telle quelle
    num(f.taux ?? 20) === 0 ? 'Exonération de TVA, article 262 I du CGI (exportation).' : '',
    montre('penalites'),
    montre('escompte'),
  ].filter(Boolean);
  const identite = [
    cfg.nom,
    cfg.forme,
    cfg.rcs ? 'RCS ' + cfg.rcs : '',
    cfg.siret ? 'SIRET ' + cfg.siret : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const pied = [...mentions, identite].filter(Boolean).flatMap((x) => couper(x, LARGEUR));
  if (pied.length) {
    const h = pied.length * 3.6;
    if (y + h > BAS) nouvellePage();
    y = BAS - h + 3;
    bloc(pied, 'gauche', GAUCHE, 3.6);
    if (mentions.length) zone('mentions', GAUCHE - 2, BAS - h, LARGEUR + 4, y - 2);
  }

  // ── les numéros de page, seulement s'il y en a plusieurs
  if (page > 1)
    for (let n = 1; n <= page; n++) {
      P.setPage(n);
      style(8, false, GRIS);
      P.text(`Page ${n}/${page}`, DROITE, 291, { align: 'right' });
    }
  return {
    ok: true,
    nom: (isDev ? 'Devis ' : 'Facture ') + (f.numero ?? '') + '.pdf',
    pdf: P,
    zones,
  };
}
