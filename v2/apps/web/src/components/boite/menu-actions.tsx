'use client';

import { ChevronDown } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { Button } from '@/components/ui/button';

export interface ActionMenu {
  nom: string;
  faire: () => void;
  disabled?: boolean;
}

/** Bouton « Actions » : un menu de choses à faire sur les documents cochés ou ouverts. */
export function MenuActions({
  actions,
  disabled = false,
}: {
  actions: readonly ActionMenu[];
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          Actions <ChevronDown aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="border-foreground bg-background z-50 min-w-[14rem] rounded-md border-[1.5px] py-1 shadow-lg"
        >
          {actions.map((a) => (
            <DropdownMenu.Item
              key={a.nom}
              disabled={a.disabled}
              onSelect={a.faire}
              className="data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground cursor-pointer px-3 py-2 text-sm outline-none data-[disabled]:cursor-default data-[disabled]:opacity-40"
            >
              {a.nom}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
