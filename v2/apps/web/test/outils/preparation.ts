import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Les tests d'écran tournent dans jsdom, qui n'a ni mesure d'éléments ni défilement.
if (typeof window !== 'undefined') {
  class ObservateurInerte {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  const manque = (nom: string): boolean => !(nom in Element.prototype);
  if (!('ResizeObserver' in globalThis)) {
    Object.assign(globalThis, { ResizeObserver: ObservateurInerte });
  }
  if (manque('scrollIntoView')) Object.assign(Element.prototype, { scrollIntoView: () => {} });
  if (manque('hasPointerCapture')) {
    Object.assign(Element.prototype, { hasPointerCapture: () => false });
  }
  if (manque('releasePointerCapture')) {
    Object.assign(Element.prototype, { releasePointerCapture: () => {} });
  }
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });
}
