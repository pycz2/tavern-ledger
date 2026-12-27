// The cards that packs give in signature quality, and since when.

import type { CardSpan, SignatureCard, Version } from '../../src/model/types.ts';

/** The first set with signature cards came on this day. */
const FIRST_SIGNATURE = '2022-12-06';

/**
 * Old cards of other sets whose signature copies come from the packs of Caverns of Time too. The list is on
 * https://hearthstone.wiki.gg/wiki/Caverns_of_Time, and Blizzard counts 15 cards as well:
 * https://hearthstone.blizzard.com/en-us/news/23987538/come-explore-the-caverns-of-time
 */
const CAVERNS_OF_TIME = [
  36, 890, 1914, 2883, 2948, 2949, 2951, 38312, 38496, 38505, 38857, 40408, 40465, 40596, 40703,
];

/**
 * Cards that got a signature copy after their release, and cards for which the builds do not show it on
 * the day of the release. No page states the day for each card. Except for the mini-set of Perils in
 * Paradise, the builds show the copies for the first time in the last build before the set of that day.
 */
const LATE_SIGNATURES: Record<string, number[]> = {
  // Caverns of Time.
  '2023-08-31': CAVERNS_OF_TIME,
  // Perils in Paradise.
  '2024-07-23': [47693, 48158],
  // The mini-set of Perils in Paradise, see the note.
  '2024-09-10': [110765, 110965],
  // The Great Dark Beyond.
  '2024-11-05': [338, 559, 2736, 40323, 47211, 52119],
};

const PAGE = 'https://us.battle.net/support/en/article/32545';

/** Doubts about some cards. All these cards are estimates. */
const NOTES: { ids: number[]; note: string }[] = [
  {
    // Reno, Finley, Brann, Elise, Sheriff Barrelbrim, Li'Na, Marin and Gnomelia. Blizzard counts 15 signature
    // cards for Caverns of Time, 11 for Showdown in the Badlands and 9 for Whizbang's Workshop. That is right
    // only with the first six of these cards.
    ids: [2883, 2948, 2949, 2951, 100641, 104977, 106682, 109169],
    note: 'The text in the game says that packs give the signature copy. ' +
      `Blizzard's page of 29 April 2025 says that they do not: https://web.archive.org/web/20250429185730/${PAGE}`,
  },
  {
    // Turbulus and Portalmancer Skyla.
    ids: [110765, 110965],
    note: 'The day is that of the mini-set. Blizzard counted 18 signature cards of Perils in Paradise on 14 August 2024 ' +
      `and 20 on 3 October 2024: https://web.archive.org/web/20241003005951/${PAGE}`,
  },
];

const lateDays = new Map(Object.entries(LATE_SIGNATURES).flatMap(([day, ids]) => ids.map((id) => [id, day] as const)));
const notes = new Map(NOTES.flatMap(({ ids, note }) => ids.map((id) => [id, note] as const)));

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
    const note = notes.get(id);
    if (!late && released < FIRST_SIGNATURE) {
      throw new Error(`${name} (${id}) got a signature copy after its release: add the day to LATE_SIGNATURES`);
    }
    const estimate = late !== undefined || note !== undefined;
    result.push({
      id,
      from: late ?? released,
      ...(CAVERNS_OF_TIME.includes(id) && { packSet: 'WONDERS' }),
      source: wikiPage(name),
      estimate,
      ...(note !== undefined && { note }),
    });
  }
  return result.sort((a, b) => a.id - b.id);
}

function wikiPage(name: string): string {
  const title = encodeURIComponent(name.replaceAll(' ', '_')).replaceAll('%2C', ',').replaceAll("'", '%27');
  return `https://hearthstone.wiki.gg/wiki/${title}`;
}
