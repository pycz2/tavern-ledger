import type { InputHTMLAttributes, Ref } from 'preact';
import { useId } from 'preact/hooks';

/** `field` leads to the input itself. */
export function SearchField({ label, value, onChange, field, ...rest }: {
  label: string;
  value: string;
  onChange(next: string): void;
  field?: Ref<HTMLInputElement>;
} & Pick<InputHTMLAttributes<HTMLInputElement>, 'onKeyDown' | 'aria-describedby'>) {
  const id = useId();
  return (
    <div class="field search-field">
      <label for={id} class="field-label">{label}</label>
      <input
        ref={field} id={id} type="search" class="control" value={value} autocomplete="off" spellcheck={false}
        onInput={({ currentTarget }) => onChange(currentTarget.value)} {...rest}
      />
    </div>
  );
}
