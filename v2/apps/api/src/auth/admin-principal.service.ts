import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ADMIN } from '../comptes/comptes.service';
import { Configuration } from '../config/configuration';
import { PrismaService } from '../prisma/prisma.service';
import { Journal } from '../securite/journal.service';
import { hacher } from '../securite/mots-de-passe';
import { Secrets } from '../securite/secrets';
import { SocietesService } from '../societes/societes.service';

/**
 * Au démarrage : la société principale et l'administrateur principal existent
 * toujours, comme en v1.
 *
 * L'administrateur principal a l'identifiant `admin` (champ laissé vide à la
 * connexion). Son mot de passe vient de COMPTA_PASSWORD : il est appliqué à la
 * création du compte, puis à nouveau chaque fois que la variable change.
 *
 * Quand un autre compte est super administrateur, `admin` peut devenir un
 * administrateur test. Changer COMPTA_PASSWORD lui rend alors tous ses droits et
 * retire son code à la connexion : c'est la clé de secours si le mot de passe ou le
 * téléphone du super administrateur est perdu (il faut déjà être maître du serveur
 * pour changer cette variable).
 */
@Injectable()
export class AdminPrincipal implements OnApplicationBootstrap {
  private readonly console = new Logger(AdminPrincipal.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configuration: Configuration,
    private readonly secrets: Secrets,
    private readonly societes: SocietesService,
    private readonly journal: Journal,
  ) {}

  /** Ce que le serveur fait au compte `admin` se lit aussi dans le journal des connexions. */
  private noter(
    utilisateurId: string,
    type: 'compte' | 'mot_de_passe',
    motif: string,
  ): Promise<void> {
    return this.journal.noter(
      { type, motif, identifiant: ADMIN, utilisateurId },
      { ip: '', agent: 'serveur' },
    );
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.societes.assurerPrincipale();
    await this.appliquer(this.configuration.env.COMPTA_PASSWORD);
    await this.garantirUnSuper();
  }

  /** Une base sans aucun super administrateur (retouchée à la main) : `admin` le redevient. */
  async garantirUnSuper(): Promise<void> {
    if (await this.prisma.utilisateur.count({ where: { role: 'SUPERADMIN' } })) return;
    const { id } = await this.prisma.utilisateur.update({
      where: { identifiant: ADMIN },
      data: { role: 'SUPERADMIN', generation: { increment: 1 } },
    });
    await this.noter(id, 'compte', "de nouveau super admin : il n'y en avait plus aucun");
    this.console.warn("Aucun super administrateur : le compte « admin » l'est de nouveau.");
  }

  async appliquer(motDePasse: string | undefined): Promise<void> {
    const admin = await this.prisma.utilisateur.findUnique({ where: { identifiant: ADMIN } });
    if (!motDePasse) {
      if (admin) return;
      throw new Error(
        "Définis un mot de passe d'au moins 10 caractères dans COMPTA_PASSWORD : il sert à créer l'administrateur principal.",
      );
    }
    if (motDePasse.length < 10) {
      throw new Error("Définis un mot de passe d'au moins 10 caractères dans COMPTA_PASSWORD.");
    }
    // trace du mot de passe déjà appliqué : une empreinte à clé, inutilisable sans le secret de l'application
    const trace = this.secrets.signer(motDePasse, 'mot-de-passe-admin');
    if (admin?.motDePasseEnv === trace) return;
    const donnees = { motDePasse: await hacher(motDePasse), motDePasseEnv: trace };
    if (!admin) {
      await this.prisma.utilisateur.create({
        data: {
          ...donnees,
          identifiant: ADMIN,
          nom: 'Administrateur',
          role: 'SUPERADMIN',
          principal: true,
        },
      });
      this.console.log('Administrateur principal créé (identifiant « admin »).');
      return;
    }
    // la variable a changé : nouveau mot de passe, et toutes les sessions de l'administrateur sont fermées
    // (au premier démarrage après une reprise de la v1, son code repris reste)
    const sansCode = !!admin.motDePasseEnv && admin.totpActif;
    await this.prisma.$transaction([
      this.prisma.utilisateur.update({
        where: { id: admin.id },
        data: {
          ...donnees,
          role: 'SUPERADMIN',
          principal: true,
          generation: { increment: 1 },
          ...(sansCode
            ? {
                totpActif: false,
                totpSecret: null,
                totpEnAttente: null,
                totpDernierPas: 0,
                codesSecours: { deleteMany: {} },
              }
            : {}),
        },
      }),
      this.prisma.session.deleteMany({ where: { utilisateurId: admin.id } }),
    ]);
    await this.noter(
      admin.id,
      'mot_de_passe',
      [
        'mot de passe changé sur le serveur (COMPTA_PASSWORD)',
        [
          admin.role === 'SUPERADMIN' ? '' : 'de nouveau super admin',
          sansCode ? 'code à la connexion retiré' : '',
        ]
          .filter(Boolean)
          .join(', '),
      ]
        .filter(Boolean)
        .join(' : '),
    );
    this.console.log(
      "Mot de passe de l'administrateur principal mis à jour depuis COMPTA_PASSWORD.",
    );
  }
}
