// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useMemoire } from '@/lib/client/memoire';

const PARTIES = ['paie', 'registre', 'visites'] as const;

function Essai({ cle = 'sub' }: { cle?: string }) {
  const [partie, choisir] = useMemoire(cle, PARTIES, 'paie');
  return (
    <div>
      <output>{partie}</output>
      {PARTIES.map((p) => (
        <button key={p} type="button" onClick={() => choisir(p)}>
          {p}
        </button>
      ))}
    </div>
  );
}

describe('useMemoire', () => {
  it('montre le choix par défaut tant que rien n’est gardé', () => {
    render(<Essai />);
    expect(screen.getByRole('status').textContent).toBe('paie');
  });

  it('garde le choix dans le navigateur et le retrouve à la visite suivante', async () => {
    const u = userEvent.setup();
    const premiere = render(<Essai />);
    await u.click(screen.getByRole('button', { name: 'visites' }));
    expect(screen.getByRole('status').textContent).toBe('visites');
    expect(window.localStorage.getItem('sub')).toBe('visites');
    premiere.unmount();
    render(<Essai />);
    expect(screen.getByRole('status').textContent).toBe('visites');
  });

  it('ignore une valeur gardée qui n’est plus proposée', () => {
    window.localStorage.setItem('sub', 'ancienne-partie');
    render(<Essai />);
    expect(screen.getByRole('status').textContent).toBe('paie');
  });

  it('suit un changement fait dans un autre onglet du navigateur', () => {
    render(<Essai />);
    act(() => {
      window.localStorage.setItem('sub', 'registre');
      window.dispatchEvent(new StorageEvent('storage', { key: 'sub' }));
    });
    expect(screen.getByRole('status').textContent).toBe('registre');
  });

  it('range chaque réglage sous sa propre clé', async () => {
    const u = userEvent.setup();
    render(<Essai cle="autre" />);
    await u.click(screen.getByRole('button', { name: 'registre' }));
    expect(window.localStorage.getItem('autre')).toBe('registre');
    expect(window.localStorage.getItem('sub')).toBeNull();
  });
});
