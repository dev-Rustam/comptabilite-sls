/**
 * Les liens des mails. Le cookie de session n'accompagne pas un clic venu d'un autre site : le mail
 * mène donc à la page `/ouvrir`, qui repart d'elle-même vers la bonne page. Si la personne doit
 * d'abord se connecter, elle y arrive juste après.
 */

const AIDE = 'compta:aide';
const SUITE = 'compta:suite';

/** La seule page qu'un lien peut demander : une conversation du support. Jamais un autre site. */
const PERMISE = /^\/admin\/support(\/[a-z0-9]{10,40})?$/;

const memoire = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    // stockage refusé par le navigateur : la personne arrive sur sa page d'accueil
    return null;
  }
};

const prendre = (cle: string): string => {
  const m = memoire();
  const v = m?.getItem(cle) ?? '';
  m?.removeItem(cle);
  return v;
};

/** Retient ce que demande le lien, et rend la page où aller. */
export function suivreLien(ancre: string): string {
  const cible = ancre.replace(/^#/, '');
  if (cible === 'aide') memoire()?.setItem(AIDE, '1');
  if (!PERMISE.test(cible)) return '/';
  memoire()?.setItem(SUITE, cible);
  return cible;
}

/** Le lien d'un mail demandait-il d'ouvrir « Aide » ? Une seule fois. */
export const aideDemandee = (): boolean => prendre(AIDE) === '1';

/** Où aller une fois connecté : la page du lien suivi, sinon l'accueil. */
export function suiteDeConnexion(): string {
  const suite = prendre(SUITE);
  return PERMISE.test(suite) ? suite : '/';
}

/** Arrivé : le lien ne doit pas resservir à la prochaine connexion. */
export const lienSuivi = (): void => void prendre(SUITE);
