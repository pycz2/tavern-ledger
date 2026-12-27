import { useId } from 'preact/hooks';

import { classes, type RootProps } from './root.ts';

interface Option<Value> {
  value: Value;
  label: string;
  hint?: string;
  /** The reason why it cannot be chosen now. It stands in the place of the hint. */
  disabled?: string;
}

/** One choice out of a few. Options without any hint stand in a row, others one under another. */
export function Radio<Value extends string>({ label, options, value, onChange, class: name, ...rest }: RootProps<{
  label: string;
  options: Option<Value>[];
  value: Value;
  onChange(next: Value): void;
}>) {
  const id = useId();
  const isRow = options.every(({ hint, disabled }) => hint === undefined && disabled === undefined);
  return (
    <fieldset class={classes('field', name)} {...rest}>
      <legend class="field-label">{label}</legend>
      <div class={classes('radios', isRow && 'is-row')}>
        {options.map((option, i) => {
          const isDisabled = option.disabled !== undefined;
          const hint = option.disabled ?? option.hint;
          return (
            <label key={option.value} class={classes('choice', isDisabled && 'is-disabled')}>
              <input
                type="radio" name={id} class="cover" checked={option.value === value}
                aria-disabled={isDisabled || undefined}
                aria-labelledby={`${id}-label-${i}`} aria-describedby={hint === undefined ? undefined : `${id}-hint-${i}`}
                // Without `disabled` the keyboard still gets here, so everybody can learn the reason.
                onClick={(event) => {
                  if (isDisabled) event.preventDefault();
                }}
                onChange={() => isDisabled || onChange(option.value)}
              />
              <span class="radio-ring" />
              <span>
                <span id={`${id}-label-${i}`} class="choice-label">{option.label}</span>
                {hint !== undefined && <span id={`${id}-hint-${i}`} class="hint">{hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
