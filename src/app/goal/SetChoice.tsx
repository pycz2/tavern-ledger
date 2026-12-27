// The single sets by years, each year with a chip for all of it.

import { useId } from 'preact/hooks';

import { gameNames, t } from '../../i18n/index.ts';
import type { Data, SetInfo } from '../../model/types.ts';
import { setGroups } from '../setGroups.ts';
import { settings } from '../state/settings.ts';
import { Chip } from '../ui/Chip.tsx';
import { useRefusal } from '../ui/useRefusal.ts';

interface Choice {
  /** The sets of the version. */
  available: SetInfo[];
  /** At least one of them is among the available ones, unless another version was chosen later. */
  chosen: string[];
  onChange(next: string[]): void;
}

export function SetChoice({ data, available, chosen, onChange }: Choice & { data: Data }) {
  const isThere = new Set(available.map(({ id }) => id));
  const shown = data.sets.filter(({ id }) => isThere.has(id) || chosen.includes(id));
  // Without any set of this version there would be nothing to collect.
  const { isRefused, refuse } = useRefusal(chosen);
  const change = (next: string[]) => (next.some((id) => isThere.has(id)) ? onChange(next) : refuse());
  return (
    <div class="field set-years">
      {setGroups(shown).map(({ year, sets }) => (
        <Year
          key={year} year={year} sets={sets} available={sets.filter(({ id }) => isThere.has(id))} chosen={chosen} onChange={change}
        />
      ))}
      <p class="hint" aria-live="polite">{isRefused && t.value.keepOne}</p>
    </div>
  );
}

function Year({ year, sets, available, chosen, onChange }: Choice & { year: number; sets: SetInfo[] }) {
  const id = useId();
  const names = gameNames.value.sets;
  const ids = available.map(({ id }) => id);
  const others = chosen.filter((id) => !ids.includes(id));
  const isWhole = ids.length > 0 && ids.every((id) => chosen.includes(id));
  // What the player chose for another version stays, but it cannot be changed here.
  const missing = sets.filter((set) => !available.includes(set));
  return (
    <fieldset class="set-year">
      <legend class="visually-hidden">{year}</legend>
      <div class="chips">
        {ids.length > 0 && (
          <div class="whole-year">
            <Chip
              label={t.value.wholeYear(year)} checked={isWhole}
              onToggle={() => onChange(isWhole ? others : [...others, ...ids])}
            />
          </div>
        )}
        <div class="sets-of-year">
          {sets.map((set) => {
            const isOn = chosen.includes(set.id);
            return (
              <Chip
                key={set.id} label={names[set.id].short} checked={isOn}
                describedBy={missing.includes(set) ? `${id}-${set.id}` : undefined}
                onToggle={() => onChange(isOn ? chosen.filter((id) => id !== set.id) : [...chosen, set.id])}
              />
            );
          })}
        </div>
      </div>
      {missing.map((set) => (
        <p key={set.id} class="hint">
          {names[set.id].short}{t.value.colon}
          <span id={`${id}-${set.id}`}>
            {set.released > settings.value.version ? t.value.notYet : t.value.nothingToCollect}
          </span>
        </p>
      ))}
    </fieldset>
  );
}
