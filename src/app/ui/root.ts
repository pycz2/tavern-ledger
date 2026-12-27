// What every control passes on to its root element.

import type { HTMLAttributes } from 'preact';

type Rest = Omit<HTMLAttributes<HTMLElement>, 'class' | 'className' | 'ref' | 'role'>;

/** `Own` has the properties that the component keeps for itself. */
export type RootProps<Own> = Own & Omit<Rest, keyof Own> & { class?: string };

export function classes(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
