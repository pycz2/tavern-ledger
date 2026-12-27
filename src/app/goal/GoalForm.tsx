// What the player wants to collect.

import { useRef } from 'preact/hooks';

import { compareTexts, formatDate, formatPercent, gameNames, t } from '../../i18n/index.ts';
import type { Availability } from '../../model/availability.ts';
import { classesOf, firstRotation, RARITIES } from '../../model/data.ts';
import type { Data } from '../../model/types.ts';
import { isOnlyCards } from '../state/goal.ts';
import { settings, updateGoal } from '../state/settings.ts';
import { ChipGroup } from '../ui/ChipGroup.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Radio } from '../ui/Radio.tsx';
import { Slider } from '../ui/Slider.tsx';
import { SetChoice } from './SetChoice.tsx';
import { SingleCards } from './SingleCards.tsx';

export function GoalForm({ data, available }: { data: Data; available: Availability }) {
  const { goal } = settings.value;
  const texts = t.value;
  return (
    <div class="goal-form">
      <Sets data={data} available={available} />
      {/* The rarities and classes are a part of the sets, and single cards stand for themselves. */}
      {!isOnlyCards(goal) && (
        <>
          <ChipGroup
            label={texts.rarities} selected={goal.rarities}
            options={RARITIES.map((value) => ({ value, label: texts.rarityNames[value], mark: <Icon name={value} /> }))}
            onChange={(rarities) => updateGoal({ rarities })}
          />
          <Classes data={data} available={available} />
        </>
      )}
      <SingleCards data={data} />
      <Radio
        label={texts.copies} value={goal.quality}
        options={(['any', 'golden', 'signature'] as const).map((value) => ({
          value,
          label: texts.qualities[value],
          hint: texts.qualityHints[value],
          disabled: value === 'signature' && !available.hasSignatures
            ? texts.signaturesSince(formatDate(data.signature.map(({ from }) => from).sort()[0]))
            : undefined,
        }))}
        onChange={(quality) => updateGoal({ quality })}
      />
      <Slider
        label={texts.share} min={1} max={100} value={goal.percent} valueText={texts.shareText(formatPercent(goal.percent))}
        onChange={(percent) => updateGoal({ percent })}
      />
    </div>
  );
}

/** Most players want all sets, so the long list opens only for the others. */
function Sets({ data, available }: { data: Data; available: Availability }) {
  const { sets } = settings.value.goal;
  const texts = t.value;
  // The single sets come back after a look at "All" or "Standard".
  const last = useRef<string[]>([]);
  if (typeof sets !== 'string' && sets.length > 0) last.current = sets;

  const choose = (choice: keyof typeof texts.setChoices) => {
    if (choice === 'cards') return updateGoal({ sets: [] });
    if (choice !== 'chosen') return updateGoal({ sets: choice });
    const isThere = available.sets.some(({ id }) => last.current.includes(id));
    updateGoal({ sets: isThere ? last.current : [available.sets.findLast(({ kind }) => kind === 'pack')!.id] });
  };
  return (
    <>
      <Radio
        label={texts.sets} value={typeof sets === 'string' ? sets : sets.length === 0 ? 'cards' : 'chosen'}
        options={(['all', 'standard', 'chosen', 'cards'] as const).map((value) => ({
          value,
          label: texts.setChoices[value],
          disabled: value === 'standard' && !available.hasStandard ? texts.standardSince(formatDate(firstRotation(data))) : undefined,
        }))}
        onChange={choose}
      />
      {typeof sets !== 'string' && sets.length > 0 && (
        <SetChoice data={data} available={available.sets} chosen={sets} onChange={(sets) => updateGoal({ sets })} />
      )}
    </>
  );
}

function Classes({ data, available }: { data: Data; available: Availability }) {
  const { classes } = settings.value.goal;
  const names = gameNames.value.classes;
  const chosen = classes === 'all' ? available.classes : classes;
  const isThere = (name: string) => available.classes.includes(name);
  // By the alphabet of the language, and the cards of no class at the end.
  const shown = classesOf(data).filter((name) => isThere(name) || chosen.includes(name)).sort((a, b) =>
    Number(a === 'NEUTRAL') - Number(b === 'NEUTRAL') || compareTexts(names[a], names[b]));
  return (
    <ChipGroup
      label={t.value.classes} all={t.value.allClasses} selected={chosen}
      options={shown.map((value) => ({ value, label: names[value], disabled: isThere(value) ? undefined : t.value.notYet }))}
      isEnough={(next) => next.some(isThere)}
      onChange={(next) => updateGoal({ classes: available.classes.every((name) => next.includes(name)) ? 'all' : next })}
    />
  );
}
