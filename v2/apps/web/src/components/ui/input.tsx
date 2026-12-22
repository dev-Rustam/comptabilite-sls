import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Apparence commune des champs de saisie (v1 : bord de 1,5 px, 16 px pour ne pas zoomer sur iPhone). */
export const CHAMP =
  'block w-full rounded-md border-[1.5px] border-border bg-input px-2.5 py-[9px] text-base text-foreground outline-none focus:border-foreground disabled:opacity-60';

function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input data-slot="input" type={type ?? 'text'} className={cn(CHAMP, className)} {...props} />
  );
}

function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(CHAMP, className)} {...props} />;
}

/** Liste déroulante du système : la plus simple à utiliser au doigt sur téléphone. */
function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select data-slot="select" className={cn(CHAMP, className)} {...props} />;
}

function Checkbox({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="checkbox"
      type="checkbox"
      className={cn('size-[18px] shrink-0 accent-[var(--foreground)]', className)}
      {...props}
    />
  );
}

export { Checkbox, Input, Select, Textarea };
