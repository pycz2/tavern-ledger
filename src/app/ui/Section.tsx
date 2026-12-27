import type { ComponentChildren } from 'preact';

import { classes, type RootProps } from './root.ts';

/** A part of a page: a title on a stronger line. */
export function Section({ title, children, class: name, ...rest }: RootProps<{
  title: string;
  children: ComponentChildren;
}>) {
  return (
    <section class={classes('section', name)} {...rest}>
      <div class="section-head">
        <h3>{title}</h3>
      </div>
      {children}
    </section>
  );
}
