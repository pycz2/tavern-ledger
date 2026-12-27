import type { ComponentChildren } from 'preact';

import { Icon } from './Icon.tsx';
import { classes, type RootProps } from './root.ts';

/** Something that most players do not need at once. `open` is only the first state. */
export function Disclosure({ summary, open = false, children, class: name, ...rest }: RootProps<{
  summary: ComponentChildren;
  open?: boolean;
  children: ComponentChildren;
}>) {
  return (
    <details class={classes('disclosure', name)} open={open} {...rest}>
      <summary><Icon name="caret" />{summary}</summary>
      {children}
    </details>
  );
}
