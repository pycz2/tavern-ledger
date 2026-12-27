// The icons, drawn on a field of 20 by 20. They only stand beside words, so a screen reader passes them over.

import type { SVGAttributes } from 'preact';

const ICONS = {
  // The four rarities. `ui.css` fills them when they are chosen.
  common: <circle cx="10" cy="10" r="6.5" />,
  rare: <path d="M10 2.4 17.2 10 10 17.6 2.8 10Z" />,
  epic: <path d="M10 2.2 16.8 6.1v7.8L10 17.8l-6.8-3.9V6.1Z" />,
  legendary: <path d="m10 1.9 2.5 5.3 5.8.8-4.2 4 1 5.8L10 15l-5.1 2.8 1-5.8-4.2-4 5.8-.8Z" />,

  check: <path d="m4.4 10.6 3.8 3.9 7.4-8.6" />,
  cross: <path d="m5 5 10 10M15 5 5 15" />,
  caret: <path d="m5.2 7.8 4.8 4.7 4.8-4.7" />,
  globe: (
    <>
      <circle cx="10" cy="10" r="7.4" />
      <path d="M2.6 10h14.8M10 2.6c4.4 4.4 4.4 10.4 0 14.8M10 2.6c-4.4 4.4-4.4 10.4 0 14.8" />
    </>
  ),
  link: (
    <>
      <path d="M8.4 11.6a3.3 3.3 0 0 1 0-4.7l2.5-2.5a3.3 3.3 0 0 1 4.7 4.7l-1.3 1.3" />
      <path d="M11.6 8.4a3.3 3.3 0 0 1 0 4.7l-2.5 2.5a3.3 3.3 0 0 1-4.7-4.7l1.3-1.3" />
    </>
  ),
  sun: (
    <>
      <circle cx="10" cy="10" r="3.4" />
      <path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4" />
    </>
  ),
  moon: <path d="M16.4 12.3A6.9 6.9 0 1 1 7.7 3.6a5.6 5.6 0 0 0 8.7 8.7Z" />,
  half: (
    <>
      <circle cx="10" cy="10" r="6.9" />
      <path d="M10 3.1a6.9 6.9 0 0 1 0 13.8Z" fill="currentColor" />
    </>
  ),
  alert: (
    <>
      <path d="M10 2.6 18 16.8H2Z" />
      <path d="M10 7.8v4.2M10 14.2v.3" />
    </>
  ),
};

export type IconName = keyof typeof ICONS;

export function Icon({ name, ...rest }: { name: IconName } & Omit<SVGAttributes<SVGSVGElement>, 'name'>) {
  return <svg viewBox="0 0 20 20" class="icon" aria-hidden="true" {...rest}>{ICONS[name]}</svg>;
}
