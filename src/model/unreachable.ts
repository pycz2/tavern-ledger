// Which cards stand in the way of a goal that cannot be reached.

import { type Built, countedCopies, playset } from './buildRequest.ts';
import type { EngineCard, PackContent } from './engine.ts';
import type { Quality } from './types.ts';

const QUALITIES: Quality[] = ['normal', 'golden', 'signature'];

/**
 * Numbers of the goal cards that the player misses and that neither the packs on sale nor dust can give. Free packs
 * do not count, because there may be too few of them. Neither does the dust that the player has from the start, if
 * dust is off. Whether the goal can be reached without these cards is for the engine to say: it depends on the percent.
 */
export function cardsOutOfReach({ request, cardIds }: Built): number[] {
  const { cards, packs, rules, goal, dust } = request;
  const onSale = packs.filter(({ forSale }) => forSale).map(({ content }) => {
    const positions = content.kind === 'fixed' ? content.cards : content.slots.flat();
    // A normal copy of the player turns into another card of its rarity when a better copy of the same card comes.
    const isRerolled = (card: EngineCard) => rules.reroll && card.owned[0] > 0
      && (gives(content, card, 'golden') || gives(content, card, 'signature'));
    const rerolled = positions.map((position) => cards[position]).filter(isRerolled).map(({ rarity }) => rarity);
    return { content, positions: new Set(positions), rerolled: new Set(rerolled) };
  });
  const canCome = (card: EngineCard, position: number) => onSale.some(({ content, positions, rerolled }) => {
    if (!positions.has(position)) return false;
    if (goal.quality !== 'normal') return gives(content, card, goal.quality);
    return QUALITIES.some((quality) => gives(content, card, quality))
      || (card.packQualities[0] && rerolled.has(card.rarity));
  });

  return cardIds.filter((_, position) => {
    const card = cards[position];
    const isMissing = card.inGoal && countedCopies(card, goal.quality, dust, rules) < playset(card);
    return isMissing && (dust === 'off' || !card.craftable) && !canCome(card, position);
  });
}

/** The largest whole percent of the goal without the cards of `cardsOutOfReach`. Null if nothing is left. */
export function percentInReach(built: Built): number | null {
  const { cards, rules, goal, dust } = built.request;
  const outOfReach = new Set(cardsOutOfReach(built));
  let copies = 0;
  let missing = 0;
  cards.forEach((card, position) => {
    if (!card.inGoal) return;
    copies += playset(card);
    if (outOfReach.has(built.cardIds[position])) {
      missing += playset(card) - countedCopies(card, goal.quality, dust, rules);
    }
  });
  return Math.floor(100 * (copies - missing) / copies) || null;
}

/** Whether a pack that holds the card can give a copy of this quality. */
function gives(content: PackContent, { rarity, packQualities }: EngineCard, quality: Quality): boolean {
  if (!packQualities[QUALITIES.indexOf(quality)]) return false;
  // The cards of a pack that no row of the odds gives are common or rare.
  const filler = content.kind === 'fixed' ? content.filler : 'normal';
  return content.drops.some((drop) => drop.rarity === rarity && drop.quality === quality)
    || (filler === quality && (rarity === 'common' || rarity === 'rare'));
}
