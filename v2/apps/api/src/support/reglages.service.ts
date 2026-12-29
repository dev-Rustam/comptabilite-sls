import {
  HORAIRES_DEPART,
  type HorairesSupport,
  estAdresseMail,
  lireDroitsAide,
  lireHoraires,
} from '@compta/engine';
import { Injectable } from '@nestjs/common';
import type { Utilisateur } from '@prisma/client';
import { invalide } from '../commun/erreurs';
import type { Compte, ContexteRequete } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { MESSAGES_SUPPORT } from './messages';

/** Les réglages du support, tels que le super administrateur les a choisis (ou ceux du départ). */
export interface ReglagesDuSupport {
  horaires: HorairesSupport;
  absent: boolean;
  /** Sa phrase d'absence ; vide : celle du logiciel. */
  message: string;
  /** Les adresses à prévenir ; vide : celles des comptes qui répondent. */
  adresses: string[];
  /** Adresse du site (`https://compta.tondomaine.fr`), pour les liens des mails. */
  site: string;
}

export const ADRESSES_MAX = 20;

/** L'adresse du site, sans rien derrière le nom de domaine ; `null` si ce n'en est pas une. */
export function lireSite(brut: string): string | null {
  if (!brut.trim()) return '';
  try {
    const u = new URL(brut.trim());
    const local = ['localhost', '127.0.0.1'].includes(u.hostname);
    return u.protocol === 'https:' || (local && u.protocol === 'http:') ? u.origin : null;
  } catch {
    return null;
  }
}

/** Ce compte répond-il au support, là, maintenant ? (son droit a pu être retiré, ou lui bloqué) */
export const repondAuSupport = (u: Pick<Utilisateur, 'role' | 'droits' | 'bloqueLe'>): boolean =>
  !u.bloqueLe &&
  (u.role === 'SUPERADMIN' || (u.role === 'AIDE' && lireDroitsAide(u.droits).support));

@Injectable()
export class ReglagesSupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: Journal,
  ) {}

  async lire(): Promise<ReglagesDuSupport> {
    const r = await this.prisma.reglagesSupport.findUnique({ where: { id: 1 } });
    if (!r)
      return { horaires: HORAIRES_DEPART, absent: false, message: '', adresses: [], site: '' };
    return {
      horaires: lireHoraires(r) ?? HORAIRES_DEPART,
      absent: r.absent,
      message: r.message,
      adresses: r.adresses,
      site: r.site,
    };
  }

  async changer(saisie: ReglagesDuSupport, par: Compte, origine: ContexteRequete): Promise<void> {
    const horaires = lireHoraires(saisie.horaires);
    if (!horaires) throw invalide(MESSAGES_SUPPORT.horaires, 'horaires');
    const adresses = [...new Set(saisie.adresses.map((a) => a.trim().toLowerCase()))].filter(
      Boolean,
    );
    const fausse = adresses.find((a) => !estAdresseMail(a));
    if (fausse) throw invalide(MESSAGES_SUPPORT.adresse(fausse), 'adresse');
    const site = lireSite(saisie.site);
    if (site === null) throw invalide(MESSAGES_SUPPORT.site, 'site');
    const donnees = {
      jours: [...horaires.jours],
      de: horaires.de,
      a: horaires.a,
      absent: saisie.absent,
      message: saisie.message.trim(),
      adresses,
      site,
    };
    await this.prisma.reglagesSupport.upsert({
      where: { id: 1 },
      create: { id: 1, ...donnees },
      update: donnees,
    });
    await this.journal.noter(
      {
        type: 'support',
        motif: 'réglages du support',
        identifiant: par.identifiant,
        utilisateurId: par.id,
      },
      origine,
    );
  }

  /**
   * À qui écrire quand personne ne s'occupe encore d'une question : les adresses choisies, ou celles
   * des comptes qui répondent, quand leur identifiant est une adresse.
   */
  async destinataires(adresses: readonly string[]): Promise<string[]> {
    if (adresses.length) return [...adresses];
    const comptes = await this.prisma.utilisateur.findMany({
      where: { role: { in: ['SUPERADMIN', 'AIDE'] } },
      select: { identifiant: true, role: true, droits: true, bloqueLe: true },
      orderBy: { identifiant: 'asc' },
    });
    return comptes
      .filter(repondAuSupport)
      .map((u) => u.identifiant)
      .filter(estAdresseMail);
  }
}
