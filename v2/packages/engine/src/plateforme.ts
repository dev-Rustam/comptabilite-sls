/**
 * Les deux seuls outils de la plateforme dont le moteur a besoin : lire et
 * écrire du texte dans des octets. Ils existent partout (Node.js et
 * navigateurs) ; les décrire ici évite au moteur de dépendre des types de
 * Node.js ou du navigateur.
 */
interface Decodeur {
  decode(octets?: ArrayBufferView | ArrayBuffer): string;
}
interface Encodeur {
  encode(texte?: string): Uint8Array;
}
interface Plateforme {
  TextDecoder: new (encodage?: string, options?: { fatal?: boolean }) => Decodeur;
  TextEncoder: new () => Encodeur;
}

const plateforme = globalThis as unknown as Plateforme;

/** Un lecteur de texte dans l'encodage donné (`utf-8`, `windows-1252`, `latin1`…). */
export const decodeur = (encodage: string, options?: { fatal?: boolean }): Decodeur =>
  new plateforme.TextDecoder(encodage, options);

/** Un traducteur de texte en octets UTF-8. */
export const encodeur = (): Encodeur => new plateforme.TextEncoder();
