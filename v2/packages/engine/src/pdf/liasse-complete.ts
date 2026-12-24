/**
 * La liasse complète en PDF : les sept tableaux 2033-A à 2033-G, un par page,
 * avec le numéro de chaque case du formulaire officiel. Ajouté par la v2.
 */
import { liasseComplete, messagesLiasseComplete } from '../liasse';
import {
  type BlocTableau,
  type CelluleTableau,
  type TableauLiasse,
  enteteLiasse,
  tableauxLiasse,
} from '../liasse-tableaux';
import type { Dossier } from '../types';
import { ecrivable } from './facture-lisible';
import type { FabriquePdf, ResultatPdf } from './surface';

const GAUCHE = 12;
const DROITE = 198;
const BAS = 284;
const LIGNE = 4.7;

/** Largeur des montants selon le nombre de colonnes : le libellé prend le reste. */
const largeurMontant = (colonnes: number): number =>
  colonnes > 4 ? 21 : colonnes > 3 ? 24 : colonnes > 2 ? 29 : 32;

export function liasseCompletePdf(nouveau: FabriquePdf, d: Dossier, annee: number): ResultatPdf {
  const L = liasseComplete(d, annee);
  if (!L) return { ok: false, erreur: messagesLiasseComplete.avant };
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const E = enteteLiasse(d, annee);
  let y = 0;
  const style = (taille: number, gras = false, gris = false): void => {
    P.setFont('helvetica', gras ? 'bold' : 'normal');
    P.setFontSize(taille);
    P.setTextColor(gris ? 110 : 0);
  };
  const droite = (t: string, x: number): void => {
    P.text(ecrivable(t), x, y, { align: 'right' });
  };
  /** Un texte sur une ligne, coupé s'il est trop long. */
  const ligne = (t: string, x: number, largeur: number): void => {
    const [debut = '', suite] = P.splitTextToSize(ecrivable(t), largeur);
    P.text(suite === undefined ? debut : debut.replace(/.$/, '') + '…', x, y);
  };

  const entete = (T: TableauLiasse, suite: boolean): void => {
    y = 15;
    style(13, true);
    ligne(`2033-${T.lettre} · ${T.titre}${suite ? ' (suite)' : ''}`, GAUCHE, 150);
    style(8, false, true);
    droite('Régime simplifié, modèle 2026', DROITE);
    y += 5.5;
    style(8.5);
    ligne(
      [E.nom, E.siret && 'SIRET ' + E.siret, E.adresse].filter(Boolean).join(' · '),
      GAUCHE,
      DROITE - GAUCHE,
    );
    y += 4.5;
    ligne(
      `Exercice clos le ${E.cloture} · durée ${E.duree} mois` +
        (E.precedente ? ` · exercice précédent ${E.precedente} mois` : ''),
      GAUCHE,
      DROITE - GAUCHE,
    );
    y += 3;
    P.setDrawColor(190);
    P.setLineWidth(0.3);
    P.line(GAUCHE, y, DROITE, y);
    y += 7;
  };
  const place = (T: TableauLiasse, hauteur: number): void => {
    if (y + hauteur <= BAS) return;
    P.addPage();
    entete(T, true);
  };

  const titres = (b: BlocTableau, largeur: number): void => {
    P.setFillColor(228, 247, 236);
    P.rect(GAUCHE, y - 4.2, DROITE - GAUCHE, 6, 'F');
    style(9, true);
    ligne(b.titre, GAUCHE + 1.5, DROITE - GAUCHE - largeur * b.colonnes.length - 3);
    style(6.8, true);
    b.colonnes.forEach((c, i) => {
      droite(c, DROITE - 1.5 - largeur * (b.colonnes.length - 1 - i));
    });
    y += 6.5;
  };
  const cellule = (
    c: CelluleTableau | null,
    bord: number,
    largeur: number,
    gras: boolean,
  ): void => {
    if (!c) return;
    if (c.no) {
      style(6, false, true);
      ligne(c.no, bord - largeur + 2, 9);
    }
    style(8.5, gras);
    droite(c.texte || (gras ? '0' : ''), bord);
  };
  const bloc = (T: TableauLiasse, b: BlocTableau): void => {
    const largeur = largeurMontant(b.colonnes.length);
    const reste = DROITE - GAUCHE - largeur * b.colonnes.length;
    place(T, 6.5 + 3 * LIGNE);
    titres(b, largeur);
    for (const l of b.lignes) {
      // une case « dont » vide n'apprend rien
      if (l.genre === 'dont' && l.cellules.every((c) => !c?.texte)) continue;
      if (y + LIGNE > BAS) {
        place(T, LIGNE);
        titres(b, largeur);
      }
      const total = l.genre === 'total';
      style(l.genre === 'dont' ? 7.5 : 8.5, total, l.genre === 'dont');
      const retrait = l.genre === 'dont' ? 5 : 1.5;
      ligne(l.libelle, GAUCHE + retrait, reste - retrait - 1);
      l.cellules.forEach((c, i) => {
        cellule(c, DROITE - 1.5 - largeur * (b.colonnes.length - 1 - i), largeur, total);
      });
      if (total) {
        P.setDrawColor(200);
        P.setLineWidth(0.2);
        P.line(GAUCHE, y + 1.3, DROITE, y + 1.3);
      }
      y += LIGNE;
    }
    y += 4;
  };

  tableauxLiasse(d, L).forEach((T, rang) => {
    if (rang) P.addPage();
    entete(T, false);
    if (T.dispense || T.neant) {
      style(10, true);
      ligne(T.dispense ? 'Ce tableau n’est pas à remplir.' : 'Néant', GAUCHE, 180);
      y += 6;
      style(9);
      if (T.dispense) ligne(T.dispense, GAUCHE, DROITE - GAUCHE);
      return;
    }
    for (const b of T.blocs) bloc(T, b);
    for (const f of T.fiches) {
      const champs = f.champs.filter(([, v]) => v);
      place(T, 6 + LIGNE * Math.ceil(champs.length / 2));
      style(9.5, true);
      ligne(f.titre, GAUCHE, DROITE - GAUCHE);
      y += 5.5;
      champs.forEach(([k, v], i) => {
        const x = i % 2 ? GAUCHE + 94 : GAUCHE;
        style(7.5, false, true);
        ligne(k, x, 38);
        style(8.5);
        ligne(v, x + 38, 54);
        if (i % 2 || i === champs.length - 1) y += LIGNE;
      });
      y += 4;
    }
  });
  y += 6;
  if (y + 12 > BAS) {
    P.addPage();
    y = 20;
  }
  style(8, false, true);
  for (const l of P.splitTextToSize(
    ecrivable(
      'Liasse préparée à partir de la comptabilité tenue dans le logiciel. Le logiciel ne l’envoie pas aux impôts : à relire, puis à transmettre par internet, par toi ou par ton expert-comptable.',
    ),
    DROITE - GAUCHE,
  )) {
    P.text(l, GAUCHE, y);
    y += 4;
  }
  return { ok: true, nom: `liasse-2033-${annee}.pdf`, pdf: P };
}
