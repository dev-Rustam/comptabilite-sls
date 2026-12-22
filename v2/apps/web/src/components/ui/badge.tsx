import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Étiquettes de la v1 : grise, verte (c'est bon) ou rouge (il manque quelque chose). */
const badgeVariants = cva(
  'inline-block rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap no-underline',
  {
    variants: {
      variant: {
        default: 'bg-muted text-foreground',
        ok: 'bg-accent text-accent-foreground',
        no: 'bg-destructive/15 text-destructive',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

function Badge({
  className,
  variant,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
