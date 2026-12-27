// The cards that packs give in signature quality, and since when.

import type { CardSpan, SignatureCard, Version } from '../../src/model/types.ts';

/** The first set with signature cards came on this day. */
const FIRST_SIGNATURE = '2022-12-06';

/**
 * Old cards that got a signature copy long after their release. No page states the day for each
 * card. The builds show the copies for the first time in the last build before the set of that day.
 */
const LATE_SIGNATURES: Record<string, number[]> = {
  // Caverns of Time. The packs of this set can give all of them.
  '2023-08-31': [
    36, 890, 1914, 2883, 2948, 2949, 2951, 38312, 38496, 38505, 38857, 40408, 40465, 40596, 40703,
  ],
  // Perils in Paradise.
  '2024-07-23': [47693, 48158],
  // The Great Dark Beyond.
  '2024-11-05': [338, 559, 2736, 40323, 47211, 52119, 110765, 110965],
};

const lateDays = new Map(Object.entries(LATE_SIGNATURES).flatMap(([day, ids]) => ids.map((id) => [id, day] as const)));

/**
 * `names` has the numbers and the names of the cards from the wiki. It has the Core copies too, and
 * they are left out: `cards` has only the originals.
 */
export function signatureCards(names: Map<number, string>, cards: CardSpan[], versions: Version[]): SignatureCard[] {
  const spans = Map.groupBy(cards, ({ id }) => id);
  const result: SignatureCard[] = [];
  for (const [id, name] of names) {
    if (!spans.has(id)) continue;
    const released = versions[Math.min(...spans.get(id)!.map(({ from }) => from))].date;
    const late = lateDays.get(id);
    if (!late && released < FIRST_SIGNATURE) {
      throw new Error(`${name} (${id}) got a signature copy after its release: add the day to LATE_SIGNATURES`);
    }
    result.push({ id, from: late ?? released, source: wikiPage(name), estimate: late !== undefined });
  }
  return result.sort((a, b) => a.id - b.id);
}

function wikiPage(name: string): string {
  const title = encodeURIComponent(name.replaceAll(' ', '_')).replaceAll('%2C', ',').replaceAll("'", '%27');
  return `https://hearthstone.wiki.gg/wiki/${title}`;
}
