// Finds the stays of old cards in the Core set, whose free copies replace the originals.

import { cardsAt } from '../../src/model/data.ts';
import type { CardSpan, CoreSpan, Version } from '../../src/model/types.ts';
import { CORE_CORRECTIONS, type SetCorrection } from './corrections.ts';
import type { Patch, RawCard } from './fetch.ts';
import { nearestVersion } from './timeline.ts';

/** First build with the Core set. Before it the id CORE was the Basic set. See https://hearthstone.wiki.gg/wiki/Core_set */
const FIRST_BUILD = 77662;

export interface CoreHistory {
  /** By number of the original and then by time. */
  spans: CoreSpan[];
  /** Names of the Core cards that never had an original in `cards` while they were in Core. */
  withoutOriginal: string[];
}

/**
 * Compares the Core set of the versions. `builds` has the card data of each patch.
 *
 * Core also changes while a version lasts. The last build of the version counts for the whole
 * version, so a card that left Core in the middle is not in Core from the start.
 */
export function coreSpans(
  patches: Patch[], builds: RawCard[][], cards: CardSpan[], versions: Version[], corrections: SetCorrection[] = CORE_CORRECTIONS,
): CoreHistory {
  const originalOf = findOriginals(patches, builds, cards);
  const nearest = patches.map(({ date }) => nearestVersion(versions, date));
  const spans: CoreSpan[] = [];
  const unmatched = new Map<number, string>();
  const matched = new Set<number>();
  let open = new Map<number, CoreSpan>();

  versions.forEach((_, version) => {
    const last = nearest.findLastIndex((of) => of <= version);
    if (last < 0 || patches[last].build < FIRST_BUILD) return;
    const known = new Set(cardsAt({ cards }, version).map(({ id }) => id));
    const now = new Map<number, CoreSpan>();
    for (const copy of coreCards(patches[last], builds[last], corrections)) {
      const id = originalOf(copy);
      // A card that was made for Core gets a Legacy version only when it leaves Core.
      if (id === undefined || !known.has(id)) {
        unmatched.set(copy.id!, copy.name);
        continue;
      }
      if (now.has(id)) throw new Error(`card ${id} has two Core copies in the build ${patches[last].build}`);
      matched.add(copy.id!);
      const before = open.get(id);
      const span = before?.core === copy.id ? before : { id, core: copy.id!, from: version, to: null };
      if (span !== before) spans.push(span);
      now.set(id, span);
    }
    for (const [id, span] of open) if (now.get(id) !== span) span.to = version - 1;
    open = now;
  });

  return {
    spans: spans.sort((a, b) => a.id - b.id || a.from - b.from),
    withoutOriginal: [...unmatched].filter(([id]) => !matched.has(id)).map(([, name]) => name).sort(),
  };
}

function coreCards({ build }: Patch, cards: RawCard[], corrections: SetCorrection[]): RawCard[] {
  const wrong = corrections.filter(({ builds: [first, last] }) => first <= build && build <= last);
  return cards.filter((card) => card.set === 'CORE' && !wrong.some((correction) => card.id! in correction.cards));
}

/**
 * The original has the text id without the prefix: EX1_066 for CORE_EX1_066. The name must be the
 * same too, because CORE_EDR_001 and EDR_001 are different cards. A few copies have an unusual
 * text id, for example CORE_FIX_SW_084; the name alone decides for them.
 */
function findOriginals(patches: Patch[], builds: RawCard[][], cards: CardSpan[]): (copy: RawCard) => number | undefined {
  const ids = new Set(cards.map(({ id }) => id));
  const byCode = new Map<string, RawCard>();
  builds.forEach((build, index) => {
    if (patches[index].build < FIRST_BUILD) return;
    for (const card of build) if (card.set !== 'CORE' && ids.has(card.id!)) byCode.set(card.code, card);
  });
  const byName = Map.groupBy(byCode.values(), ({ name }) => name);

  return ({ code, name }) => {
    const sameCode = byCode.get(code.replace(/^CORE_/i, ''));
    if (sameCode?.name === name) return sameCode.id!;
    const sameName = byName.get(name) ?? [];
    if (sameName.length > 1) throw new Error(`${name} (${code}) has more than one possible original`);
    return sameName[0]?.id ?? undefined;
  };
}
