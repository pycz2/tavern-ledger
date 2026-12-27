import { useId } from 'preact/hooks';

import { NumberInput } from './NumberField.tsx';
import { classes, type RootProps } from './root.ts';

/** A number that can be dragged along a line of the page, or typed. `valueText` says it in words. */
export function Slider({ label, min, max, step = 1, value, valueText, onChange, class: name, ...rest }: RootProps<{
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  valueText: string;
  onChange(next: number): void;
}>) {
  const id = useId();
  return (
    <div class={classes('field', name)} {...rest}>
      <div class="slider-head">
        <label for={id} class="field-label">{label}</label>
        {/* No `output`: it is a live region, and the slider itself says its value already. */}
        <span class="slider-value" aria-hidden="true">{valueText}</span>
      </div>
      <div class="slider-row">
        <input
          type="range" id={id} class="slider-input" style={{ '--filled': (value - min) / (max - min) }}
          min={min} max={max} step={step} value={value} aria-valuetext={valueText}
          onInput={({ currentTarget }) => onChange(currentTarget.valueAsNumber)}
        />
        <NumberInput aria-label={label} min={min} max={max} value={value} onChange={onChange} />
      </div>
    </div>
  );
}
