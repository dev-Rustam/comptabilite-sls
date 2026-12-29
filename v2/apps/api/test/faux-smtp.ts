import { type AddressInfo, type Server, type Socket, createServer } from 'node:net';

/** Un mail reçu par la fausse boîte. */
export interface MailRecu {
  de: string;
  a: string[];
  /** Le message entier, en-têtes compris. */
  brut: string;
}

/**
 * Une fausse boîte mail (SMTP), sur cette machine : elle vérifie le mot de passe et garde ce qu'on
 * lui envoie. Aucun mail ne sort pendant les tests.
 */
export class FausseBoite {
  readonly mails: MailRecu[] = [];
  /** Adresses que la boîte refuse. */
  readonly refusees = new Set<string>();
  private readonly prises = new Set<Socket>();

  private constructor(
    private readonly serveur: Server,
    private readonly motDePasse: string,
  ) {}

  static async ouvrir(motDePasse: string): Promise<FausseBoite> {
    const serveur = createServer((prise) => boite.repondre(prise));
    const boite = new FausseBoite(serveur, motDePasse);
    await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
    return boite;
  }

  get port(): number {
    return (this.serveur.address() as AddressInfo).port;
  }

  async fermer(): Promise<void> {
    for (const p of this.prises) p.destroy();
    await new Promise((ok) => this.serveur.close(ok));
  }

  private repondre(prise: Socket): void {
    this.prises.add(prise);
    prise.on('close', () => this.prises.delete(prise));
    prise.on('error', () => undefined);
    const dire = (ligne: string): boolean => prise.write(ligne + '\r\n');
    let reste = '';
    let mail: MailRecu = { de: '', a: [], brut: '' };
    let contenu = false;
    let connecte = false;
    dire('220 boite.exemple.test ESMTP');
    prise.on('data', (octets) => {
      reste += octets.toString('utf8');
      for (;;) {
        if (contenu) {
          const fin = reste.indexOf('\r\n.\r\n');
          if (fin < 0) return;
          this.mails.push({ ...mail, brut: reste.slice(0, fin) });
          reste = reste.slice(fin + 5);
          contenu = false;
          mail = { de: '', a: [], brut: '' };
          dire('250 recu');
          continue;
        }
        const saut = reste.indexOf('\r\n');
        if (saut < 0) return;
        const ligne = reste.slice(0, saut);
        reste = reste.slice(saut + 2);
        const adresse = /<([^>]*)>/.exec(ligne)?.[1] ?? '';
        if (/^EHLO/i.test(ligne)) {
          dire('250-boite.exemple.test');
          dire('250 AUTH PLAIN');
        } else if (/^AUTH PLAIN /i.test(ligne)) {
          const [, , passe] = Buffer.from(ligne.slice(11), 'base64').toString('utf8').split('\0');
          connecte = passe === this.motDePasse;
          dire(connecte ? '235 bienvenue' : '535 mot de passe refuse');
        } else if (/^MAIL FROM/i.test(ligne)) {
          mail.de = adresse;
          dire(connecte ? '250 ok' : '530 connecte-toi');
        } else if (/^RCPT TO/i.test(ligne)) {
          const refusee = this.refusees.has(adresse);
          if (!refusee) mail.a.push(adresse);
          dire(refusee ? '550 adresse inconnue' : '250 ok');
        } else if (/^DATA/i.test(ligne)) {
          contenu = true;
          dire('354 envoie');
        } else if (/^QUIT/i.test(ligne)) {
          dire('221 au revoir');
          prise.end();
        } else dire('250 ok');
      }
    });
  }
}

/** Le texte lisible d'un mail reçu : en-têtes, puis les deux versions, décodées. */
export function lisible(m: MailRecu): string {
  const mots = m.brut
    .replace(/\r\n[ \t]+/g, ' ')
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?utf-8\?([QB])\?([^?]*)\?=/gi, (_, genre: string, t: string) =>
      genre.toUpperCase() === 'B' ? Buffer.from(t, 'base64').toString('utf8') : quoted(t, true),
    );
  return mots
    .split(/\r\n--[^\r\n]+\r\n/)
    .map((partie) => {
      const [entetes = '', ...corps] = partie.split('\r\n\r\n');
      const texte = corps.join('\r\n\r\n');
      if (/base64/i.test(entetes))
        return entetes + '\n' + Buffer.from(texte, 'base64').toString('utf8');
      return entetes + '\n' + (/quoted-printable/i.test(entetes) ? quoted(texte, false) : texte);
    })
    .join('\n');
}

const quoted = (t: string, entete: boolean): string =>
  Buffer.from(
    Buffer.from(entete ? t.replace(/_/g, ' ') : t.replace(/=\r\n/g, ''), 'utf8')
      .toString('latin1')
      .replace(/=([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))),
    'latin1',
  ).toString('utf8');
