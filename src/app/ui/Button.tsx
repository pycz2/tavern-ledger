import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';

import { classes } from './root.ts';

type Own = {
  /** `solid` is for the one thing that the player most likely wants here. */
  kind?: 'solid' | 'quiet';
  onClick(): void;
  children: ComponentChildren;
};

export function Button(
  { kind = 'quiet', onClick, children, class: name, ...rest }:
    Own & Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof Own | 'class' | 'className'> & { class?: string },
) {
  return (
    <button type="button" class={classes('button', `button-${kind}`, name)} onClick={() => onClick()} {...rest}>
      {children}
    </button>
  );
}
