import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * Tableaux de la v1 : titres gris soulignés d'un trait noir, montants alignés
 * à droite, ligne de total sur fond menthe.
 *
 * Avec `empile`, le tableau devient une pile de fiches sur téléphone (moins de
 * 600 px) : chaque case passe sur sa ligne, précédée du titre de sa colonne
 * (attribut `data-l`).
 */
function Table({
  className,
  empile = false,
  ...props
}: ComponentProps<'table'> & { empile?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table
        data-slot="table"
        className={cn('w-full border-collapse text-sm max-tel:text-[13px]', empile && 'empile', className)}
        {...props}
      />
    </div>
  );
}

function Th({ className, droite = false, ...props }: ComponentProps<'th'> & { droite?: boolean }) {
  return (
    <th
      className={cn(
        'text-muted-foreground border-foreground border-b-[1.5px] p-2 text-left font-semibold whitespace-nowrap max-tel:px-1 max-tel:py-1.5',
        droite && 'text-right',
        className,
      )}
      {...props}
    />
  );
}

function Td({
  className,
  droite = false,
  titre,
  actions = false,
  ...props
}: ComponentProps<'td'> & {
  droite?: boolean;
  /** Titre de la colonne, affiché devant la case quand le tableau est empilé. */
  titre?: string;
  /** Case des boutons d'une ligne. */
  actions?: boolean;
}) {
  return (
    <td
      data-l={titre}
      className={cn(
        'border-border border-b p-2 py-[9px] align-top max-tel:px-1 max-tel:py-1.5',
        droite && 'text-right whitespace-nowrap tabular-nums',
        actions && 'actions',
        className,
      )}
      {...props}
    />
  );
}

/** Rangée de boutons d'une ligne, alignée à droite. */
function Actions({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-wrap justify-end gap-1.5', className)} {...props} />;
}

/** Ligne de total, sur fond menthe. */
function LigneTotal({ className, ...props }: ComponentProps<'tr'>) {
  return (
    <tr
      className={cn(
        'total [&>td]:bg-accent [&>td]:text-accent-foreground [&>td]:font-semibold',
        className,
      )}
      {...props}
    />
  );
}

export { Actions, LigneTotal, Table, Td, Th };
