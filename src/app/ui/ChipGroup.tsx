import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';

import { listOf, t } from '../../i18n/index.ts';
import { Chip } from './Chip.tsx';
import { classes, type RootProps } from './root.ts';
import { useRefusal } from './useRefusal.ts';

interface Option<Value> {
  value: Value;
  label: string;
  mark?: ComponentChildren;
  /** The reason why it cannot be chosen now. */
  disabled?: string;
}

/**
 * One or more choices. A click that would leave too little changes nothing, and a line says why. By default that is an
 * empty list.
 *
 * With `all`, the group begins with a chip for everything. While it is on, the others are off, and a click on one of
 * them chooses only this one. So one class out of twelve takes one click.
 */
export function ChipGroup<Value extends string>({ label, options, selected, onChange, isEnough = (next) => next.length > 0, all, class: name, ...rest }: RootProps<{
  label: string;
  options: Option<Value>[];
  selected: Value[];
  onChange(next: Value[]): void;
  isEnough?(next: Value[]): boolean;
  all?: string;
}>) {
  const id = useId();
  const open = options.filter(({ disabled }) => disabled === undefined);
  const isAll = all !== undefined && open.length > 0 && open.every(({ value }) => selected.includes(value));

  // Several chips can have the same reason.
  const reasons = new Map<string, string[]>();
  for (const { label, disabled } of options) {
    if (disabled !== undefined) reasons.set(disabled, [...(reasons.get(disabled) ?? []), label]);
  }
  const reasonIds = new Map([...reasons.keys()].map((reason, i) => [reason, `${id}-reason-${i}`]));

  const { isRefused, refuse } = useRefusal(selected);
  const change = (next: Value[]) => (isEnough(next) ? onChange(next) : refuse());
  /** In the order of the options. */
  const toggle = (value: Value) => {
    if (isAll) return change([value]);
    change(options.map((option) => option.value).filter((other) => selected.includes(other) !== (other === value)));
  };
  return (
    <fieldset class={classes('field', name)} {...rest}>
      <legend class="field-label">{label}</legend>
      <div class="chips">
        {all !== undefined && (
          <Chip label={all} checked={isAll} onToggle={() => isAll || change(open.map(({ value }) => value))} />
        )}
        {options.map(({ value, label, mark, disabled }) => (
          <Chip
            key={value} label={label} mark={mark} checked={!isAll && selected.includes(value)}
            describedBy={disabled === undefined ? undefined : reasonIds.get(disabled)}
            onToggle={() => toggle(value)}
          />
        ))}
      </div>
      {[...reasons].map(([reason, labels]) => (
        <p key={reason} class="hint">{listOf(labels)}{t.value.colon}<span id={reasonIds.get(reason)}>{reason}</span></p>
      ))}
      <p class="hint" aria-live="polite">{isRefused && t.value.keepOne}</p>
    </fieldset>
  );
}
