// What a pack is called on the page.

import type { Messages } from '../i18n/index.ts';
import type { GameNames } from '../model/names.ts';
import type { Pack } from '../model/types.ts';

/** `names` and `t` have to be in the same language. */
export function packName({ id, type, sets, class: ofClass }: Pack, names: GameNames, t: Messages): string {
  const texts = t.packNames;
  const setName = (set: string) => names.sets[set].name;
  switch (type) {
    case 'expansion': return setName(sets[0]);
    case 'signature': return texts.signature(setName(sets[0]));
    case 'year': return yearName(id, t);
    // The packs of a year hold its three sets.
    case 'golden': return texts.golden(sets.length > 1 ? yearName(id, t) : setName(sets[0]));
    case 'class': return texts.class(names.classes[ofClass!]);
    // Its id names the set that the pack came with. The cards of that set are not in the pack.
    case 'catch-up': return texts['catch-up'](setName(id.slice('catch-up-'.length).toUpperCase().replaceAll('-', '_')));
    default: return texts[type];
  }
}

/** The id of the pack ends with the animal of the year: `golden-year-of-the-raptor`. */
function yearName(id: string, t: Messages): string {
  return t.packNames.years[id.slice(id.lastIndexOf('-') + 1)];
}
