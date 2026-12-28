'use client';

import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Bouton activer / désactiver. */
function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'focus-visible:outline-ring border-foreground data-[state=checked]:bg-foreground inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-[1.5px] bg-transparent p-[3px] outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2 disabled:opacity-40',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="bg-foreground data-[state=checked]:bg-background block size-[18px] rounded-full transition-transform data-[state=checked]:translate-x-5 motion-reduce:transition-none" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
