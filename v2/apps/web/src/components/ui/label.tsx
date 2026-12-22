import { Label as LabelPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn('mb-3 block text-sm font-medium', className)}
      {...props}
    />
  );
}

/**
 * Un champ et son libellé, comme en v1 : le libellé au-dessus, le champ en
 * dessous, les deux dans le même `<label>` (un clic sur le texte vise le champ).
 */
function Champ({
  libelle,
  children,
  className,
  cache = false,
}: {
  libelle: ReactNode;
  children: ReactNode;
  className?: string;
  cache?: boolean;
}) {
  return (
    <Label className={className} hidden={cache}>
      <span>{libelle}</span>
      <span className="mt-1 block">{children}</span>
    </Label>
  );
}

/** Case à cocher avec son texte à droite. */
function ChampCase({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Label className={cn('flex items-center gap-2 font-normal', className)}>{children}</Label>
  );
}

export { Champ, ChampCase, Label };
