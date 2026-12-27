import { useId } from 'preact/hooks';

import { classes, type RootProps } from './root.ts';

/** One thing that is on or off. */
export function Switch({ label, hint, checked, onChange, class: name, ...rest }: RootProps<{
  label: string;
  hint?: string;
  checked: boolean;
  onChange(next: boolean): void;
}>) {
  const id = useId();
  return (
    <div class={classes('field', name)} {...rest}>
      <label class="choice">
        <input
          type="checkbox" role="switch" class="cover" checked={checked}
          aria-labelledby={`${id}-label`} aria-describedby={hint === undefined ? undefined : `${id}-hint`}
          onChange={({ currentTarget }) => onChange(currentTarget.checked)}
        />
        <span class="switch-track" />
        <span>
          <span id={`${id}-label`} class="choice-label">{label}</span>
          {hint !== undefined && <span id={`${id}-hint`} class="hint">{hint}</span>}
        </span>
      </label>
    </div>
  );
}
