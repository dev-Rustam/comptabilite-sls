import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';

describe('cn', () => {
  it('assemble les classes et ignore les valeurs vides', () => {
    expect(cn('a', false, undefined, 'b')).toBe('a b');
  });

  it('garde la dernière classe Tailwind en cas de conflit', () => {
    expect(cn('px-2 text-sm', 'px-4')).toBe('text-sm px-4');
  });
});
