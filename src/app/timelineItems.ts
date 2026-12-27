// What each version of the game brought, in the words of the page.

import type { Messages } from '../i18n/index.ts';
import { groupBy } from '../model/groupBy.ts';
import type { GameNames } from '../model/names.ts';
import type { Data, Version } from '../model/types.ts';

export interface TimelineItem {
  /** `Version.id`. */
  id: string;
  date: string;
  /** The most important news. */
  title: string;
  /** The rest, empty if there is no more. */
  detail: string;
  /** Whether a whole new set came. */
  hasSet: boolean;
}

/** From the first year to the last. */
export function timelineItems(data: Data, names: GameNames, t: Messages): { year: number; items: TimelineItem[] }[] {
  const items = data.versions.map((version) => itemOf(data, version, names, t));
  return [...groupBy(items, ({ date }) => Number(date.slice(0, 4)))].map(([year, items]) => ({ year, items }));
}

function itemOf(data: Data, { id, date, reasons, sets }: Version, names: GameNames, t: Messages): TimelineItem {
  const short = (id: string) => names.sets[id].short;
  const released = data.sets.filter((set) => set.released === date);
  const miniSets = data.sets.filter((set) => set.miniSetReleased === date);
  const known = new Set([...released, ...miniSets].map(({ id }) => id));
  const changed = sets.filter((id) => !known.has(id));

  // From the most important to the least.
  const news = [
    // A set with its own packs is more than the few cards that came beside it.
    ...released.filter(({ kind }) => kind === 'pack').map(({ id }) => short(id)),
    ...released.filter(({ kind }) => kind !== 'pack').map(({ id }) => names.sets[id].name),
    ...miniSets.map(({ id }) => t.miniSet(short(id))),
    ...(reasons.includes('rotation') ? [t.rotation] : []),
    ...(reasons.includes('rules') ? [t.newRules] : []),
    ...(changed.length > 0 ? [t.setChanges(changed.map(short).join(t.comma))] : []),
  ];
  const [title, ...rest] = news;
  return {
    id, date, title: title[0].toLocaleUpperCase() + title.slice(1), detail: rest.join(t.comma), hasSet: released.length > 0,
  };
}
