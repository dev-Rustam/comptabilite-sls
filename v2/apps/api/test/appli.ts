import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configurer } from '../src/commun/application';
import { Horloge } from '../src/commun/horloge';
import { Reseau } from '../src/commun/reseau';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import { Limites } from '../src/securite/limites.service';
import { Taches } from '../src/taches/taches';

/** Mot de passe de l'administrateur principal dans les tests (voir `environnement.ts`). */
export const MOT_DE_PASSE_ADMIN = 'administrateur-des-tests';

/** Mot de passe des comptes créés par `Appli.compte` (inventé pour les tests). */
export const MOT_DE_PASSE_COMPTE = 'un-bon-mot-de-passe-42';

type Methode = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** Un « navigateur » de test : il garde son jeton de session et son adresse. */
export class Visiteur {
  jeton = '';

  constructor(
    private readonly appli: Appli,
    /** Adresse d'où viennent les requêtes (dernière de X-Forwarded-For, comme derrière Coolify). */
    readonly ip = '203.0.113.10',
  ) {}

  /** Une requête telle que le site l'envoie : jeton de session et en-tête anti-CSRF sur les écritures. */
  requete(methode: Methode, chemin: string): request.Test {
    const serveur = request(this.appli.app.getHttpServer());
    let r = serveur[methode](chemin).set('X-Forwarded-For', `198.51.100.99, ${this.ip}`);
    if (this.jeton) r = r.set('Authorization', `Bearer ${this.jeton}`);
    if (methode !== 'get') r = r.set('X-Compta', '1');
    return r;
  }

  get(chemin: string): request.Test {
    return this.requete('get', chemin);
  }
  post(chemin: string, corps?: object): request.Test {
    return this.requete('post', chemin).send(corps ?? {});
  }
  put(chemin: string, corps: object): request.Test {
    return this.requete('put', chemin).send(corps);
  }
  patch(chemin: string, corps: object): request.Test {
    return this.requete('patch', chemin).send(corps);
  }
  delete(chemin: string): request.Test {
    return this.requete('delete', chemin);
  }

  /** Dépose un fichier comme le fait l'écran : contenu brut, nom dans `X-Filename`. */
  deposer(
    societeId: string,
    nom: string,
    contenu: Buffer | string,
    type = 'application/octet-stream',
  ): request.Test {
    return this.requete('post', `/societes/${societeId}/fichiers`)
      .set('X-Filename', encodeURIComponent(nom))
      .set('Content-Type', type)
      .send(typeof contenu === 'string' ? Buffer.from(contenu, 'utf8') : contenu);
  }

  /** Télécharge un fichier : le contenu arrive en octets dans `body`. */
  telecharger(id: string): request.Test {
    return this.octets(`/fichiers/${id}`);
  }

  /** Lit une adresse et rend son contenu en octets dans `body`. */
  octets(chemin: string): request.Test {
    return this.get(chemin)
      .buffer(true)
      .parse((reponse, fin) => {
        const morceaux: Buffer[] = [];
        reponse.on('data', (m: Buffer) => morceaux.push(m));
        reponse.on('end', () => fin(null, Buffer.concat(morceaux)));
      });
  }

  /** Se connecte (sans double authentification) et garde le jeton. */
  async connecter(identifiant: string, motDePasse: string): Promise<this> {
    const r = await this.post('/auth/connexion', { identifiant, motDePasse });
    if (r.status !== 200 || r.body.etape !== 'ok') {
      throw new Error(
        `Connexion de « ${identifiant} » refusée : ${r.status} ${JSON.stringify(r.body)}`,
      );
    }
    this.jeton = r.body.jeton as string;
    return this;
  }
}

/** L'API lancée pour un fichier de tests. */
export class Appli {
  private constructor(
    readonly app: NestExpressApplication,
    private readonly avant: Record<string, string | undefined>,
    /** Dossier temporaire des fichiers déposés. */
    readonly dossier: string,
  ) {}

  get prisma(): PrismaService {
    return this.app.get(PrismaService);
  }
  get redis(): RedisService {
    return this.app.get(RedisService);
  }
  get limites(): Limites {
    return this.app.get(Limites);
  }
  get horloge(): Horloge {
    return this.app.get(Horloge);
  }
  get reseau(): Reseau {
    return this.app.get(Reseau);
  }
  get taches(): Taches {
    return this.app.get(Taches);
  }

  /**
   * Lance l'API sur une base et un Redis vidés.
   *
   * @param env variables d'environnement propres à ce lancement (`undefined` retire la variable)
   * @param garder vrai pour ne pas vider la base (second lancement dans un même fichier)
   */
  static async demarrer(
    env: Record<string, string | undefined> = {},
    garder = false,
  ): Promise<Appli> {
    const dossier = mkdtempSync(join(tmpdir(), 'compta-test-'));
    const reglages: Record<string, string | undefined> = { COMPTA_DATA: dossier, ...env };
    const avant: Record<string, string | undefined> = {};
    for (const [nom, valeur] of Object.entries(reglages)) {
      avant[nom] = process.env[nom];
      if (valeur === undefined) delete process.env[nom];
      else process.env[nom] = valeur;
    }
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configurer(app);
    const appli = new Appli(app, avant, dossier);
    if (!garder) await appli.vider();
    await app.init();
    // la pause après un essai raté est vérifiée par un test à part
    appli.limites.pauseEchec = 0;
    // aucun appel ne sort pendant les tests : chaque test branche son faux réseau
    appli.reseau.recuperer = (adresse) =>
      Promise.reject(
        new Error(
          `Appel réseau inattendu pendant un test : ${String(adresse instanceof Request ? adresse.url : adresse)}`,
        ),
      );
    return appli;
  }

  /** Vide toutes les tables et le Redis des tests. */
  async vider(): Promise<void> {
    const prisma = this.app.get(PrismaService);
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
    if (tables.length) {
      await prisma.$executeRawUnsafe(
        `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
      );
    }
    await this.redis.client.flushdb();
  }

  visiteur(ip?: string): Visiteur {
    return new Visiteur(this, ip);
  }

  /** Un visiteur connecté comme administrateur principal. */
  admin(ip?: string): Promise<Visiteur> {
    return this.visiteur(ip).connecter('', MOT_DE_PASSE_ADMIN);
  }

  /** Crée un compte (par l'administrateur principal) et rend son visiteur, connecté. */
  async compte(o: {
    identifiant: string;
    role: 'client' | 'comptable' | 'superadmin' | 'admintest';
    societes?: string[];
    lecture?: boolean;
  }): Promise<Visiteur> {
    const admin = await this.admin();
    const r = await admin.post('/comptes', {
      login: o.identifiant,
      nom: o.identifiant,
      role: o.role,
      societes: o.societes ?? [],
      lecture: o.lecture ?? false,
      password: MOT_DE_PASSE_COMPTE,
    });
    if (r.status !== 200)
      throw new Error(`Compte « ${o.identifiant} » refusé : ${r.status} ${JSON.stringify(r.body)}`);
    return this.visiteur().connecter(o.identifiant, MOT_DE_PASSE_COMPTE);
  }

  async fermer(): Promise<void> {
    await this.app.close();
    for (const [nom, valeur] of Object.entries(this.avant)) {
      if (valeur === undefined) delete process.env[nom];
      else process.env[nom] = valeur;
    }
    rmSync(this.dossier, { recursive: true, force: true });
  }
}
