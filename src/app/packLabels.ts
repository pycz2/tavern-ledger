// The packs in the lists of the left page.

import type { Messages } from '../i18n/index.ts';
import type { GameNames } from '../model/names.ts';
import type { Data, Pack, PackType } from '../model/types.ts';

/** The first day on which a player could choose to buy packs of the type, see `packsToBuy`. */
export function packTypeSince(data: Pick<Data, 'packs'>, type: PackType): string {
  const packs = data.packs.filter((pack) => pack.type === type);
  const sales = packs.flatMap(({ sold }) => sold.map(({ from }) => from));
  // The shop never sold some types on their own.
  const days = sales.length > 0 ? sales : packs.map(({ from }) => from);
  return days.sort()[0];
}

/** What makes the pack different from the others of its type. Null if there is only one such pack. */
export function packPart({ id, type, sets, class: ofClass }: Pack, names: GameNames): string | null {
  // The set that came together with the pack. It is not in the pack.
  if (type === 'catch-up') return names.sets[id.slice('catch-up-'.length).toUpperCase().replaceAll('-', '_')].name;
  if (ofClass !== null) return names.classes[ofClass];
  if (typeof sets === 'string') return null;
  return sets.length === 1 ? names.sets[sets[0]].name : sets.map((set) => names.sets[set].short).join(', ');
}

export function packLabel(pack: Pack, names: GameNames, t: Messages): string {
  const part = packPart(pack, names);
  if (part === null) return t.packTypes[pack.type];
  return pack.type === 'expansion' ? part : `${t.packTypes[pack.type]}: ${part}`;
}
