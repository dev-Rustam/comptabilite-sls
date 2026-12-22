import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * Boutons de la v1 : plein (noir), contour, ou petit ; 44 px de haut pour le doigt.
 * Sur téléphone, un libellé trop long passe à la ligne, comme en v1, au lieu de
 * faire dépasser la page.
 */
const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border-[1.5px] text-center text-[15px] font-semibold whitespace-nowrap max-tel:whitespace-normal transition-opacity outline-none hover:opacity-85 focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-40',
  {
    variants: {
      variant: {
        default: 'border-primary bg-primary text-primary-foreground',
        outline: 'border-primary bg-transparent text-foreground',
        ghost: 'border-transparent bg-transparent text-foreground hover:bg-muted',
        destructive: 'border-destructive bg-transparent text-destructive',
      },
      size: {
        default: 'min-h-11 px-4 py-2.5',
        sm: 'min-h-[34px] px-2.5 py-1 text-sm',
        icon: 'size-11',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    /** Rend l'enfant (un lien, par exemple) avec l'apparence du bouton. */
    asChild?: boolean;
  };

function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Composant = asChild ? Slot : 'button';
  return (
    <Composant
      data-slot="button"
      // un bouton n'envoie un formulaire que si on le demande
      {...(asChild ? {} : { type: type ?? 'button' })}
      className={cn(buttonVariants({ variant, size }), asChild && 'no-underline', className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
