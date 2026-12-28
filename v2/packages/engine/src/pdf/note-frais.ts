/**
 * La feuille de note de frais en PDF (nouveau, absent de la v1). Elle prend le
 * logo, la couleur et la police du modèle de facture de la société.
 */
import { frDate } from '../dates';
import type { FeuilleFrais, LigneFeuille, TableauFeuille } from '../feuille-frais';
import type { LogoPdf } from '../image';
import { type ModeleFacture, POLICES, completerModele, encreModele, rvb } from '../modele-facture';
import { cleTiers, montantPdf } from '../texte';
import type { ConfigSociete } from '../types';
import { ecrivable } from './facture-lisible';
import { tailleLogo } from './facture-modele';
import type { Couleur, FabriquePdf, ResultatPdf } from './surface';

export interface FeuilleADessiner {
  cfg: ConfigSociete;
  feuille: FeuilleFrais;
  /** Le modèle de facture de la société, si elle en a un. */
  modele?: ModeleFacture | null;
  logo?: LogoPdf | null;
}

const PAGE = { l: 210, h: 297 };
const GAUCHE = 15;
const DROITE = 195;
const LARGEUR = DROITE - GAUCHE;
/** Bas de la zone écrite, au-dessus de la bande de couleur. */
const BAS = 278;
const BANDE = 6;
const LIGNE = 4.4;
/** Bords des cinq colonnes : date, texte, quantité, prix, total. */
const BORDS = [GAUCHE, 40, 122, 140, 168, DROITE] as const;

const NOIR: Couleur = [0, 0, 0];
const GRIS: Couleur = [95, 95, 95];
const FILET: Couleur = [215, 215, 215];
const FOND: Couleur = [246, 248, 247];

const LIBRE = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });
const nombre = (n: number): string => ecrivable(LIBRE.format(n));
const euros = (n: number): string => montantPdf(n) + ' €';

/** « 04/04/2026 à 12:00 », ou la date seule si l'heure manque. */
const moment = (t: string): string => {
  const [jour = '', heure = ''] = t.split('T');
  return jour ? frDate(jour) + (heure ? ' à ' + heure.slice(0, 5) : '') : '';
};

export function noteFraisPdf(
  nouveau: FabriquePdf,
  { cfg, feuille: F, modele, logo = null }: FeuilleADessiner,
): ResultatPdf {
  if (!F.tableaux.length) return { ok: false, erreur: 'Choisis au moins une dépense' };
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const M = modele ?? completerModele();
  const police = POLICES[M.police];
  const couleur = rvb(M.couleur);
  const accent = encreModele(couleur);
  let y = 0;
  let pages = 1;

  const style = (taille: number, gras = false, encre: Couleur = NOIR): void => {
    P.setFont(police, gras ? 'bold' : 'normal');
    P.setFontSize(taille);
    P.setTextColor(...encre);
  };
  const couper = (t: string, largeur: number): string[] => P.splitTextToSize(ecrivable(t), largeur);
  const nouvellePage = (): void => {
    P.addPage();
    pages++;
    y = 22;
  };

  // ── le titre à gauche, le logo ou le nom de la société à droite
  style(30, true, accent);
  P.text('Note de frais', GAUCHE, 27);
  const societe = String(cfg.nom ?? '').trim();
  let bas = 30;
  let image = false;
  if (logo && M.logo) {
    const t = tailleLogo(logo, Math.min(M.logoLargeur, 60));
    const k = Math.min(1, 26 / t.h);
    try {
      P.addImage(logo.donnees, logo.format, DROITE - t.l * k, 11, t.l * k, t.h * k, 'logo', 'FAST');
      bas = Math.max(bas, 11 + t.h * k);
      image = true;
    } catch {
      // une image abîmée n'empêche pas de sortir la feuille
    }
  }
  if (!image && societe) {
    style(12, true);
    const L = couper(societe, 78).slice(0, 3);
    L.forEach((l, i) => P.text(l, DROITE, 22 + i * 5.4, { align: 'right' }));
    bas = Math.max(bas, 22 + (L.length - 1) * 5.4);
  }
  y = bas + 5;
  P.setDrawColor(...couleur);
  P.setLineWidth(0.8);
  P.line(GAUCHE, y, DROITE, y);
  y += 5.5;
  const identite = [image ? societe : '', cfg.siret ? 'SIRET ' + cfg.siret : '']
    .filter(Boolean)
    .join(' · ');
  if (identite) {
    style(9, false, GRIS);
    P.text(couper(identite, LARGEUR)[0] ?? '', GAUCHE, y);
    y += 3;
  }

  // ── le cadre : qui, pourquoi, quand. Un champ vide n'est pas imprimé
  const E = F.entete;
  // les lignes sont coupées à la taille où elles seront écrites
  style(9);
  const champs = (L: readonly (readonly [string, string])[]) =>
    L.filter(([, v]) => v.trim()).map(([n, v]) => [n, couper(v, 52)] as const);
  const gauche = champs([
    ['Nom', F.nom],
    ['Poste', E.poste],
    ['Objet du déplacement', E.objet],
  ]);
  const droite = champs([
    ['Départ', moment(E.depart)],
    ['Retour', moment(E.retour)],
    ['Véhicule', E.vehicule],
  ]);
  const hauteur = (L: typeof gauche): number =>
    L.reduce((s, [, v]) => s + v.length * LIGNE + 1.6, 0);
  const h = Math.max(hauteur(gauche), hauteur(droite)) + 6;
  P.setFillColor(...FOND);
  P.rect(GAUCHE, y, LARGEUR, h, 'F');
  const colonne = (L: typeof gauche, x: number, retrait: number): void => {
    let ligne = y + 6.6;
    for (const [n, v] of L) {
      style(9, false, GRIS);
      P.text(n + ' :', x, ligne);
      style(9);
      P.text(v, x + retrait, ligne);
      ligne += v.length * LIGNE + 1.6;
    }
  };
  colonne(gauche, GAUCHE + 4, 37);
  colonne(droite, 118, 19);
  y += h + 10;

  // ── les tableaux
  const titres = (cle: TableauFeuille['cle']): string[] =>
    cle === 'deplacement'
      ? ['Date', 'Trajet', 'Km', 'Indemnité / km', 'Total']
      : ['Date', 'Description', 'Qté', 'Prix unitaire', 'Total'];
  const cadre = (haut: number, hauteurLigne: number): void => {
    P.setDrawColor(...FILET);
    P.setLineWidth(0.25);
    P.rect(GAUCHE, haut, LARGEUR, hauteurLigne, 'S');
    for (const x of BORDS.slice(1, -1)) P.line(x, haut, x, haut + hauteurLigne);
  };
  const rangee = (cases: readonly (string | string[])[], gras = false): void => {
    const lignes = Math.max(...cases.map((c) => (Array.isArray(c) ? c.length : 1)));
    const taille = lignes * LIGNE + 3;
    cadre(y, taille);
    style(9, gras);
    cases.forEach((c, i) => {
      // les nombres se lisent alignés à droite
      if (i < 2) P.text(c, (BORDS[i] as number) + 2.5, y + 4.7);
      else P.text(c, (BORDS[i + 1] as number) - 2.5, y + 4.7, { align: 'right' });
    });
    y += taille;
  };
  const enTete = (t: TableauFeuille, suite: boolean): void => {
    style(10.5, true, accent);
    P.text(t.titre + (suite ? ' (suite)' : ''), GAUCHE + 2.5, y);
    y += 2.8;
    rangee(titres(t.cle), true);
  };
  const cases = (l: LigneFeuille): (string | string[])[] => [
    frDate(l.date),
    couper(l.texte || '—', BORDS[2] - BORDS[1] - 5),
    nombre(l.quantite),
    l.unite == null
      ? '—'
      : // une indemnité par kilomètre a souvent trois décimales
        Number.isInteger(Math.round(l.unite * 1e6) / 1e4)
        ? euros(l.unite)
        : nombre(l.unite) + ' €',
    euros(l.total),
  ];
  for (const t of F.tableaux) {
    // un titre ne reste jamais seul en bas de page
    if (y + 26 > BAS) nouvellePage();
    enTete(t, false);
    for (const l of t.lignes) {
      const c = cases(l);
      if (y + (c[1] as string[]).length * LIGNE + 3 > BAS) {
        nouvellePage();
        enTete(t, true);
      }
      rangee(c);
    }
    if (y + 8 > BAS) nouvellePage();
    style(9.5, true, accent);
    P.text('Total', BORDS[4] - 2.5, y + 5, { align: 'right' });
    P.text(euros(t.total), DROITE - 2.5, y + 5, { align: 'right' });
    y += 12.5;
  }

  // ── le total, ce qui a déjà été remboursé, la signature
  const reste = Math.round((F.total - F.rembourse) * 100) / 100;
  const bilan: [string, number][] = [
    ['Total', F.total],
    ...(F.rembourse > 0
      ? ([
          ['Déjà remboursé', -F.rembourse],
          ['Reste à rembourser', reste],
        ] as [string, number][])
      : []),
  ];
  if (y + bilan.length * 6.5 + 17 > BAS) nouvellePage();
  for (const [i, [nom, montant]] of bilan.entries()) {
    const fort = i === 0 || i === bilan.length - 1;
    style(fort ? 13 : 10, fort);
    P.text(nom, BORDS[4] - 2.5, y, { align: 'right' });
    P.text(euros(montant), DROITE - 2.5, y, { align: 'right' });
    y += 6.5;
  }
  y += 5;
  style(10, true);
  P.text('Date', GAUCHE + 2.5, y);
  P.text('Signature', 55, y);
  y += 11;
  style(10);
  P.text(frDate(F.jour), GAUCHE + 2.5, y);
  P.setDrawColor(...GRIS);
  P.setLineWidth(0.25);
  P.line(55, y + 0.5, 110, y + 0.5);

  // ── la bande de couleur en bas de chaque page
  for (let n = 1; n <= pages; n++) {
    P.setPage(n);
    P.setFillColor(...couleur);
    P.rect(0, PAGE.h - BANDE, PAGE.l, BANDE, 'F');
    if (pages > 1) {
      style(8, false, GRIS);
      P.text(`Page ${n}/${pages}`, DROITE, PAGE.h - BANDE - 3, { align: 'right' });
    }
  }
  const nom = cleTiers(F.nom).replace(/ /g, '-');
  return { ok: true, nom: `note-de-frais-${nom || 'sans-nom'}-${F.jour}.pdf`, pdf: P };
}
