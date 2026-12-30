/**
 * Import d'un relevé bancaire : CSV (format Qonto « montant », ou format
 * « débit / crédit »), PDF avec aperçu, et refus des doublons
 * (`03-interface` de la v1).
 */
import { frDate, pad } from './dates';
import { num, r2 } from './nombres';
import { decodeur } from './plateforme';
import { eur } from './texte';
import type { Dossier } from './types';

/** Une opération lue dans un relevé. */
export interface OperationLue {
  /** AAAA-MM-JJ. */
  date: string;
  libelle: string;
  /** Négatif pour une dépense. */
  montant: number;
}

/**
 * Le contenu d'un fichier CSV en texte : UTF-8, sinon l'encodage de Windows
 * (celui des exports de beaucoup de banques).
 */
export function texteCsv(octets: Uint8Array): string {
  const txt = decodeur('utf-8').decode(octets);
  return txt.includes('\ufffd') ? decodeur('windows-1252').decode(octets) : txt;
}

/**
 * Lit un relevé CSV. Il faut une ligne de titres avec une date et un libellé,
 * un montant, ou un débit et un crédit. Rend `null` si le format n'est pas reconnu.
 */
export function parseCsv(texte: string): OperationLue[] | null {
  const text = texte.replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const sep = [';', ',', '\t'].sort(
    (a, b) => first.split(b).length - first.split(a).length,
  )[0] as string;
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cur);
      cur = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += c;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  const hi = rows.findIndex(
    (r) =>
      r.some((c) => /date/i.test(c)) &&
      r.some((c) => /libell|montant|d[ée]bit|cr[ée]dit|description|amount/i.test(c)),
  );
  if (hi < 0) return null;
  const H = (rows[hi] as string[]).map((c) => c.trim().toLowerCase());
  const fi = (re: RegExp): number => H.findIndex((h) => re.test(h));
  const iD = fi(/date.*op|^date/);
  const iL = fi(
    /libell|description|intitul|d[ée]tail|contrepartie|b[ée]n[ée]ficiaire|tiers|^nom|label/,
  );
  const iM = fi(/montant|^amount/);
  const iDb = fi(/d[ée]bit/);
  const iCr = fi(/cr[ée]dit/);
  const out: OperationLue[] = [];
  rows.slice(hi + 1).forEach((r) => {
    const ds = (r[iD] || '').trim();
    const m = ds.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
    let d: string;
    if (m) {
      const y = (m[3] as string).length === 2 ? '20' + m[3] : (m[3] as string);
      d = y + '-' + pad(m[2] as string) + '-' + pad(m[1] as string);
    } else if (/^\d{4}-\d{2}-\d{2}/.test(ds)) d = ds.slice(0, 10);
    else return;
    const amt = iM >= 0 ? num(r[iM]) : num(r[iCr]) - Math.abs(num(r[iDb]));
    if (!amt) return;
    out.push({ date: d, libelle: (r[iL] || '').trim().replace(/\s+/g, ' '), montant: r2(amt) });
  });
  return out;
}

/** Empreinte courte d'un texte : elle donne son identifiant à une ligne de banque importée. */
export const hash = (s: string): string => {
  let h = 5381;
  for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};

/** L'identifiant d'une opération importée. Le rang sépare deux opérations identiques. */
export const idImport = (l: OperationLue, rang: number): string =>
  'b' + hash(l.date + '|' + l.montant + '|' + l.libelle + '#' + rang);

/** Ce qu'un import ajoute à la banque. */
export interface ImportBanque {
  /** Lignes à créer, avec leur identifiant. */
  nouvelles: { id: string; donnees: OperationLue & { lien: null } }[];
  /** Lignes déjà présentes, ignorées. */
  doublons: number;
}

/**
 * Prépare l'import : l'identifiant d'une ligne vient de sa date, de son
 * montant et de son libellé, si bien qu'un relevé importé deux fois ne crée
 * pas de doublon. Deux opérations identiques dans le même relevé sont gardées.
 */
export function importLines(d: Dossier, L: readonly OperationLue[]): ImportBanque {
  const have = new Set(d.banque.map((b) => b.id));
  const seen = new Map<string, number>();
  const nouvelles: ImportBanque['nouvelles'] = [];
  for (const l of L) {
    const base = l.date + '|' + l.montant + '|' + l.libelle;
    const rang = (seen.get(base) || 0) + 1;
    seen.set(base, rang);
    const id = idImport(l, rang);
    if (!have.has(id)) {
      have.add(id);
      nouvelles.push({ id, donnees: { ...l, lien: null } });
    }
  }
  return { nouvelles, doublons: L.length - nouvelles.length };
}

/** Messages de l'import bancaire. */
export const messagesImport = {
  dejaEnCours: 'Un import est déjà en cours, patiente.',
  enCours: (faites: number, total: number): string => 'Import en cours… ' + faites + ' / ' + total,
  /** @param interrompu vrai si un enregistrement a échoué en route */
  fin: (ajoutees: number, doublons: number, interrompu = false): string =>
    ajoutees +
    ' ligne' +
    (ajoutees > 1 ? 's' : '') +
    ' ajoutée' +
    (ajoutees > 1 ? 's' : '') +
    (doublons ? ' · ' + doublons + ' déjà présente' + (doublons > 1 ? 's' : '') : '') +
    (interrompu ? ' · import interrompu, relance-le' : ''),
  csvNonReconnu:
    'Format non reconnu : il faut des colonnes Date, Libellé et Montant (ou Débit / Crédit)',
  lecturePdf: 'Lecture du relevé PDF…',
  pdfIllisible: (raison: string): string =>
    'Impossible de lire ce PDF (' + (raison || 'erreur') + '). Essaie le CSV de ta banque.',
  pdfVide:
    "Aucune opération trouvée dans ce PDF. S'il s'agit d'un scan, prends plutôt le CSV de ta banque.",
} as const;

/** Un morceau de texte d'une page de relevé PDF, tel que pdf.js le donne. */
export interface MorceauReleve {
  str: string;
  /** `transform[4]` = x, `transform[5]` = y. */
  transform: number[];
  width?: number;
}

/** Une opération trouvée dans un relevé PDF, à vérifier avant l'import. */
export interface OperationPdf {
  d: string;
  m: string;
  /** Année lue sur la ligne ('' si elle n'y est pas). */
  y: string;
  libelle: string;
  /** Toujours positif : le sens dit si c'est une dépense. */
  montant: number;
  /** D : dépense, C : rentrée, `null` : à choisir. */
  sens: 'D' | 'C' | null;
  ok: boolean;
  date: string;
}

const AMT = /^[-+]?\d{1,3}(?:[ .\u00a0\u202f]\d{3})*,\d{2}$|^[-+]?\d+,\d{2}$/;

/**
 * Lit les opérations d'un relevé PDF, page par page. Le sens vient du signe
 * du montant, sinon de la colonne (débit ou crédit) où il est aligné.
 *
 * @param anneeDefaut année prise quand le relevé n'en cite aucune
 */
export function parsePdf(
  pages: readonly (readonly MorceauReleve[])[],
  anneeDefaut: number,
): OperationPdf[] {
  const out: Omit<OperationPdf, 'date'>[] = [];
  let allText = '';
  let colD: number | null = null;
  let colC: number | null = null;
  for (const items of pages) {
    const rows: { y: number; items: { t: string; x: number; w: number }[] }[] = [];
    items.forEach((it) => {
      const t = it.str.trim();
      if (!t) return;
      const x = it.transform[4] as number;
      const y = Math.round(it.transform[5] as number);
      let r = rows.find((row) => Math.abs(row.y - y) <= 3);
      if (!r) {
        r = { y, items: [] };
        rows.push(r);
      }
      r.items.push({ t, x, w: it.width || 0 });
    });
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      const line = r.items.map((i) => i.t).join(' ');
      allText += line + '\n';
      r.items.forEach((i) => {
        if (/^d[ée]bits?\b/i.test(i.t)) colD = i.x + i.w / 2;
        if (/^cr[ée]dits?\b/i.test(i.t)) colC = i.x + i.w / 2;
      });
      const dm = line.match(/^(\d{2})[/.](\d{2})(?:[/.](\d{2,4}))?\b/);
      const amts: { v: string; x: number | null }[] = [];
      r.items.forEach((i) => {
        const t = i.t.replace(/\s*(€|EUR)$/i, '');
        if (AMT.test(t)) amts.push({ v: t, x: i.x + i.w / 2 });
      });
      if (!amts.length) {
        const ms = line.match(/[-+]?\d{1,3}(?:[ .]\d{3})*,\d{2}/g);
        if (ms && dm) ms.forEach((v) => amts.push({ v, x: null }));
      }
      if (dm && amts.length && !/solde|total|ancien|nouveau|report/i.test(line)) {
        const a = amts[amts.length - 1] as { v: string; x: number | null };
        const v = num(a.v);
        let sens: 'D' | 'C' | null = null;
        if (/^-/.test(a.v)) sens = 'D';
        else if (/^\+/.test(a.v)) sens = 'C';
        else if (a.x != null && colD != null && colC != null) {
          sens = Math.abs(a.x - colD) < Math.abs(a.x - colC) ? 'D' : 'C';
        }
        const lib = line
          .slice(dm[0].length)
          .replace(/[-+]?\d{1,3}(?:[ .\u00a0\u202f]\d{3})*,\d{2}\s*(€|EUR)?/g, '')
          .replace(/^\s*\d{2}[/.]\d{2}(?:[/.]\d{2,4})?\s*/, '')
          .replace(/\s+/g, ' ')
          .trim();
        out.push({
          d: dm[1] as string,
          m: dm[2] as string,
          y: dm[3] || '',
          libelle: lib,
          montant: Math.abs(v),
          sens,
          ok: true,
        });
      } else if (
        out.length &&
        !dm &&
        !amts.length &&
        line.length < 80 &&
        !/page|solde|total|d[ée]bit|cr[ée]dit/i.test(line)
      ) {
        const p = out[out.length - 1] as Omit<OperationPdf, 'date'>;
        if (p.libelle.length < 120) p.libelle = (p.libelle + ' ' + line).trim();
      }
    }
  }
  const ys = new Map<string, number>();
  (allText.match(/\b20\d{2}\b/g) || []).forEach((y) => ys.set(y, (ys.get(y) || 0) + 1));
  // l'année la plus citée ; à égalité, la plus petite (ordre des clés d'un objet en v1)
  const yDef =
    [...ys.keys()]
      .sort((a, b) => +a - +b)
      .sort((a, b) => (ys.get(b) as number) - (ys.get(a) as number))[0] || String(anneeDefaut);
  return out.map((o) => ({
    ...o,
    date: (o.y ? (o.y.length === 2 ? '20' + o.y : o.y) : yDef) + '-' + o.m + '-' + o.d,
  }));
}

/** Phrase de l'aperçu d'un relevé PDF. */
export const apercuPdf = (n: number): string =>
  `${n} opération${n > 1 ? 's' : ''} trouvée${n > 1 ? 's' : ''}. Vérifie surtout le sens (dépense ou rentrée) et décoche ce qui n'est pas une opération.`;

/** Une ligne de l'aperçu d'un relevé PDF : date, libellé et montant affichés. */
export const ligneApercu = (
  l: OperationPdf,
): { date: string; libelle: string; montant: string } => ({
  date: frDate(l.date),
  libelle: l.libelle,
  montant: eur(l.montant),
});

/**
 * Les opérations à importer après vérification de l'aperçu.
 *
 * @param choix pour chaque opération : cochée ou non, et son sens ('' : pas choisi)
 */
export function lignesAImporter(
  L: readonly OperationPdf[],
  choix: readonly { coche: boolean; sens: string }[],
): { ok: true; lignes: OperationLue[] } | { ok: false; erreur: string } {
  const rows: OperationLue[] = [];
  let miss = 0;
  L.forEach((l, i) => {
    const c = choix[i];
    if (!c || !c.coche) return;
    if (!c.sens) {
      miss++;
      return;
    }
    rows.push({
      date: l.date,
      libelle: l.libelle,
      montant: r2(c.sens === 'D' ? -l.montant : l.montant),
    });
  });
  if (miss) {
    return {
      ok: false,
      erreur:
        miss +
        ' ligne' +
        (miss > 1 ? 's' : '') +
        ' sans sens : choisis « Dépense » ou « Rentrée », ou décoche-les.',
    };
  }
  return { ok: true, lignes: rows };
}

/** Vrai si le fichier choisi pour l'import bancaire est un PDF. */
export const estRelevePdf = (nom: string, type: string): boolean =>
  /\.pdf$/i.test(nom) || type === 'application/pdf';
