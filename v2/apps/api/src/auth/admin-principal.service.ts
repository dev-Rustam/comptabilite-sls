import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ADMIN } from '../comptes/comptes.service';
import { Configuration } from '../config/configuration';
import { PrismaService } from '../prisma/prisma.service';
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
 */
@Injectable()
export class AdminPrincipal implements OnApplicationBootstrap {
  private readonly console = new Logger(AdminPrincipal.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configuration: Configuration,
    private readonly secrets: Secrets,
    private readonly societes: SocietesService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.societes.assurerPrincipale();
    await this.appliquer(this.configuration.env.COMPTA_PASSWORD);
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
    await this.prisma.$transaction([
      this.prisma.utilisateur.update({
        where: { id: admin.id },
        data: { ...donnees, role: 'SUPERADMIN', principal: true, generation: { increment: 1 } },
      }),
      this.prisma.session.deleteMany({ where: { utilisateurId: admin.id } }),
    ]);
    this.console.log(
      "Mot de passe de l'administrateur principal mis à jour depuis COMPTA_PASSWORD.",
    );
  }
}
