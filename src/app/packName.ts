// What packs are called on the page, and since when a player could buy them.

import type { Messages } from '../i18n/index.ts';
import type { GameNames } from '../model/names.ts';
import type { Data, Pack, PackType } from '../model/types.ts';

/** `names` and `t` have to be in the same language. */
export function packName(pack: Pack, names: GameNames, t: Messages): string {
  const part = packPart(pack, names, t)!;
  switch (pack.type) {
    case 'expansion': case 'year': return part;
    case 'signature': case 'golden': case 'class': case 'catch-up': return t.packNames[pack.type](part);
    default: return t.packNames[pack.type];
  }
}

/** What makes the pack different from the others of its type. Null if there is only one such pack. */
export function packPart({ id, type, sets, class: ofClass }: Pack, names: GameNames, t: Messages): string | null {
  // Its id names the set that the pack came with. The cards of that set are not in the pack.
  if (type === 'catch-up') return names.sets[id.slice('catch-up-'.length).toUpperCase().replaceAll('-', '_')].name;
  if (ofClass !== null) return names.classes[ofClass];
  if (typeof sets === 'string') return null;
  if (sets.length === 1) return names.sets[sets[0]].name;
  // The packs of a year hold its three sets. The id ends with the animal of the year: `golden-year-of-the-raptor`.
  return t.packNames.years[id.slice(id.lastIndexOf('-') + 1)];
}

/** The first day on which a player could choose to buy packs of the type, see `packsToBuy`. */
export function packTypeSince(data: Pick<Data, 'packs'>, type: PackType): string {
  const packs = data.packs.filter((pack) => pack.type === type);
  const sales = packs.flatMap(({ sold }) => sold.map(({ from }) => from));
  // The shop never sold some types on their own.
  const days = sales.length > 0 ? sales : packs.map(({ from }) => from);
  return days.sort()[0];
}
