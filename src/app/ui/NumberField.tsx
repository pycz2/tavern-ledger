import type { InputHTMLAttributes } from 'preact';
import { useId, useState } from 'preact/hooks';

import { classes, type RootProps } from './root.ts';

/** A whole number from `min` to `max`. */
export function NumberField({ label, min, max, value, onChange, class: name, ...rest }: RootProps<{
  label: string;
  min: number;
  max: number;
  /** Null while nobody knows it. */
  value: number | null;
  onChange(next: number): void;
}>) {
  const id = useId();
  return (
    <div class={classes('field', name)} {...rest}>
      <label for={id} class="field-label">{label}</label>
      <NumberInput id={id} min={min} max={max} value={value} onChange={onChange} />
    </div>
  );
}

/**
 * The field alone, for whoever has a label already. While the player types, only a number that fits goes to `onChange`.
 * When the player leaves the field, a number outside the limits becomes the nearest one inside.
 */
export function NumberInput({ min, max, value, onChange, ...rest }: {
  min: number;
  max: number;
  value: number | null;
  onChange(next: number): void;
} & Pick<InputHTMLAttributes<HTMLInputElement>, 'id' | 'aria-label'>) {
  // What the player is typing, until it is finished.
  const [draft, setDraft] = useState<string | null>(null);

  const type = (text: string) => {
    setDraft(text);
    const number = Number(text);
    if (text !== '' && Number.isInteger(number) && number >= min && number <= max) onChange(number);
  };
  const finish = (text: string) => {
    setDraft(null);
    const number = Math.min(Math.max(Math.round(Number(text)), min), max);
    if (text !== '' && number !== value) onChange(number);
  };
  return (
    <input
      type="number" inputMode="numeric" class="control number-input" style={{ '--digits': String(max).length }}
      min={min} max={max} step={1} value={draft ?? value ?? ''}
      onInput={({ currentTarget }) => type(currentTarget.value)}
      onBlur={({ currentTarget }) => finish(currentTarget.value)}
      {...rest}
    />
  );
}
