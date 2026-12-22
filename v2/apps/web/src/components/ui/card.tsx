import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Encadré de la v1 (`.box`). */
function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card"
      className={cn('border-border bg-card text-card-foreground mt-5 border p-5', className)}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: ComponentProps<'h3'>) {
  return <h3 data-slot="card-title" className={cn(className)} {...props} />;
}

function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p data-slot="card-description" className={cn('aide', className)} {...props} />;
}

/** Zone vide en pointillés : un titre et une phrase qui dit quoi faire. */
function Vide({ titre, children }: { titre: string; children?: React.ReactNode }) {
  return (
    <div className="border-border text-muted-foreground border-[1.5px] border-dashed px-5 py-9 text-center">
      <strong className="text-foreground mb-1.5 block text-lg">{titre}</strong>
      {children}
    </div>
  );
}

export { Card, CardDescription, CardTitle, Vide };
