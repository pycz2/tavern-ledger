// The packs of a list in groups by their type, the newest one of each type first.

import { asLabel, gameNames, t } from '../../i18n/index.ts';
import { packTypesOf } from '../../model/data.ts';
import type { Data, Pack } from '../../model/types.ts';
import { packPart } from '../packName.ts';

export function packOptions(data: Data, packs: Pack[]): { value: string; label: string; group?: string }[] {
  const newest = packs.toReversed();
  return packTypesOf(data).flatMap((type) => newest.filter((pack) => pack.type === type)).map((pack) => {
    const part = packPart(pack, gameNames.value, t.value);
    const ofType = asLabel(t.value.packTypes[pack.type]);
    return part === null ? { value: pack.id, label: ofType } : { value: pack.id, label: part, group: ofType };
  });
}
