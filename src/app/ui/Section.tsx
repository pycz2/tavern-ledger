import type { ComponentChildren } from 'preact';

import { classes, type RootProps } from './root.ts';

/** A part of a page: a title on a stronger line. `aside` stands at the end of the title. */
export function Section({ title, aside, children, class: name, ...rest }: RootProps<{
  title: string;
  aside?: ComponentChildren;
  children: ComponentChildren;
}>) {
  return (
    <section class={classes('section', name)} {...rest}>
      <div class="section-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}
