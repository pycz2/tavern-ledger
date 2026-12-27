// Which packs the player buys and which ones are there already.

import { useId, useRef, useState } from 'preact/hooks';

import { asLabel, formatDate, formatNumber, gameNames, t } from '../i18n/index.ts';
import type { Availability } from '../model/availability.ts';
import { MOST_EXTRA_PACKS } from '../model/buildRequest.ts';
import { packTypesOf } from '../model/data.ts';
import type { Data } from '../model/types.ts';
import { packName, packPart, packTypeSince } from './packName.ts';
import { settings, update } from './state/settings.ts';
import { Button } from './ui/Button.tsx';
import { Disclosure } from './ui/Disclosure.tsx';
import { Icon } from './ui/Icon.tsx';
import { NumberField, NumberInput } from './ui/NumberField.tsx';
import { Section } from './ui/Section.tsx';
import { Select } from './ui/Select.tsx';

/** So many packs are offered at first. The shop sells them in tens, and the first ten of a set have a legendary card. */
const USUAL_COUNT = 10;

export function PacksForm({ data, available }: { data: Data; available: Availability }) {
  return (
    <Section title={t.value.packsTitle}>
      <MainPack data={data} />
      <ExtraPacks data={data} available={available} />
    </Section>
  );
}

/** All kinds can be chosen: what did not exist in the version can still be right for today. */
function MainPack({ data }: { data: Data }) {
  const { version, mainPack, packClass } = settings.value;
  const texts = t.value;
  const names = gameNames.value.classes;
  const withDate = (name: string, since: string) =>
    (since > version ? texts.packsFrom(name, formatDate(since)) : name);

  const ofClasses = data.packs.filter(({ type }) => type === 'class').map((pack) => ({ name: pack.class!, since: pack.from }));
  const since = mainPack === 'class' && packClass !== null
    ? ofClasses.find(({ name }) => name === packClass)!.since
    : packTypeSince(data, mainPack);
  return (
    <>
      <Select
        label={texts.mainPack} value={mainPack}
        options={packTypesOf(data).map((type) =>
          ({ value: type, label: withDate(asLabel(texts.packTypes[type]), packTypeSince(data, type)) }))}
        onChange={(mainPack) => update({ mainPack, packClass: null })}
      />
      {mainPack === 'class' && (
        <Select
          label={texts.packClass} value={packClass ?? ''}
          options={[
            { value: '', label: texts.allClasses },
            ...ofClasses.map(({ name, since }) => ({ value: name, label: withDate(names[name], since) })),
          ]}
          onChange={(name) => update({ packClass: name || null })}
        />
      )}
      {since > version && <p class="packs-note">{texts.packsNotYet(formatDate(since))}</p>}
    </>
  );
}

function ExtraPacks({ data, available }: { data: Data; available: Availability }) {
  const { extraPacks } = settings.value;
  const texts = t.value;
  const names = gameNames.value;
  const [wasOpen] = useState(extraPacks.length > 0);
  const [choice, setChoice] = useState('');
  const [count, setCount] = useState(USUAL_COUNT);
  const adding = useRef<HTMLDivElement>(null);

  // The newest pack of each kind first. It is what most players have.
  const offered = available.extraPacks.toReversed();
  const options = packTypesOf(data).flatMap((type) => offered.filter((pack) => pack.type === type)).map((pack) => {
    const part = packPart(pack, names, texts);
    const ofType = asLabel(texts.packTypes[pack.type]);
    return part === null ? { value: pack.id, label: ofType } : { value: pack.id, label: part, group: ofType };
  });
  const chosen = options.some(({ value }) => value === choice) ? choice : options[0].value;

  const setPacks = (id: string, count: number) => update({
    extraPacks: extraPacks.some((pack) => pack.id === id)
      ? extraPacks.map((pack) => (pack.id === id ? { id, count } : pack))
      : [...extraPacks, { id, count }],
  });
  const add = () => {
    const before = extraPacks.find(({ id }) => id === chosen)?.count ?? 0;
    setPacks(chosen, Math.min(before + count, MOST_EXTRA_PACKS));
  };
  const total = extraPacks.reduce((sum, { count }) => sum + count, 0);
  return (
    <Disclosure
      class="extra-packs" open={wasOpen} summary={total === 0 ? texts.extraPacks : `${texts.extraPacks}: ${formatNumber(total)}`}
    >
      <p class="hint">{texts.extraPacksHint}</p>
      <div ref={adding} class="add-packs">
        <Select label={texts.pack} options={options} value={chosen} onChange={setChoice} />
        <NumberField label={texts.packCount} min={1} max={MOST_EXTRA_PACKS} value={count} onChange={setCount} />
        <Button onClick={add}>{texts.addPacks}</Button>
      </div>
      <ul class="pack-rows" aria-live="polite">
        {extraPacks.map(({ id, count }) => (
          <PackRow
            key={id} label={packName(data.packs.find((pack) => pack.id === id)!, names, texts)} count={count}
            isThere={available.extraPacks.some((pack) => pack.id === id)}
            onChange={(count) => setPacks(id, count)}
            onRemove={() => {
              update({ extraPacks: extraPacks.filter((pack) => pack.id !== id) });
              // The button that the keyboard was on goes away with its row.
              adding.current!.querySelector('button')!.focus();
            }}
          />
        ))}
      </ul>
    </Disclosure>
  );
}

function PackRow({ label, count, isThere, onChange, onRemove }: {
  label: string;
  count: number;
  isThere: boolean;
  onChange(count: number): void;
  onRemove(): void;
}) {
  const id = useId();
  return (
    <li class="pack-row">
      <label for={id}>{label}{!isThere && <span class="hint">{t.value.notYet}</span>}</label>
      <NumberInput id={id} aria-label={label} min={1} max={MOST_EXTRA_PACKS} value={count} onChange={onChange} />
      <Button class="remove-packs" aria-label={t.value.removePacks(label)} onClick={onRemove}><Icon name="cross" /></Button>
    </li>
  );
}
