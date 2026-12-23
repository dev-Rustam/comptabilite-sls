/**
 * Une facture électronique (XML) dessinée en PDF, pour la lire à côté de sa
 * ventilation, l'imprimer ou l'envoyer. Ajouté par la v2.
 */
import { frDate } from '../dates';
import type { FactureLisible, PartieFacture } from '../facture-lisible';
import type { FabriquePdf, ResultatPdf } from './surface';

/** Caractères que la police du PDF sait écrire en plus du latin (page de codes 1252). */
const PERMIS = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const REMPLACES: Readonly<Record<string, string>> = { '→': '->', '≥': '>=', '≤': '<=', '−': '-' };

/** Un texte que la police sait écrire : une lettre inconnue perd son accent, ou devient « ? ». */
export const ecrivable = (t: string): string =>
  [...t.replace(/[\u00a0\u202f\u2009\t]/g, ' ')]
    .map((c) => {
      const code = c.codePointAt(0) ?? 0;
      if (c === '\n' || (code >= 0x20 && code < 0x7f) || (code > 0xa0 && code <= 0xff)) return c;
      if (PERMIS.has(c)) return c;
      if (code < 0xa0) return '';
      return REMPLACES[c] ?? (/^[ -~]+/.exec(c.normalize('NFKD'))?.[0] || '?');
    })
    .join('');

const format = (decimales: number): Intl.NumberFormat =>
  new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: 4 });
const MONTANT = format(2);
const LIBRE = format(0);
const ecrire = (f: Intl.NumberFormat, n: number | null): string =>
  n == null ? '' : ecrivable(f.format(n));

const GAUCHE = 15;
const DROITE = 195;
const LARGEUR = DROITE - GAUCHE;
const BAS = 284;

/** Une colonne de tableau : son titre, sa largeur, et de quel côté elle s'aligne. */
interface Colonne {
  titre: string;
  largeur: number;
  droite?: boolean;
}

export function factureLisiblePdf(nouveau: FabriquePdf, F: FactureLisible): ResultatPdf {
  const P = nouveau({ unit: 'mm', format: 'a4' });
  const argent = (n: number | null): string =>
    n == null ? '' : ecrire(MONTANT, n) + ' ' + (F.devise === 'EUR' ? '€' : ecrivable(F.devise));
  let y = 20;
  const style = (taille: number, gras = false, gris = false): void => {
    P.setFont('helvetica', gras ? 'bold' : 'normal');
    P.setFontSize(taille);
    P.setTextColor(gris ? 100 : 0);
  };
  const place = (hauteur: number): boolean => {
    if (y + hauteur <= BAS) return false;
    P.addPage();
    y = 20;
    return true;
  };
  /** Un texte sur toute la largeur demandée, qui passe à la page suivante s'il le faut. */
  const paragraphe = (t: string, x: number, largeur: number, pas: number): void => {
    for (const l of P.splitTextToSize(ecrivable(t), largeur)) {
      place(pas);
      P.text(l, x, y);
      y += pas;
    }
  };

  // ── le vendeur à gauche, la facture à droite
  const partie = (p: PartieFacture): string[] =>
    [
      ...p.adresse,
      p.siren && (p.siren.replace(/\D/g, '').length === 14 ? 'SIRET ' : 'SIREN ') + p.siren,
      p.tva && 'TVA ' + p.tva,
      ...p.contact,
    ].filter(Boolean);
  const bloc = (p: PartieFacture, x: number, largeur: number, taille: number): void => {
    style(taille, true);
    paragraphe(p.nom || 'Nom non indiqué', x, largeur, taille * 0.45);
    style(9);
    for (const l of partie(p)) paragraphe(l, x, largeur, 4.3);
  };
  style(18, true);
  P.text(ecrivable(F.titre).toUpperCase(), DROITE, y, { align: 'right' });
  style(10);
  let droite = y + 7;
  for (const l of [
    F.numero && 'N° ' + F.numero,
    F.date && 'Date : ' + frDate(F.date),
    F.echeance && 'Échéance : ' + frDate(F.echeance),
  ]) {
    if (!l) continue;
    for (const morceau of P.splitTextToSize(ecrivable(l), 80)) {
      P.text(morceau, DROITE, droite, { align: 'right' });
      droite += 5;
    }
  }
  bloc(F.vendeur, GAUCHE, 85, 14);
  y = Math.max(y, droite) + 6;

  // ── le client, et les références
  const haut = y;
  style(8, true, true);
  P.text('FACTURÉ À', 115, y);
  y += 5;
  bloc(F.client, 115, 80, 11);
  const finClient = y;
  y = haut;
  for (const r of F.references) {
    style(8, true, true);
    paragraphe(r.libelle.toUpperCase(), GAUCHE, 90, 4);
    style(9);
    paragraphe(r.valeur, GAUCHE, 90, 4.3);
    y += 1;
  }
  y = Math.max(y, finClient) + 6;

  // ── les tableaux
  const tableau = (C: readonly Colonne[], L: readonly (readonly string[][])[]): void => {
    const x = C.map((_, i) => GAUCHE + C.slice(0, i).reduce((s, c) => s + c.largeur, 0));
    const cellule = (t: string, i: number): void => {
      const c = C[i] as Colonne;
      const gauche = x[i] as number;
      if (c.droite) P.text(t, gauche + c.largeur - 2, y, { align: 'right' });
      else P.text(t, gauche + 2, y);
    };
    const titres = (): void => {
      P.setFillColor(184, 245, 208);
      P.rect(GAUCHE, y - 5, LARGEUR, 7.5, 'F');
      style(8.5, true);
      C.forEach((c, i) => cellule(c.titre, i));
      y += 8;
    };
    place(22);
    titres();
    for (const ligne of L) {
      // une case peut porter un titre, puis des précisions en gris
      const cases = ligne.map((textes, i) =>
        textes.flatMap((t, rang) =>
          P.splitTextToSize(ecrivable(t), (C[i] as Colonne).largeur - 4).map((texte) => ({
            texte,
            gris: rang > 0,
          })),
        ),
      );
      const hauteur = Math.max(1, ...cases.map((c) => c.length));
      if (place(Math.min(hauteur, 4) * 4.3 + 1)) titres();
      for (let k = 0; k < hauteur; k++) {
        if (place(4.3)) titres();
        cases.forEach((c, i) => {
          const m = c[k];
          if (!m) return;
          style(m.gris ? 8 : 9, false, m.gris);
          cellule(m.texte, i);
        });
        y += 4.3;
      }
      P.setDrawColor(225);
      P.line(GAUCHE, y - 1.8, DROITE, y - 1.8);
      y += 2.6;
    }
    y += 4;
  };

  if (F.lignes.length) {
    tableau(
      [
        { titre: 'Désignation', largeur: 86 },
        { titre: 'Qté', largeur: 22, droite: true },
        { titre: 'Prix HT', largeur: 27, droite: true },
        { titre: 'TVA', largeur: 16, droite: true },
        { titre: 'Total HT', largeur: 29, droite: true },
      ],
      F.lignes.map((l) => [
        [l.designation || 'Ligne ' + l.numero, ...l.details],
        [[ecrire(LIBRE, l.quantite), l.unite].filter(Boolean).join(' ')],
        [argent(l.prix)],
        [l.taux == null ? '' : ecrire(LIBRE, l.taux) + ' %'],
        [argent(l.montant)],
      ]),
    );
    if (F.lignesEnPlus) {
      style(9, true);
      paragraphe(
        `… et ${F.lignesEnPlus} autres lignes dans le fichier d'origine.`,
        GAUCHE,
        LARGEUR,
        5,
      );
    }
  }
  if (F.tva.length) {
    tableau(
      [
        { titre: 'TVA', largeur: 100 },
        { titre: 'Base HT', largeur: 40, droite: true },
        { titre: 'Montant', largeur: 40, droite: true },
      ],
      F.tva.map((t) => [
        [t.taux == null ? 'Sans taux' : 'Taux ' + ecrire(LIBRE, t.taux) + ' %', t.motif].filter(
          Boolean,
        ),
        [argent(t.base)],
        [argent(t.montant)],
      ]),
    );
  }

  // ── les totaux, à droite
  const avant =
    F.remises.length && F.totalLignes != null
      ? [{ libelle: 'Total des lignes', montant: F.totalLignes }]
      : [];
  const totaux = [...avant, ...F.remises, ...F.totaux];
  for (const t of totaux) {
    const fort = 'fort' in t && t.fort === true;
    style(fort ? 11 : 10, fort);
    const noms = P.splitTextToSize(ecrivable(t.libelle), 45);
    place(noms.length * 5 + 1);
    P.text(noms, 110, y);
    P.text(argent(t.montant), DROITE - 2, y, { align: 'right' });
    y += noms.length * 5 + 1;
  }
  y += 5;

  // ── le paiement, les notes, les pièces jointes
  const rubrique = (titre: string, L: readonly string[]): void => {
    if (!L.length) return;
    place(12);
    style(8, true, true);
    P.text(titre.toUpperCase(), GAUCHE, y);
    y += 5;
    style(9);
    for (const t of L) paragraphe(t, GAUCHE, LARGEUR, 4.3);
    y += 4;
  };
  rubrique(
    'Paiement',
    F.paiement.map((x) => x.libelle + ' : ' + x.valeur),
  );
  rubrique('Notes', F.notes);
  rubrique('Fichiers joints à la facture électronique', F.pieces);

  place(6);
  style(7.5, false, true);
  paragraphe(
    "Version lisible établie par Ma compta à partir de la facture électronique reçue. Le fichier d'origine (XML) reste conservé.",
    GAUCHE,
    LARGEUR,
    3.6,
  );
  const nom = ecrivable([F.titre, F.vendeur.nom, F.numero].filter(Boolean).join(' '))
    .replace(/[\\/:*?"<>|\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return { ok: true, nom: nom + '.pdf', pdf: P };
}
