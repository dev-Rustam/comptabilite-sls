import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Assemble des classes Tailwind ; la dernière gagne en cas de conflit. */
export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}
