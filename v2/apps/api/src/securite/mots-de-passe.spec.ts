import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { chargerV1 } from '../../test/v1-serveur';
import {
  MESSAGES_MOT_DE_PASSE,
  calculABlanc,
  depuisV1,
  hacher,
  hacherV1,
  robustesse,
  verifier,
} from './mots-de-passe';

describe('mots de passe', () => {
  it('hache en argon2id avec les réglages conseillés par l’OWASP', async () => {
    const h = await hacher('un-bon-mot-de-passe');
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifier(h, 'un-bon-mot-de-passe')).toEqual({ ok: true, aRehacher: false });
    expect(await verifier(h, 'un-autre-mot-de-passe')).toEqual({ ok: false, aRehacher: false });
    // deux hachages du même mot de passe sont différents (sel au hasard)
    expect(await hacher('un-bon-mot-de-passe')).not.toBe(h);
  });

  it('accepte un hachage de la v1 (même calcul que server.js) et demande à le refaire', async () => {
    const { hashPw } = chargerV1<{ hashPw: (pw: string, sel: string) => string }>(['hashPw'], {
      crypto,
    });
    for (const motDePasse of ['MotDePasse-v1!', 'éàü 😀 accents', '1234567890']) {
      const sel = crypto.randomBytes(16).toString('hex');
      const v1 = hashPw(motDePasse, sel);
      expect(await hacherV1(motDePasse, sel)).toBe(v1);
      const stocke = depuisV1(sel, v1);
      expect(await verifier(stocke, motDePasse)).toEqual({ ok: true, aRehacher: true });
      expect(await verifier(stocke, motDePasse + ' ')).toEqual({ ok: false, aRehacher: false });
    }
  });

  it('demande à refaire un hachage argon2id plus faible que les réglages actuels', async () => {
    const { hash } = await import('@node-rs/argon2');
    const faible = await hash('un-bon-mot-de-passe', {
      algorithm: 2,
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });
    expect(await verifier(faible, 'un-bon-mot-de-passe')).toEqual({ ok: true, aRehacher: true });
  });

  it('refuse un hachage illisible sans planter', async () => {
    expect(await verifier('', 'x')).toEqual({ ok: false, aRehacher: false });
    expect(await verifier('n-importe-quoi', 'x')).toEqual({ ok: false, aRehacher: false });
    expect(await verifier('scrypt-v1$', 'x')).toEqual({ ok: false, aRehacher: false });
    await expect(calculABlanc('x')).resolves.toBeUndefined();
  });

  it('contrôle de robustesse : les règles de la v1, et deux de plus', () => {
    const identifiant = 'camille.exemple@societe-inventee.fr';
    expect(robustesse('court', { identifiant })).toBe(MESSAGES_MOT_DE_PASSE.court);
    expect(robustesse('x'.repeat(201))).toBe(MESSAGES_MOT_DE_PASSE.long);
    // règles de la v1
    expect(robustesse('Camille.Exemple-2026', { identifiant })).toBe(MESSAGES_MOT_DE_PASSE.facile);
    expect(robustesse('aaaaaaaaaaaa')).toBe(MESSAGES_MOT_DE_PASSE.facile);
    expect(robustesse('1234567890abc')).toBe(MESSAGES_MOT_DE_PASSE.facile);
    expect(robustesse('Azertyuiop123')).toBe(MESSAGES_MOT_DE_PASSE.facile);
    expect(robustesse('motdepasse2026')).toBe(MESSAGES_MOT_DE_PASSE.facile);
    // règles ajoutées
    expect(robustesse('Password-2026!')).toBe(MESSAGES_MOT_DE_PASSE.facile);
    expect(robustesse('abababababab')).toBe(MESSAGES_MOT_DE_PASSE.facile);
    expect(robustesse('Dupont-et-fils-99', { nom: 'Jean Dupont' })).toBe(
      MESSAGES_MOT_DE_PASSE.facile,
    );
    expect(robustesse('Atelier-du-coin-99', { societe: 'Atelier Martin' })).toBe(
      MESSAGES_MOT_DE_PASSE.facile,
    );
    // les mots courts du nom (« Léa », « SAS ») ne bloquent rien
    expect(robustesse('Tournevis-bleu-sas', { nom: 'Léa', societe: 'Exemple SAS' })).toBeNull();
    // comme en v1, le début de l'e-mail est refusé quelle que soit sa longueur
    expect(robustesse('Tournevis-bleu-42', { identifiant: 'a@b.fr' })).toBeNull();
    expect(robustesse('Marteau-rouge-77', { identifiant: 'a@b.fr' })).toBe(
      MESSAGES_MOT_DE_PASSE.facile,
    );
    expect(robustesse('lea-et-son-chat', { identifiant: 'lea@exemple.test' })).toBe(
      MESSAGES_MOT_DE_PASSE.facile,
    );
    expect(robustesse('Tournevis-bleu-42', { identifiant })).toBeNull();
  });
});
