/**
 * Lecture d'un fichier XML, sans bibliothèque : juste ce qu'il faut pour les
 * factures électroniques (UBL, CII, Factur-X).
 *
 * Par sécurité, aucune entité déclarée par le fichier n'est suivie : seules
 * `&lt;`, `&gt;`, `&amp;`, `&quot;`, `&apos;` et les codes de caractère sont
 * acceptés, et rien n'est jamais chargé depuis l'extérieur.
 */

export interface XmlElement {
  /** Nom complet, avec son préfixe (`ram:ID`). */
  nom: string;
  /** Nom sans préfixe (`ID`). */
  local: string;
  attrs: Record<string, string>;
  enfants: XmlElement[];
  /** Texte et éléments, dans l'ordre du fichier. */
  contenu: (string | XmlElement)[];
}

const ENTITES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
};

class XmlInvalide extends Error {}

function decoder(texte: string): string {
  if (!texte.includes('&')) return texte;
  return texte.replace(/&([^;&\s]*);?/g, (tout: string, nom: string) => {
    if (!tout.endsWith(';')) throw new XmlInvalide('entité non terminée');
    if (nom.startsWith('#')) {
      const code = /^#x[0-9a-f]+$/i.test(nom)
        ? parseInt(nom.slice(2), 16)
        : /^#\d+$/.test(nom)
          ? parseInt(nom.slice(1), 10)
          : NaN;
      if (!(code > 0 && code <= 0x10ffff)) throw new XmlInvalide('code de caractère invalide');
      return String.fromCodePoint(code);
    }
    const valeur = ENTITES[nom];
    if (valeur === undefined) throw new XmlInvalide('entité inconnue');
    return valeur;
  });
}

/** Lit un document XML. Rend son élément racine, ou `null` s'il est mal formé. */
export function parseXml(source: string): XmlElement | null {
  // comme tout lecteur XML : les fins de ligne deviennent de simples `\n`
  const s = (source.charCodeAt(0) === 0xfeff ? source.slice(1) : source).replace(/\r\n?/g, '\n');
  let i = 0;
  const fin = (marque: string, depuis: number): number => {
    const k = s.indexOf(marque, depuis);
    if (k < 0) throw new XmlInvalide('fin manquante : ' + marque);
    return k;
  };
  /** Passe une instruction `<? … ?>`. */
  const instruction = (): void => {
    // la déclaration `<?xml … ?>` n'est permise qu'au tout début du fichier
    if (i > 0 && /^<\?xml[\s?]/i.test(s.slice(i, i + 6))) {
      throw new XmlInvalide('déclaration XML mal placée');
    }
    i = fin('?>', i + 2) + 2;
  };
  /** Passe les blancs, commentaires et instructions ; hors de la racine, aussi le DOCTYPE. */
  const passer = (horsRacine: boolean): void => {
    for (;;) {
      while (i < s.length && /\s/.test(s[i] as string)) i++;
      if (s.startsWith('<!--', i)) i = fin('-->', i + 4) + 3;
      else if (s.startsWith('<?', i)) instruction();
      else if (horsRacine && s.startsWith('<!DOCTYPE', i)) {
        let niveau = 0;
        for (i += 9; i < s.length; i++) {
          if (s[i] === '[') niveau++;
          else if (s[i] === ']') niveau--;
          else if (s[i] === '>' && niveau <= 0) break;
        }
        if (i >= s.length) throw new XmlInvalide('DOCTYPE non terminé');
        i++;
      } else return;
    }
  };
  const nom = (): string => {
    const debut = i;
    while (i < s.length && !/[\s/>=<]/.test(s[i] as string)) i++;
    if (i === debut) throw new XmlInvalide('nom attendu');
    return s.slice(debut, i);
  };
  /** Préfixe d'un nom (`ram` pour `ram:ID`), ou '' s'il n'en a pas. */
  const prefixe = (n: string): string => {
    const k = n.indexOf(':');
    if (k < 0) return '';
    if (k === 0 || k === n.length - 1 || n.indexOf(':', k + 1) >= 0) {
      throw new XmlInvalide('nom invalide : ' + n);
    }
    return n.slice(0, k);
  };
  /** Vérifie que les préfixes de l'élément sont déclarés ; rend ceux connus de ses enfants. */
  const espaces = (e: XmlElement, herites: ReadonlySet<string>): ReadonlySet<string> => {
    let connus = herites;
    for (const cle of Object.keys(e.attrs)) {
      if (cle.startsWith('xmlns:')) {
        if (connus === herites) connus = new Set(herites);
        (connus as Set<string>).add(cle.slice(6));
      }
    }
    for (const n of [e.nom, ...Object.keys(e.attrs)]) {
      const p = prefixe(n);
      if (p && p !== 'xml' && p !== 'xmlns' && !connus.has(p)) {
        throw new XmlInvalide('préfixe non déclaré : ' + p);
      }
    }
    return connus;
  };
  const element = (herites: ReadonlySet<string>): XmlElement => {
    i++; // <
    const n = nom();
    const e: XmlElement = {
      nom: n,
      local: n.slice(n.indexOf(':') + 1),
      attrs: {},
      enfants: [],
      contenu: [],
    };
    for (;;) {
      while (i < s.length && /\s/.test(s[i] as string)) i++;
      if (s[i] === '>') {
        i++;
        break;
      }
      if (s.startsWith('/>', i)) {
        i += 2;
        espaces(e, herites);
        return e;
      }
      const cle = nom();
      while (/\s/.test(s[i] ?? '')) i++;
      if (s[i] !== '=') throw new XmlInvalide('= attendu');
      i++;
      while (/\s/.test(s[i] ?? '')) i++;
      const guillemet = s[i];
      if (guillemet !== '"' && guillemet !== "'") throw new XmlInvalide('guillemet attendu');
      const k = fin(guillemet, i + 1);
      const valeur = s.slice(i + 1, k);
      if (valeur.includes('<') || Object.hasOwn(e.attrs, cle)) {
        throw new XmlInvalide('attribut invalide');
      }
      // dans un attribut, tabulations et retours à la ligne valent une espace
      e.attrs[cle] = decoder(valeur.replace(/[\t\n]/g, ' '));
      i = k + 1;
    }
    const connus = espaces(e, herites);
    for (;;) {
      const k = s.indexOf('<', i);
      if (k < 0) throw new XmlInvalide('élément non fermé : ' + n);
      if (k > i) e.contenu.push(decoder(s.slice(i, k)));
      i = k;
      if (s.startsWith('</', i)) {
        i += 2;
        if (nom() !== n) throw new XmlInvalide('mauvaise fermeture : ' + n);
        while (/\s/.test(s[i] ?? '')) i++;
        if (s[i] !== '>') throw new XmlInvalide('> attendu');
        i++;
        return e;
      }
      if (s.startsWith('<!--', i)) i = fin('-->', i + 4) + 3;
      else if (s.startsWith('<![CDATA[', i)) {
        const f = fin(']]>', i + 9);
        e.contenu.push(s.slice(i + 9, f));
        i = f + 3;
      } else if (s.startsWith('<?', i)) instruction();
      else if (s.startsWith('<!', i)) throw new XmlInvalide('déclaration mal placée');
      else {
        const enfant = element(connus);
        e.enfants.push(enfant);
        e.contenu.push(enfant);
      }
    }
  };
  try {
    passer(true);
    if (s[i] !== '<') return null;
    const racine = element(new Set());
    passer(false);
    return i >= s.length ? racine : null;
  } catch (e) {
    // un fichier piégé peut emboîter des milliers d'éléments : la pile déborde, il est refusé
    if (e instanceof XmlInvalide || e instanceof RangeError) return null;
    throw e;
  }
}

/** Tout le texte d'un élément et de ses descendants. */
export function xmlTexte(e: XmlElement | null | undefined): string {
  if (!e) return '';
  return e.contenu.map((c) => (typeof c === 'string' ? c : xmlTexte(c))).join('');
}

/** Tous les descendants de ce nom (sans préfixe), dans l'ordre du fichier. */
export function xmlTous(racine: XmlElement | null | undefined, local: string): XmlElement[] {
  const trouves: XmlElement[] = [];
  const visiter = (e: XmlElement): void => {
    for (const enfant of e.enfants) {
      if (enfant.local === local) trouves.push(enfant);
      visiter(enfant);
    }
  };
  if (racine) visiter(racine);
  return trouves;
}
