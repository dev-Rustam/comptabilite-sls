import {
  type Case,
  type DocumentExport,
  type Dossier,
  EXPORTS,
  type FichierZip,
  type FormatExport,
  type LogoPdf,
  type ModeZip,
  type ResultatPdf,
  type TypeExport,
  bulletinPdf,
  suiviPaie,
  choixExport,
  comptesPdf,
  csvOf,
  docZipArchive,
  docZipListe,
  docZipNom,
  exportFec,
  exportTableau,
  facturePdf,
  lireLogo,
  liasseComplete,
  liasseCompletePdf,
  lignesLiasse,
  messagesLiasseComplete,
  modeleDe,
  makeZip,
  nomPdf,
  plaquettePdf,
  regPdf,
  rowsPdf,
} from '@compta/engine';
import { Injectable } from '@nestjs/common';
import { introuvable, invalide } from '../commun/erreurs';
import { nouveauPdf } from '../commun/telechargement';
import { FichiersService } from '../fichiers/fichiers.service';

/** Un fichier à télécharger. */
export interface Telechargement {
  nom: string;
  type: string;
  contenu: Buffer;
}

export const MESSAGES_EXPORTS = {
  // textes de la v1
  aucuneAttestation: 'Aucune attestation à jour à télécharger',
  aucunDocument: 'Aucun document',
  illisibles: "Les fichiers n'ont pas pu être lus",
  // nouveaux
  factureIntrouvable: 'Facture introuvable',
  devisIntrouvable: 'Devis introuvable',
  bulletinIntrouvable: 'Bulletin introuvable',
  bulletinSansDetail: "Ce bulletin a été recopié à la main : il n'a pas de PDF.",
} as const;

/** Tout ce qui se télécharge depuis l'écran des exports. */
export const DOCUMENTS: readonly DocumentExport[] = [...EXPORTS, 'comptes', 'plaquette', 'fec'];

function fichierPdf(r: ResultatPdf): Telechargement {
  if (!r.ok) throw invalide(r.erreur, 'export');
  return { nom: r.nom, type: 'application/pdf', contenu: Buffer.from(r.pdf.output('arraybuffer')) };
}

/**
 * L'heure de Paris, présentée comme l'heure locale de la machine : c'est celle
 * que le moteur inscrit sur les fichiers d'une archive.
 */
function heureDeParis(instant: Date): Date {
  return new Date(instant.toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).replace(' ', 'T'));
}

/**
 * Les documents à télécharger : tableaux en CSV ou en PDF, liasse, comptes
 * annuels, plaquette, FEC, factures, bulletins et archive du dossier permanent.
 * Tout le contenu vient du moteur comptable.
 */
@Injectable()
export class ExportsService {
  constructor(private readonly fichiers: FichiersService) {}

  /**
   * Un document de l'écran des exports (mêmes choix qu'en v1 : le FEC est
   * toujours un fichier texte, les comptes annuels et la plaquette toujours des PDF).
   *
   * @param q trimestre (0 : année entière) ; il ne sert qu'au journal, aux ventes, aux achats et à la banque
   */
  document(
    d: Dossier,
    document: DocumentExport,
    format: FormatExport,
    y: number,
    q: number,
    aujourdhui: string,
  ): Telechargement {
    if (document === 'fec') {
      const { nom, contenu } = exportFec(d, y);
      return { nom, type: 'text/plain; charset=utf-8', contenu: Buffer.from(contenu, 'utf8') };
    }
    if (document === 'comptes') return fichierPdf(comptesPdf(nouveauPdf, d, y, aujourdhui));
    if (document === 'plaquette') return fichierPdf(plaquettePdf(nouveauPdf, d, y, aujourdhui));
    const enPdf = choixExport(document, format).format === 'pdf';
    if (enPdf && document === 'liasse') return fichierPdf(liasseCompletePdf(nouveauPdf, d, y));
    if (enPdf && document === 'registre') return fichierPdf(regPdf(nouveauPdf, d, aujourdhui));
    const tableau = this.tableau(d, document, y, q);
    if (enPdf)
      return fichierPdf(rowsPdf(nouveauPdf, d, nomPdf(tableau.nom), tableau.lignes, aujourdhui));
    return {
      nom: tableau.nom,
      type: 'text/csv; charset=utf-8',
      contenu: Buffer.from(csvOf(tableau.lignes), 'utf8'),
    };
  }

  /** Des lignes quelconques (la première porte les titres), en PDF. */
  lignesPdf(
    d: Dossier,
    titre: string,
    lignes: Case[][],
    aujourdhui: string,
    nom: string,
  ): Telechargement {
    return { ...fichierPdf(rowsPdf(nouveauPdf, d, titre, lignes, aujourdhui)), nom };
  }

  /** Les lignes d'un tableau exportable (la première porte les titres). */
  tableau(
    d: Dossier,
    document: TypeExport,
    y: number,
    q: number,
  ): { nom: string; lignes: Case[][] } {
    if (document === 'liasse') {
      // les sept tableaux du formulaire ; la v1 n'en donnait que deux
      const L = liasseComplete(d, y);
      if (!L) throw invalide(messagesLiasseComplete.avant, 'export');
      return { nom: `liasse-2033-${y}.csv`, lignes: lignesLiasse(d, L) };
    }
    const e = exportTableau(d, document, y, q);
    if (!e.ok) throw invalide(e.erreur, 'export');
    return { nom: e.nom, lignes: e.lignes };
  }

  /** Une facture ou un devis en PDF, avec le logo de la société si son modèle en a un. */
  async vente(
    societeId: string,
    d: Dossier,
    genre: 'facture' | 'devis',
    id: string,
  ): Promise<Telechargement> {
    const liste = genre === 'devis' ? d.devis : d.factures;
    const f = liste.find((x) => x.id === id);
    if (!f) {
      throw introuvable(
        genre === 'devis' ? MESSAGES_EXPORTS.devisIntrouvable : MESSAGES_EXPORTS.factureIntrouvable,
      );
    }
    const logo = await this.logo(societeId, modeleDe(d, f)?.logo?.id);
    return fichierPdf(facturePdf(nouveauPdf, d, f, genre === 'devis', logo));
  }

  /**
   * L'image du logo. Un fichier absent, d'une autre société, trop grand ou qui
   * n'est pas une image est laissé de côté : la facture sort sans logo.
   */
  private async logo(societeId: string, id: string | undefined): Promise<LogoPdf | null> {
    if (!id) return null;
    try {
      return lireLogo(await this.fichiers.contenu(societeId, id));
    } catch {
      return null;
    }
  }

  /** Un bulletin de paie calculé par l'application, réimprimé en PDF. */
  bulletin(d: Dossier, id: string): Telechargement {
    const x = d.paie.find((p) => p.id === id);
    if (!x) throw introuvable(MESSAGES_EXPORTS.bulletinIntrouvable);
    if (!x.detail || !x.variables) throw invalide(MESSAGES_EXPORTS.bulletinSansDetail, 'export');
    // l'identité gardée avec le bulletin, complétée par la fiche d'aujourd'hui
    const sal = {
      ...(d.salaries.find((z) => z.id === x.salId) ?? { id: '', nom: x.salarie }),
      ...x.fiche,
    };
    // la v1 gardait aussi des bulletins sans mois : ils s'impriment sans numéro ni cumuls
    const suivi = x.mois ? suiviPaie(d, sal, x) : undefined;
    return fichierPdf(bulletinPdf(nouveauPdf, d, sal, x.variables, x.detail, suivi));
  }

  /**
   * L'archive du dossier permanent : attestations à jour, documents en cours
   * ou tout le dossier. Un fichier illisible est laissé de côté, comme en v1.
   */
  async archive(
    societeId: string,
    d: Dossier,
    mode: ModeZip,
    maintenant: Date,
    aujourdhui: string,
  ): Promise<Telechargement> {
    const liste = docZipListe(d, mode, aujourdhui);
    if (!liste.length) {
      throw invalide(
        mode === 'att' ? MESSAGES_EXPORTS.aucuneAttestation : MESSAGES_EXPORTS.aucunDocument,
        'export',
      );
    }
    const pris = new Set<string>();
    const contenus: FichierZip[] = [];
    for (const doc of liste) {
      try {
        // seuls les fichiers de CETTE société entrent dans l'archive
        const data = await this.fichiers.contenu(societeId, String(doc.fichier?.id ?? ''));
        contenus.push({ name: docZipNom(doc, mode, pris), data });
      } catch {
        // fichier absent ou d'une autre société : laissé de côté
      }
    }
    if (!contenus.length) throw invalide(MESSAGES_EXPORTS.illisibles, 'export');
    return {
      nom: docZipArchive(d, mode, aujourdhui),
      type: 'application/zip',
      contenu: Buffer.from(makeZip(contenus, heureDeParis(maintenant))),
    };
  }
}
