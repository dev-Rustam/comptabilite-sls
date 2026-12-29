import { Injectable } from '@nestjs/common';
import { Prisma, type Role, type Utilisateur } from '@prisma/client';
import { z } from 'zod';
import { ADMIN, IDENTIFIANT } from '../comptes/comptes.service';
import { Configuration } from '../config/configuration';
import { ErreurApi, interdit, introuvable, invalide } from '../commun/erreurs';
import { type Compte, type ContexteRequete, codeObligatoire, seRegarde } from '../commun/requete';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { Journal } from '../securite/journal.service';
import { Limites } from '../securite/limites.service';
import {
  MESSAGES_MOT_DE_PASSE,
  calculABlanc,
  hacher,
  robustesse,
  verifier,
} from '../securite/mots-de-passe';
import { Secrets, empreinte, nouveauJeton } from '../securite/secrets';
import { type SessionOuverte, Sessions } from '../securite/sessions.service';
import {
  adresseOtp,
  USAGE_TOTP,
  empreinteCodeSecours,
  nouveauSecret,
  nouveauxCodesSecours,
  verifierCode,
} from '../securite/totp';
import { SocietesService } from '../societes/societes.service';

export const MESSAGES_AUTH = {
  refus: 'Identifiant ou mot de passe incorrect.',
  bloque: "Trop d'essais. Réessaie dans 15 minutes.",
  compteBloque:
    'Ce compte est bloqué. Demande à la personne qui te l’a ouvert de le débloquer : rien n’est effacé.',
  code: 'Code incorrect.',
  expire: 'Ta connexion a expiré : recommence depuis le début.',
  ferme: "La création de compte n'est pas ouverte.",
  tropDeComptes: 'Trop de comptes créés depuis cette connexion. Réessaie plus tard.',
  noms: 'Indique ton nom et le nom de ta société.',
  nom: 'Indique ton nom.',
  email: 'Adresse e-mail invalide.',
  existe: 'Un compte existe déjà avec cet e-mail.',
  differents: 'Les deux mots de passe ne sont pas identiques.',
  totpArrete: "La double authentification est désactivée pour l'instant.",
  totpDeja: 'La double authentification est déjà active.',
  totpHeure: "Code incorrect : vérifie l'heure de ton téléphone et réessaie.",
  actuel: 'Ton mot de passe actuel est incorrect.',
  vueInconnue: 'Ce compte n’existe pas, ou son écran ne se regarde pas.',
  vueBloquee: 'Ce compte est bloqué : il n’a plus d’écran à regarder.',
  identique: "Le nouveau mot de passe doit être différent de l'ancien.",
} as const;

/** Durée de vie de l'étape « code » après un mot de passe juste : 5 minutes, comme en v1. */
const DUREE_ETAPE_CODE = 300;

export const schemaConnexion = z.object({
  identifiant: z.string().max(200).optional(),
  motDePasse: z.string().max(2000).optional(),
});

export const schemaCode = z.object({
  jeton: z.string().max(200).optional(),
  code: z.union([z.string().max(100), z.number()]).optional(),
});

const champ = z.string().max(2000).optional();
export const schemaInscription = z.object({
  nom: champ,
  email: champ,
  societe: champ,
  siret: champ,
  motDePasse: champ,
  motDePasse2: champ,
});

/** Ce qui change d'une création de compte à l'autre (inscription, invitation). */
export interface CreationDeCompte {
  role: Role;
  /** La personne crée aussi sa société : son nom est obligatoire. */
  avecSociete: boolean;
  /**
   * Écrit, dans la même transaction que le compte, ce qui va avec : sa société, son accès. Rend
   * l'identifiant de la société qu'il ouvre, vide s'il n'en ouvre aucune.
   */
  relier: (
    tx: Prisma.TransactionClient,
    u: Utilisateur,
    saisie: { societe: string; siret: string },
  ) => Promise<string>;
  /** Ce que dit le journal, à partir du nom de société tapé. */
  motif: (societe: string) => string;
}

export const schemaVoirComme = z.object({ compte: z.string().max(60) });
export const schemaMotDePasse = z.object({ actuel: champ, nouveau: champ });

export type ResultatConnexion =
  | ({ etape: 'ok' } & SessionOuverte)
  /** Mot de passe juste, mais il faut encore le code à 6 chiffres. */
  | { etape: 'code'; jeton: string };

/** L'état de la sécurité d'un compte, pour son écran. */
export interface EtatSecurite {
  login: string;
  totpDispo: boolean;
  totp: boolean;
  /** Ce compte ne peut pas s'en passer : il voit plusieurs dossiers. */
  obligatoire: boolean;
  /** Codes de secours encore utilisables. */
  secours: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configuration: Configuration,
    private readonly limites: Limites,
    private readonly sessions: Sessions,
    private readonly journal: Journal,
    private readonly secrets: Secrets,
    private readonly societes: SocietesService,
  ) {}

  private clePre(jeton: string): string {
    return 'compta:pre:' + empreinte(jeton);
  }

  /** Les compteurs d'essais par compte ne dépendent pas de la longueur de ce qui est tapé. */
  private cleCompte(identifiant: string): string {
    return IDENTIFIANT.test(identifiant) ? identifiant : 'x' + empreinte(identifiant).slice(0, 32);
  }

  private async ouvrir(u: Utilisateur, origine: ContexteRequete): Promise<SessionOuverte> {
    await this.limites.connexionReussie(origine.ip);
    await this.journal.noter(
      { type: 'connexion', identifiant: u.identifiant, utilisateurId: u.id },
      origine,
    );
    await this.prisma.utilisateur.update({
      where: { id: u.id },
      data: { derniereConnexion: new Date() },
    });
    return this.sessions.ouvrir(u, origine);
  }

  /** Première étape : identifiant et mot de passe. */
  async connexion(
    saisie: z.infer<typeof schemaConnexion>,
    origine: ContexteRequete,
  ): Promise<ResultatConnexion> {
    const identifiant = (saisie.identifiant ?? '').trim().toLowerCase() || ADMIN;
    const motDePasse = saisie.motDePasse ?? '';
    const cle = this.cleCompte(identifiant);
    const affiche = identifiant.slice(0, 80);

    if (await this.limites.connexionBloquee(origine.ip, cle)) {
      await this.journal.noter(
        { type: 'connexion', succes: false, motif: 'bloqué', identifiant: affiche },
        origine,
      );
      throw new ErreurApi(429, 'bloque', MESSAGES_AUTH.bloque);
    }

    const u = IDENTIFIANT.test(identifiant)
      ? await this.prisma.utilisateur.findUnique({ where: { identifiant } })
      : null;
    let accepte = false;
    if (u) {
      const v = await verifier(u.motDePasse, motDePasse);
      accepte = v.ok;
      if (v.ok && v.aRehacher) {
        // reprise de la v1 : le hachage scrypt est remplacé par argon2id au premier login réussi
        await this.prisma.utilisateur.update({
          where: { id: u.id },
          data: { motDePasse: await hacher(motDePasse) },
        });
      }
    } else {
      await calculABlanc(motDePasse);
    }
    if (!u || !accepte) {
      await this.journal.noter(
        { type: 'connexion', succes: false, motif: 'mot de passe', identifiant: affiche },
        origine,
      );
      await this.limites.echecConnexion(origine.ip, cle);
      throw new ErreurApi(401, 'refus', MESSAGES_AUTH.refus);
    }
    // dit seulement à qui connaît le mot de passe
    if (u.bloqueLe) {
      await this.journal.noter(
        { type: 'connexion', succes: false, motif: 'compte bloqué', identifiant: affiche },
        origine,
      );
      throw interdit(MESSAGES_AUTH.compteBloque, 'compte');
    }

    if (this.configuration.doubleAuth && u.totpActif) {
      const jeton = nouveauJeton();
      await this.redis.client.set(this.clePre(jeton), u.id, 'EX', DUREE_ETAPE_CODE);
      return { etape: 'code', jeton };
    }
    return { etape: 'ok', ...(await this.ouvrir(u, origine)) };
  }

  /** Seconde étape : le code à 6 chiffres, ou un code de secours. */
  async code(
    saisie: z.infer<typeof schemaCode>,
    origine: ContexteRequete,
  ): Promise<SessionOuverte> {
    const cle = this.clePre(saisie.jeton ?? '');
    const utilisateurId = saisie.jeton ? await this.redis.client.get(cle) : null;
    const u = utilisateurId
      ? await this.prisma.utilisateur.findUnique({ where: { id: utilisateurId } })
      : null;
    if (!u || u.bloqueLe) throw new ErreurApi(401, 'expire', MESSAGES_AUTH.expire);

    if (await this.limites.connexionBloquee(origine.ip, u.identifiant)) {
      await this.journal.noter(
        { type: 'connexion', succes: false, motif: 'bloqué', identifiant: u.identifiant },
        origine,
      );
      throw new ErreurApi(429, 'bloque', MESSAGES_AUTH.bloque);
    }
    if (!(await this.codeAccepte(u, saisie.code))) {
      await this.journal.noter(
        {
          type: 'connexion',
          succes: false,
          motif: 'code',
          identifiant: u.identifiant,
          utilisateurId: u.id,
        },
        origine,
      );
      await this.limites.echecConnexion(origine.ip, u.identifiant);
      throw new ErreurApi(401, 'code', MESSAGES_AUTH.code);
    }
    await this.redis.client.del(cle);
    return this.ouvrir(u, origine);
  }

  /** Vrai si le code est le bon code du moment, ou un code de secours pas encore utilisé. */
  private async codeAccepte(u: Utilisateur, code: unknown): Promise<boolean> {
    if (!u.totpActif) return false;
    const secret = this.secrets.dechiffrer(u.totpSecret, USAGE_TOTP);
    const pas = secret ? verifierCode(secret, code, u.totpDernierPas, Date.now()) : null;
    if (pas !== null) {
      // un même code ne passe qu'une fois, même si deux demandes arrivent ensemble
      const garde = await this.prisma.utilisateur.updateMany({
        where: { id: u.id, totpDernierPas: { lt: pas } },
        data: { totpDernierPas: pas },
      });
      if (garde.count === 1) return true;
    }
    const utilise = await this.prisma.codeSecours.updateMany({
      where: { utilisateurId: u.id, hachage: empreinteCodeSecours(code), utiliseLe: null },
      data: { utiliseLe: new Date() },
    });
    return utilise.count === 1;
  }

  /** Création de compte publique : un compte « client » et sa société. */
  async inscription(
    saisie: z.infer<typeof schemaInscription>,
    origine: ContexteRequete,
  ): Promise<SessionOuverte & { societe: string }> {
    if (!this.configuration.inscriptionOuverte)
      throw new ErreurApi(403, 'ferme', MESSAGES_AUTH.ferme);
    return this.creerCompte(
      saisie,
      {
        role: 'CLIENT',
        avecSociete: true,
        relier: async (tx, u, { societe, siret }) => {
          const societeId = await this.societes.creer(societe, { nom: societe, siret }, tx);
          await tx.accesSociete.create({ data: { utilisateurId: u.id, societeId } });
          return societeId;
        },
        motif: (societe) => `compte créé (${societe})`,
      },
      origine,
    );
  }

  /**
   * Crée le compte de la personne qui le demande, avec le mot de passe qu'elle choisit, et la
   * connecte.
   *
   * Limite suivie : 5 par heure et par adresse (celle du cahier des charges et
   * de SECURITE.md ; le code de la v1 comptait sur 15 minutes).
   */
  async creerCompte(
    saisie: z.infer<typeof schemaInscription>,
    creation: CreationDeCompte,
    origine: ContexteRequete,
  ): Promise<SessionOuverte & { societe: string }> {
    if (await this.limites.inscriptionBloquee(origine.ip)) {
      throw new ErreurApi(429, 'rate', MESSAGES_AUTH.tropDeComptes);
    }
    const v = {
      nom: (saisie.nom ?? '').trim().slice(0, 120),
      email: (saisie.email ?? '').trim().toLowerCase(),
      societe: (saisie.societe ?? '').trim().slice(0, 120),
      siret: (saisie.siret ?? '').replace(/\D/g, '').slice(0, 14),
    };
    const motDePasse = saisie.motDePasse ?? '';
    const refus = robustesse(motDePasse, { identifiant: v.email, nom: v.nom, societe: v.societe });

    let erreur = '';
    if (creation.avecSociete && (!v.nom || !v.societe)) erreur = MESSAGES_AUTH.noms;
    else if (!v.nom) erreur = MESSAGES_AUTH.nom;
    else if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(v.email) || !IDENTIFIANT.test(v.email)) {
      erreur = MESSAGES_AUTH.email;
    } else if (
      v.email === ADMIN ||
      (await this.prisma.utilisateur.count({ where: { identifiant: v.email } })) > 0
    ) {
      erreur = MESSAGES_AUTH.existe;
    } else if (refus === MESSAGES_MOT_DE_PASSE.court) erreur = refus;
    else if (motDePasse !== (saisie.motDePasse2 ?? '')) erreur = MESSAGES_AUTH.differents;
    else if (refus) erreur = refus;

    let cree: { u: Utilisateur; societeId: string } | null = null;
    if (!erreur) {
      const hachage = await hacher(motDePasse);
      try {
        cree = await this.prisma.$transaction(async (tx) => {
          const u = await tx.utilisateur.create({
            data: {
              identifiant: v.email,
              nom: v.nom,
              role: creation.role,
              lecture: false,
              inscrit: true,
              motDePasse: hachage,
            },
          });
          return { u, societeId: await creation.relier(tx, u, v) };
        });
      } catch (e) {
        // deux inscriptions avec le même e-mail au même moment
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          erreur = MESSAGES_AUTH.existe;
        } else throw e;
      }
    }
    // une demande refusée compte aussi : on ne teste pas des e-mails en série
    await this.limites.inscriptionTentee(origine.ip);
    if (!cree) throw invalide(erreur);

    await this.limites.inscriptionFaite();
    await this.journal.noter(
      {
        type: 'inscription',
        motif: creation.motif(v.societe),
        identifiant: v.email,
        utilisateurId: cree.u.id,
        ...(cree.societeId ? { societeId: cree.societeId } : {}),
      },
      origine,
    );
    return { ...(await this.ouvrir(cree.u, origine)), societe: cree.societeId };
  }

  /**
   * « Voir comme » : ouvre l'écran exact d'un client, d'un comptable ou d'un collaborateur, en
   * lecture seule. Chaque passage est noté au journal, au nom de la personne qui regarde.
   */
  async voirComme(id: string, acteur: Compte, origine: ContexteRequete): Promise<SessionOuverte> {
    const cible = await this.prisma.utilisateur.findUnique({ where: { id } });
    if (!cible || !seRegarde(cible.role)) throw introuvable(MESSAGES_AUTH.vueInconnue);
    if (cible.bloqueLe) throw invalide(MESSAGES_AUTH.vueBloquee, 'bloque');
    const vue = await this.sessions.ouvrirVue(cible, {
      ip: origine.ip,
      agent: origine.agent,
      sessionId: origine.sessionId ?? '',
    });
    await this.journal.noter(
      {
        type: 'voir_comme',
        motif: `écran de ${cible.identifiant} regardé`,
        identifiant: acteur.identifiant,
        utilisateurId: acteur.id,
        details: { compte: cible.id, identifiant: cible.identifiant },
      },
      origine,
    );
    return vue;
  }

  // ── réglages de son propre compte ──

  private async utilisateur(compte: Compte): Promise<Utilisateur> {
    return this.prisma.utilisateur.findUniqueOrThrow({ where: { id: compte.id } });
  }

  async etatSecurite(compte: Compte): Promise<EtatSecurite> {
    const u = await this.utilisateur(compte);
    const dispo = this.configuration.doubleAuth;
    return {
      login: u.identifiant,
      totpDispo: dispo,
      totp: dispo && u.totpActif,
      obligatoire: dispo && codeObligatoire(u.role),
      secours: u.totpActif
        ? await this.prisma.codeSecours.count({ where: { utilisateurId: u.id, utiliseLe: null } })
        : 0,
    };
  }

  private exigerDoubleAuth(): void {
    if (!this.configuration.doubleAuth) throw invalide(MESSAGES_AUTH.totpArrete, 'off');
  }

  /** Prépare la double authentification : un secret à entrer dans l'application du téléphone. */
  async totpDebut(compte: Compte): Promise<{ secret: string; uri: string }> {
    this.exigerDoubleAuth();
    const u = await this.utilisateur(compte);
    if (u.totpActif) throw invalide(MESSAGES_AUTH.totpDeja, 'deja');
    const secret = nouveauSecret();
    await this.prisma.utilisateur.update({
      where: { id: u.id },
      data: { totpEnAttente: this.secrets.chiffrer(secret, USAGE_TOTP) },
    });
    return { secret, uri: adresseOtp(u.identifiant, secret) };
  }

  /**
   * Active la double authentification avec un premier code juste, et rend les
   * dix codes de secours (montrés une seule fois). Les autres appareils sont
   * déconnectés.
   */
  async totpConfirmer(
    compte: Compte,
    code: unknown,
    origine: ContexteRequete,
  ): Promise<{ ok: true; secours: string[] }> {
    this.exigerDoubleAuth();
    const u = await this.utilisateur(compte);
    const secret = this.secrets.dechiffrer(u.totpEnAttente, USAGE_TOTP);
    if (!secret || verifierCode(secret, code, 0, Date.now()) === null) {
      throw invalide(MESSAGES_AUTH.totpHeure, 'code');
    }
    const codes = nouveauxCodesSecours();
    await this.prisma.$transaction([
      this.prisma.codeSecours.deleteMany({ where: { utilisateurId: u.id } }),
      this.prisma.codeSecours.createMany({
        data: codes.map((c) => ({ utilisateurId: u.id, hachage: empreinteCodeSecours(c) })),
      }),
      this.prisma.utilisateur.update({
        where: { id: u.id },
        data: {
          totpActif: true,
          totpSecret: this.secrets.chiffrer(secret, USAGE_TOTP),
          totpEnAttente: null,
          totpDernierPas: 0,
        },
      }),
    ]);
    await this.sessions.revoquer(u.id, origine.sessionId);
    await this.journal.noter(
      {
        type: 'double_auth',
        motif: 'double authentification activée',
        identifiant: u.identifiant,
        utilisateurId: u.id,
      },
      origine,
    );
    return { ok: true, secours: codes };
  }

  /** Désactive la double authentification, contre un code juste ou un code de secours. */
  async totpDesactiver(compte: Compte, code: unknown, origine: ContexteRequete): Promise<void> {
    this.exigerDoubleAuth();
    const u = await this.utilisateur(compte);
    if (!(await this.codeAccepte(u, code))) throw invalide(MESSAGES_AUTH.code, 'code');
    await this.prisma.$transaction([
      this.prisma.codeSecours.deleteMany({ where: { utilisateurId: u.id } }),
      this.prisma.utilisateur.update({
        where: { id: u.id },
        data: { totpActif: false, totpSecret: null, totpEnAttente: null, totpDernierPas: 0 },
      }),
    ]);
    await this.journal.noter(
      {
        type: 'double_auth',
        motif: 'double authentification désactivée',
        identifiant: u.identifiant,
        utilisateurId: u.id,
      },
      origine,
    );
  }

  /** « Déconnecter tous mes autres appareils » : seule la session en cours reste ouverte. */
  async deconnecterAutres(compte: Compte, origine: ContexteRequete): Promise<void> {
    await this.sessions.revoquer(compte.id, origine.sessionId);
    await this.journal.noter(
      {
        type: 'sessions',
        motif: 'tous les appareils déconnectés',
        identifiant: compte.identifiant,
        utilisateurId: compte.id,
      },
      origine,
    );
  }

  /** Change son propre mot de passe ; les autres appareils sont déconnectés. */
  async changerMotDePasse(
    compte: Compte,
    saisie: z.infer<typeof schemaMotDePasse>,
    origine: ContexteRequete,
  ): Promise<void> {
    const u = await this.utilisateur(compte);
    const nouveau = saisie.nouveau ?? '';
    if (await this.limites.connexionBloquee(origine.ip, u.identifiant)) {
      throw new ErreurApi(429, 'bloque', MESSAGES_AUTH.bloque);
    }
    if (!(await verifier(u.motDePasse, saisie.actuel ?? '')).ok) {
      await this.journal.noter(
        {
          type: 'mot_de_passe',
          succes: false,
          motif: 'mot de passe actuel faux',
          identifiant: u.identifiant,
          utilisateurId: u.id,
        },
        origine,
      );
      await this.limites.echecConnexion(origine.ip, u.identifiant);
      throw invalide(MESSAGES_AUTH.actuel, 'actuel');
    }
    const refus = robustesse(nouveau, { identifiant: u.identifiant, nom: u.nom });
    if (refus) throw invalide(refus);
    if (nouveau === (saisie.actuel ?? '')) throw invalide(MESSAGES_AUTH.identique);
    await this.prisma.utilisateur.update({
      where: { id: u.id },
      data: { motDePasse: await hacher(nouveau) },
    });
    await this.sessions.revoquer(u.id, origine.sessionId);
    await this.journal.noter(
      {
        type: 'mot_de_passe',
        motif: 'mot de passe changé',
        identifiant: u.identifiant,
        utilisateurId: u.id,
      },
      origine,
    );
  }
}
