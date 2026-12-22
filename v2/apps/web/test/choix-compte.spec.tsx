// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { COMPTES_MONTRES, ChoixCompte, comptesTrouves } from '@/components/choix-compte';

describe('recherche dans le plan comptable', () => {
  it('trouve un compte par un mot, sans accents ni majuscules', () => {
    expect(comptesTrouves('honor')).toContain('6226 · Honoraires');
    expect(comptesTrouves('HONORAIRES')).toContain('6226 · Honoraires');
    expect(comptesTrouves('electricite').some((c) => /lectricité/.test(c))).toBe(true);
  });

  it('prend un nombre comme le début du numéro de compte', () => {
    const trouves = comptesTrouves('622');
    expect(trouves.length).toBeGreaterThan(1);
    for (const c of trouves) expect(/\d{3,6}/.exec(c)?.[0]).toMatch(/^622/);
    expect(trouves).toContain('6226 · Honoraires');
  });

  it('demande que chaque mot tapé soit présent', () => {
    expect(comptesTrouves('6226 honoraires')).toEqual(['6226 · Honoraires']);
    expect(comptesTrouves('honoraires zzzz')).toEqual([]);
  });

  it('ne montre pas plus de comptes que prévu, même sans rien taper', () => {
    expect(comptesTrouves('')).toHaveLength(COMPTES_MONTRES);
    expect(comptesTrouves('', 5)).toHaveLength(5);
  });
});

/** Le champ tel qu'un formulaire s'en sert : il garde ce qui est tapé. */
function Essai({ valider }: { valider: (v: string) => void }) {
  const [valeur, setValeur] = useState('');
  return (
    <ChoixCompte
      libelle="Compte"
      exemple="Ex. : 6226"
      valeur={valeur}
      changer={setValeur}
      valider={valider}
    />
  );
}

describe('ChoixCompte', () => {
  it('propose les comptes au fil de la frappe et valide celui qu’on clique', async () => {
    const u = userEvent.setup();
    const valider = vi.fn();
    render(<Essai valider={valider} />);
    const champ = screen.getByRole('combobox', { name: 'Compte' });
    expect(champ.getAttribute('placeholder')).toBe('Ex. : 6226');
    expect(champ.getAttribute('aria-expanded')).toBe('false');
    await u.type(champ, 'honor');
    const liste = await screen.findByRole('listbox', { name: 'Compte' });
    expect(champ.getAttribute('aria-expanded')).toBe('true');
    await u.click(within(liste).getByRole('option', { name: '6226 · Honoraires' }));
    expect((champ as HTMLInputElement).value).toBe('6226 · Honoraires');
    expect(valider).toHaveBeenCalledExactlyOnceWith('6226 · Honoraires');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('se pilote au clavier : flèches puis Entrée', async () => {
    const u = userEvent.setup();
    const valider = vi.fn();
    render(<Essai valider={valider} />);
    const champ = screen.getByRole('combobox', { name: 'Compte' });
    await u.type(champ, '6226');
    await screen.findByRole('listbox', { name: 'Compte' });
    await u.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('6226 · Honoraires');
    await u.keyboard('{Enter}');
    expect(valider).toHaveBeenCalledExactlyOnceWith('6226 · Honoraires');
  });

  it('ne valide pas un texte qui n’est pas un compte', async () => {
    const u = userEvent.setup();
    const valider = vi.fn();
    render(<Essai valider={valider} />);
    const champ = screen.getByRole('combobox', { name: 'Compte' });
    await u.type(champ, 'zzzz{Enter}');
    await u.tab();
    expect(valider).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
