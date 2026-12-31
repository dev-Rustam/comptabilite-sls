import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Dossier } from '@compta/engine';
import { COLLECTIONS_V1 } from '../src/dossier/tables';
import { hotp, pasActuel } from '../src/securite/totp';

/**
 * La vraie v1 (`server.js` à la racine du dépôt), lancée telle quelle sur un
 * dossier de données temporaire.
 *
 * Les tests de la reprise s'en servent pour fabriquer un dossier de données
 * comme la v1 l'écrit vraiment, avec des données inventées : c'est ce dossier
 * que le script de reprise doit savoir lire.
 */

const SERVEUR = join(__dirname, '..', '..', '..', '..', 'server.js');

/** Mot de passe de l'administrateur principal de la v1 dans les tests (inventé). */
export const MOT_DE_PASSE_ADMIN_V1 = 'administrateur-de-la-v1';

/** Un port libre sur cette machine. */
function portLibre(): Promise<number> {
  return new Promise((ok, ko) => {
    const s = createServer();
    s.once('error', ko);
    s.listen(0, '127.0.0.1', () => {
      const adresse = s.address();
      const port = typeof adresse === 'object' && adresse ? adresse.port : 0;
      s.close(() => ok(port));
    });
  });
}

export interface ReponseV1 {
  status: number;
  /** Le corps, lu comme du JSON quand c'en est. */
  corps: unknown;
  /** Adresse de redirection, s'il y en a une. */
  vers: string | null;
}

/** Un « navigateur » branché sur la v1 : il garde son cookie de session. */
export class VisiteurV1 {
  /** Cookies gardés : `compta` (session) et `pre` (étape du code). */
  private readonly cookies = new Map<string, string>();

  constructor(
    private readonly url: string,
    /** Adresse annoncée (la v1 lit la dernière de X-Forwarded-For). */
    readonly ip: string,
  ) {}

  private async envoyer(
    methode: string,
    chemin: string,
    corps?: { type: string; contenu: string | Uint8Array<ArrayBuffer> },
    entetes: Record<string, string> = {},
  ): Promise<ReponseV1> {
    const cookie = [...this.cookies].map(([nom, valeur]) => `${nom}=${valeur}`).join('; ');
    const reponse = await fetch(this.url + chemin, {
      method: methode,
      redirect: 'manual',
      headers: {
        'X-Forwarded-For': this.ip,
        'User-Agent': 'essai-de-reprise',
        'X-Compta': '1',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(corps ? { 'Content-Type': corps.type } : {}),
        ...entetes,
      },
      ...(corps ? { body: corps.contenu } : {}),
    });
    for (const ligne of reponse.headers.getSetCookie()) {
      const [paire = ''] = ligne.split(';');
      const egal = paire.indexOf('=');
      const nom = paire.slice(0, egal).trim();
      const valeur = paire.slice(egal + 1).trim();
      if (valeur) this.cookies.set(nom, valeur);
      else this.cookies.delete(nom);
    }
    const texte = await reponse.text();
    let lu: unknown = texte;
    try {
      lu = JSON.parse(texte);
    } catch {
      // une page HTML : on garde le texte
    }
    return { status: reponse.status, corps: lu, vers: reponse.headers.get('location') };
  }

  private formulaire(chemin: string, champs: Record<string, string>): Promise<ReponseV1> {
    return this.envoyer('POST', chemin, {
      type: 'application/x-www-form-urlencoded',
      contenu: new URLSearchParams(champs).toString(),
    });
  }

  /**
   * Se connecte par la page de connexion de la v1.
   *
   * @param code le code de sécurité à donner si la double authentification est active
   * @returns vrai si la session est ouverte
   */
  async connecter(login: string, motDePasse: string, code?: string): Promise<boolean> {
    const r = await this.formulaire('/login', { login, password: motDePasse });
    if (r.status === 303 && r.vers === '/login/code' && code !== undefined) {
      const suite = await this.formulaire('/login/code', { code });
      return suite.status === 303 && suite.vers === '/';
    }
    return r.status === 303 && r.vers === '/';
  }

  /** Crée un compte par la page d'inscription publique ; rend l'identifiant de la société créée. */
  async inscrire(o: {
    nom: string;
    email: string;
    motDePasse: string;
    societe: string;
    siret?: string;
  }): Promise<string> {
    const r = await this.formulaire('/inscription', {
      nom: o.nom,
      email: o.email,
      password: o.motDePasse,
      password2: o.motDePasse,
      societe: o.societe,
      siret: o.siret ?? '',
    });
    const societe = /^\/\?s=([a-z0-9]+)$/.exec(r.vers ?? '')?.[1];
    if (r.status !== 303 || !societe) {
      throw new Error(`Inscription refusée par la v1 : ${r.status}`);
    }
    return societe;
  }

  /** Une requête à l'API de la v1 ; échoue si la v1 répond autre chose que 200. */
  async api<T = unknown>(
    methode: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    chemin: string,
    corps?: unknown,
    societe = 'main',
  ): Promise<T> {
    const r = await this.essayer(methode, chemin, corps, societe);
    if (r.status !== 200) {
      throw new Error(
        `La v1 a refusé ${methode} ${chemin} : ${r.status} ${JSON.stringify(r.corps)}`,
      );
    }
    return r.corps as T;
  }

  /** Une requête à l'API de la v1, quelle que soit la réponse. */
  essayer(methode: string, chemin: string, corps?: unknown, societe = 'main'): Promise<ReponseV1> {
    return this.envoyer(
      methode,
      chemin,
      corps === undefined
        ? undefined
        : { type: 'application/json', contenu: JSON.stringify(corps) },
      { 'X-Societe': societe },
    );
  }

  /** Dépose un fichier comme le fait l'écran de la v1 ; rend son identifiant. */
  async deposer(nom: string, contenu: Buffer, societe = 'main'): Promise<string> {
    const r = await this.envoyer(
      'POST',
      '/api/upload',
      { type: 'application/octet-stream', contenu: new Uint8Array(contenu) },
      { 'X-Filename': encodeURIComponent(nom), 'X-Societe': societe },
    );
    if (r.status !== 200) {
      throw new Error(`La v1 a refusé le fichier ${nom} : ${r.status} ${JSON.stringify(r.corps)}`);
    }
    return (r.corps as { id: string }).id;
  }

  /** Télécharge un fichier déposé. */
  async telecharger(id: string): Promise<{ status: number; contenu: Buffer }> {
    const cookie = [...this.cookies].map(([nom, valeur]) => `${nom}=${valeur}`).join('; ');
    const r = await fetch(`${this.url}/_blob/${id}`, {
      headers: { 'X-Forwarded-For': this.ip, Cookie: cookie },
    });
    return { status: r.status, contenu: Buffer.from(await r.arrayBuffer()) };
  }

  /** Écrit une fiche (`PUT /api/doc/<liste>/<id>`), comme l'écran de la v1. */
  ecrire(liste: string, id: string, fiche: unknown, societe = 'main'): Promise<unknown> {
    return this.api('PUT', `/api/doc/${liste}/${encodeURIComponent(id)}`, fiche, societe);
  }

  /** Écrit un dossier entier dans une société, fiche par fiche (identifiants gardés). */
  async ecrireDossier(d: Dossier, societe = 'main'): Promise<void> {
    for (const [nom, doc] of [
      ['societe', d.cfg],
      ['taux', d.taux],
      ['ouverture', d.ouv],
      ['social', d.soc],
    ] as const) {
      // comme l'écran : un réglage jamais rempli n'est pas enregistré
      if (Object.keys(doc).length) await this.ecrire('config', nom, doc, societe);
    }
    for (const liste of COLLECTIONS_V1) {
      for (const fiche of d[liste] as { id: string }[]) {
        const { id, ...donnees } = fiche;
        await this.ecrire(liste, id, donnees, societe);
      }
    }
  }

  /**
   * Active la double authentification du compte connecté.
   *
   * @returns le secret et les codes de secours, en clair
   */
  async activerDoubleAuth(): Promise<{ secret: string; codes: string[] }> {
    const { secret } = await this.api<{ secret: string }>('POST', '/api/securite/totp/start', {});
    const { secours } = await this.api<{ secours: string[] }>(
      'POST',
      '/api/securite/totp/confirm',
      { code: codeTotp(secret) },
    );
    return { secret, codes: secours };
  }
}

/** Le code à 6 chiffres du moment pour un secret. */
export const codeTotp = (secret: string): string => hotp(secret, pasActuel(Date.now()));

/** Un code à 6 chiffres que ce secret ne donne pas en ce moment. */
export function codeFaux(secret: string): string {
  const maintenant = pasActuel(Date.now());
  const bons = new Set([-2, -1, 0, 1, 2].map((d) => hotp(secret, maintenant + d)));
  let n = 0;
  while (bons.has(String(n).padStart(6, '0'))) n++;
  return String(n).padStart(6, '0');
}

/**
 * Le téléphone d'une personne : il donne les codes à 6 chiffres de son secret.
 *
 * La v1 comme la v2 n'acceptent un code qu'une fois, et seulement s'il est
 * plus récent que le dernier qu'elles ont accepté. Le téléphone retient donc,
 * pour chacune, le dernier code donné, et en donne un plus récent à chaque
 * demande : celui des 30 secondes en cours, sinon celui des 30 secondes
 * suivantes (les deux serveurs l'acceptent) ; si les deux ont servi, il attend.
 */
export class Telephone {
  private readonly dernier = { v1: 0, v2: 0 };

  constructor(readonly secret: string) {}

  /** Un code que ce serveur n'a encore jamais vu. */
  async code(serveur: 'v1' | 'v2'): Promise<string> {
    for (;;) {
      const maintenant = pasActuel(Date.now());
      const pas = Math.max(this.dernier[serveur] + 1, maintenant);
      if (pas <= maintenant + 1) {
        this.dernier[serveur] = pas;
        return hotp(this.secret, pas);
      }
      await new Promise((ok) => setTimeout(ok, 500));
    }
  }

  /** Le dernier code donné à ce serveur : il a déjà servi. */
  dejaServi(serveur: 'v1' | 'v2'): string {
    return hotp(this.secret, this.dernier[serveur]);
  }

  /** Une reprise vient d'avoir lieu : la v2 connaît le dernier code accepté par la v1. */
  reprise(): void {
    this.dernier.v2 = Math.max(this.dernier.v2, this.dernier.v1);
  }
}

/** La v1 en marche. */
export class ServeurV1 {
  private constructor(
    private readonly processus: ChildProcess,
    readonly url: string,
    /** Le dossier de données de la v1. */
    readonly dossier: string,
  ) {}

  /**
   * Lance `server.js` sur un dossier de données.
   *
   * @param dossier dossier de données à reprendre ; par défaut, un dossier temporaire tout neuf
   * @param env variables en plus (`COMPTA_2FA=1` est déjà réglée)
   */
  static async demarrer(dossier?: string, env: Record<string, string> = {}): Promise<ServeurV1> {
    const donnees = dossier ?? mkdtempSync(join(tmpdir(), 'compta-v1-'));
    const port = await portLibre();
    const processus = spawn(process.execPath, [SERVEUR], {
      // rien de l'environnement des tests ne passe à la v1 : ni clé, ni réglage
      env: {
        PATH: process.env.PATH ?? '',
        PORT: String(port),
        HOST: '127.0.0.1',
        COMPTA_DATA: donnees,
        COMPTA_PASSWORD: MOT_DE_PASSE_ADMIN_V1,
        COMPTA_2FA: '1',
        TZ: 'Europe/Paris',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let sortie = '';
    await new Promise<void>((ok, ko) => {
      const delai = setTimeout(() => ko(new Error(`La v1 n'a pas démarré : ${sortie}`)), 20_000);
      const lire = (morceau: Buffer): void => {
        sortie += morceau.toString('utf8');
        if (sortie.includes('Ma compta tourne sur')) {
          clearTimeout(delai);
          ok();
        }
      };
      processus.stdout?.on('data', lire);
      processus.stderr?.on('data', lire);
      processus.once('exit', (code) => {
        clearTimeout(delai);
        ko(new Error(`La v1 s'est arrêtée au démarrage (code ${code}) : ${sortie}`));
      });
    });
    return new ServeurV1(processus, `http://127.0.0.1:${port}`, donnees);
  }

  visiteur(ip = '203.0.113.20'): VisiteurV1 {
    return new VisiteurV1(this.url, ip);
  }

  /** Un visiteur connecté comme administrateur principal de la v1. */
  async admin(code?: string): Promise<VisiteurV1> {
    const v = this.visiteur();
    if (!(await v.connecter('', MOT_DE_PASSE_ADMIN_V1, code))) {
      throw new Error("Connexion de l'administrateur principal refusée par la v1");
    }
    return v;
  }

  /** Arrête la v1 : ses fichiers ne bougent plus. */
  async arreter(): Promise<void> {
    if (this.processus.exitCode !== null) return;
    await new Promise<void>((ok) => {
      this.processus.once('exit', () => ok());
      this.processus.kill('SIGTERM');
    });
  }
}
