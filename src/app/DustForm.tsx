// What the player does with dust and what else is bought.

import { t } from '../i18n/index.ts';
import type { Availability } from '../model/availability.ts';
import { settings, update } from './state/settings.ts';
import { ChipGroup } from './ui/ChipGroup.tsx';
import { Radio } from './ui/Radio.tsx';
import { Section } from './ui/Section.tsx';
import { Switch } from './ui/Switch.tsx';

export function DustForm({ available }: { available: Availability }) {
  const { dust, buyAdventures, buyMiniSets, countCore, currencies } = settings.value;
  const texts = t.value;
  const currencyName = (code: string) => (texts.currencyNames as Record<string, string>)[code] ?? code;
  return (
    <Section title={texts.dustTitle}>
      <Radio
        label={texts.dust} value={dust}
        options={(['off', 'extras', 'extras-and-premium', 'outside-goal'] as const).map((value) =>
          ({ value, label: texts.dustModes[value], hint: texts.dustHints[value] }))}
        onChange={(dust) => update({ dust })}
      />
      {available.hasAdventures && (
        <Switch
          label={texts.buyAdventures} hint={texts.buyAdventuresHint} checked={buyAdventures}
          onChange={(buyAdventures) => update({ buyAdventures })}
        />
      )}
      {available.hasMiniSets && (
        <Switch
          label={texts.buyMiniSets} hint={texts.buyMiniSetsHint} checked={buyMiniSets}
          onChange={(buyMiniSets) => update({ buyMiniSets })}
        />
      )}
      {available.hasCore && (
        <Switch
          label={texts.countCore} hint={texts.countCoreHint} checked={countCore}
          onChange={(countCore) => update({ countCore })}
        />
      )}
      <ChipGroup
        label={texts.currencies} selected={currencies}
        options={available.currencies.map((value) => ({ value, label: currencyName(value) }))}
        onChange={(next) => next.length > 0 && update({ currencies: next })}
      />
    </Section>
  );
}
