import { useId } from 'preact/hooks';

import { Icon } from './Icon.tsx';
import { classes, type RootProps } from './root.ts';

/** One choice out of many. */
export function Select<Value extends string>({ label, options, value, onChange, class: name, ...rest }: RootProps<{
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange(next: Value): void;
}>) {
  const id = useId();
  return (
    <div class={classes('field', name)} {...rest}>
      <label for={id} class="field-label">{label}</label>
      <div class="select">
        <select
          id={id} class="control" value={value}
          // Only the options below can be chosen.
          onChange={({ currentTarget }) => onChange(currentTarget.value as Value)}
        >
          {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
        <Icon name="caret" />
      </div>
    </div>
  );
}
