// Names for the estimates: records of the data files and one part of the model. The website explains them to the
// player.
//
// | Key                                                   | What is an estimate                            |
// |-------------------------------------------------------|------------------------------------------------|
// | `version:2026-03-17`                                  | the day of a version or what changed on it     |
// | `rules:2022-09-27`                                    | the rules since a day, or this day             |
// | `drops:normal:2022-09-27`                             | the odds of a kind of packs in these rules     |
// | `pack:golden-wild`                                    | when the pack existed or was on sale           |
// | `signature:36`                                        | that packs give this signature card since then |
// | `price:expansion:USD`                                 | the price of a type of packs in a currency     |
// | `price:NAXX:adventure:gold`, `price:TITANS:mini-set:USD` | the price of a set in a currency            |
// | `model:pity-curve`                                    | how a chance grows from pack to pack up to the |
// |                                                       | guaranteed card, see `pity.rs` of the engine   |
//
// The key of a price has no day: it means the price at the moment of the request.

import { momentOf, priceAt } from './data.ts';
import type { Data, Pack, PackType, PriceItem, RuleSet, SignatureCard, Version } from './types.ts';

/** Players found this shape of the curve in 2016, for legendary cards. Blizzard never described it. */
const PITY_CURVE_SOURCE =
  'https://www.reddit.com/r/hearthstone/comments/3zaeou/pity_timer_on_packs_opening_analysiskinda_proofed/';

export const estimateKey = {
  pityCurve: 'model:pity-curve',
  version: ({ id }: Version) => `version:${id}`,
  rules: ({ from }: RuleSet) => `rules:${from}`,
  drops: (table: keyof RuleSet['drops'], { from }: RuleSet) => `drops:${table}:${from}`,
  pack: ({ id }: Pack) => `pack:${id}`,
  signature: ({ id }: SignatureCard) => `signature:${id}`,
  price: (item: PriceItem, currency: string) =>
    `price:${'packType' in item ? item.packType : `${item.set}:${item.what}`}:${currency}`,
};

/**
 * Address of the page behind a key of `Built.estimates`. `version` and `when` are the ones of the request.
 * Null if there is no such estimate.
 */
export function estimateSource(data: Data, key: string, version: string, when: 'then' | 'now'): string | null {
  if (key === estimateKey.pityCurve) return PITY_CURVE_SOURCE;
  const [kind, name, ...rest] = key.split(':');
  const record = () => {
    switch (kind) {
      case 'version': return data.versions.find(({ id }) => id === name);
      case 'rules': return data.rules.find(({ from }) => from === name);
      case 'drops': return data.rules.find(({ from }) => from === rest[0])?.drops[name as keyof RuleSet['drops']];
      case 'pack': return data.packs.find(({ id }) => id === name);
      case 'signature': return data.signature.find(({ id }) => String(id) === name);
      case 'price': {
        const moment = momentOf(data, version, when);
        const item = rest.length === 1
          ? { packType: name as PackType }
          : { set: name, what: rest[0] as 'adventure' | 'mini-set' };
        return moment && priceAt(data, item, rest.at(-1)!, moment.date);
      }
    }
  };
  return record()?.source ?? null;
}
