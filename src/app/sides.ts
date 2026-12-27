// The columns of the answer: what each of them is called, and which rules and prices it has.

import { t } from '../i18n/index.ts';
import { momentOf } from '../model/data.ts';
import type { Data } from '../model/types.ts';
import type { SideState } from './calc/calculation.ts';
import { calculatedSettings, calculation, settings } from './state/settings.ts';

export interface Side {
  /** `both` if nothing has changed for the goal since the day of the version. */
  which: 'then' | 'now' | 'both';
  /** The rules and prices of the day of the version, or the current ones. */
  when: 'then' | 'now';
  /** This day for the questions of `data.ts`. */
  date: string;
  title: string;
  rules?: string;
  state: SideState;
}

/**
 * They belong to the settings of the calculation. After a change these are the earlier settings, until there is an
 * answer for the new ones.
 */
export function sidesOf(data: Data): Side[] {
  const { same, then, now } = calculation.value;
  const { version } = calculatedSettings.value ?? settings.value;
  const { today, thenAndNow, rulesOfThen, rulesOfNow, rulesOfBoth, ...titles } = t.value;
  const [dayOfThen, dayOfNow] = (['then', 'now'] as const).map((when) => momentOf(data, version, when)!.date);
  if (version === data.versions.at(-1)!.id) {
    // A price can change after the newest version, and then both sides differ here too.
    return [{ which: 'now', when: 'now', date: dayOfNow, title: today, state: now }];
  }
  if (same) return [{ which: 'both', when: 'now', date: dayOfNow, title: thenAndNow, rules: rulesOfBoth, state: then }];
  return [
    { which: 'then', when: 'then', date: dayOfThen, title: titles.then, rules: rulesOfThen, state: then },
    { which: 'now', when: 'now', date: dayOfNow, title: titles.now, rules: rulesOfNow, state: now },
  ];
}

/** A side with numbers. */
export type AnsweredSide = Side & { state: Extract<SideState, { kind: 'answer' }> };

/** Empty until every side has its first answer. Without that rule half of the prices would come a moment too early. */
export function answeredSides(data: Data): AnsweredSide[] {
  const sides = sidesOf(data);
  if (calculation.value.emptyGoal || sides.some(({ state }) => state.kind === 'waiting')) return [];
  return sides.filter((side): side is AnsweredSide => side.state.kind === 'answer');
}
