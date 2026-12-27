import { useId } from 'preact/hooks';

import { groupBy } from '../../model/groupBy.ts';
import { Icon } from './Icon.tsx';
import { classes, type RootProps } from './root.ts';

interface Option<Value> {
  value: Value;
  label: string;
  /** The language of the label, if it is not that of the page. */
  lang?: string;
  /** Options with the same group stand together under its name. */
  group?: string;
}

/** One choice out of many. */
export function Select<Value extends string>({ label, options, value, onChange, class: name, ...rest }: RootProps<{
  label: string;
  options: Option<Value>[];
  value: Value;
  onChange(next: Value): void;
}>) {
  const id = useId();
  const list = (options: Option<Value>[]) =>
    options.map(({ value, label, lang }) => (
      <option key={value} value={value} lang={lang} dir={lang === undefined ? undefined : 'auto'}>{label}</option>
    ));
  return (
    <div class={classes('field', name)} {...rest}>
      <label for={id} class="field-label">{label}</label>
      <div class="select">
        <select
          id={id} class="control" value={value}
          // Only the options below can be chosen.
          onChange={({ currentTarget }) => onChange(currentTarget.value as Value)}
        >
          {[...groupBy(options, ({ group }) => group)].map(([group, options]) =>
            (group === undefined ? list(options) : <optgroup key={group} label={group}>{list(options)}</optgroup>))}
        </select>
        <Icon name="caret" />
      </div>
    </div>
  );
}
