import type { ComponentChildren } from 'preact';

import { Icon } from './Icon.tsx';
import { classes } from './root.ts';

/** One choice that is on or off. `describedBy` is the element that says why the chip is out of reach. */
export function Chip({ label, mark, checked, describedBy, onToggle }: {
  label: string;
  /** Stands in the place of the usual box. An icon is empty while the chip is off and filled while it is on. */
  mark?: ComponentChildren;
  checked: boolean;
  describedBy?: string;
  onToggle(): void;
}) {
  const isDisabled = describedBy !== undefined;
  return (
    <label class={classes('chip', isDisabled && 'is-disabled')}>
      <input
        type="checkbox" class="cover" checked={checked}
        aria-disabled={isDisabled || undefined} aria-describedby={describedBy}
        // Without `disabled` the keyboard still gets here, so everybody can learn the reason.
        onClick={(event) => {
          if (isDisabled) event.preventDefault();
        }}
        onChange={({ currentTarget }) => {
          // The owner decides. If nothing changes, for example for the last chip, the box must not either.
          currentTarget.checked = checked;
          if (!isDisabled) onToggle();
        }}
      />
      <span class="chip-mark">{mark ?? <span class="tick-box"><Icon name="check" /></span>}</span>
      <span>{label}</span>
    </label>
  );
}
