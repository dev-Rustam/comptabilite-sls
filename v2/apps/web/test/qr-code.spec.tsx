// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QrCode } from '@/components/qr-code';

const CLE =
  'otpauth://totp/Ma%20compta:essai?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Ma%20compta';

describe('QrCode', () => {
  it('dessine le code dans la page, sans rien demander à un autre site', () => {
    const { container } = render(<QrCode texte={CLE} />);
    const svg = screen.getByRole('img', { name: /Code à scanner/ });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('width')).toBe('180');
    // ni image ni lien : tout est dans la page
    expect(container.querySelector('img, image, a, use')).toBeNull();
    expect(container.innerHTML).not.toContain('http');
    const cases = container.querySelector('path')?.getAttribute('d') ?? '';
    expect(cases.split('M').length).toBeGreaterThan(200);
  });

  it('garde une marge blanche de quatre cases autour du code', () => {
    const { container } = render(<QrCode texte={CLE} />);
    const [, , cote] = (container.querySelector('svg')?.getAttribute('viewBox') ?? '').split(' ');
    const debuts = [
      ...(container.querySelector('path')?.getAttribute('d') ?? '').matchAll(/M(\d+) (\d+)/g),
    ];
    const xs = debuts.map((m) => Number(m[1]));
    const ys = debuts.map((m) => Number(m[2]));
    expect(Math.min(...xs)).toBe(4);
    expect(Math.min(...ys)).toBe(4);
    expect(Math.max(...xs)).toBe(Number(cote) - 5);
    expect(Math.max(...ys)).toBe(Number(cote) - 5);
  });

  it('donne toujours le même dessin pour le même texte, et un autre pour un autre texte', () => {
    const dessin = (texte: string): string => {
      const { container, unmount } = render(<QrCode texte={texte} />);
      const d = container.querySelector('path')?.getAttribute('d') ?? '';
      unmount();
      return d;
    };
    expect(dessin(CLE)).toBe(dessin(CLE));
    expect(dessin(CLE)).not.toBe(dessin(CLE.replace('JBSW', 'KBSW')));
  });
});
