// The sets by the year of their release.

import { groupBy } from '../model/groupBy.ts';
import type { SetInfo } from '../model/types.ts';

/** The newest year first. The sets of a year keep their order. */
export function setGroups(sets: SetInfo[]): { year: number; sets: SetInfo[] }[] {
  return [...groupBy(sets, ({ released }) => Number(released.slice(0, 4)))]
    .map(([year, sets]) => ({ year, sets }))
    .sort((a, b) => b.year - a.year);
}
