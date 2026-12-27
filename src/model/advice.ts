// Which pack to open next: what the engine says about each kind, put in order and in the words of the page.

import { type Built, type BuildError, buildRequest, countedCopies, type Settings } from './buildRequest.ts';
import { currenciesOf, isCurrencyUsed, packsToBuy, packTypesOf, priceAt } from './data.ts';
import type { Advice, EngineCard, EngineRequest } from './engine.ts';
import { type Drawn, today } from './packRecord.ts';
import type { EngineRunner } from './runner.ts';
import type { Data, PackType, Quality } from './types.ts';

/** With so many trials the chances differ from the exact ones by about one percent. */
const TRIALS = 2000;
const SEED = 1n;

/** In the order of `EngineCard.owned`. */
const QUALITIES: Quality[] = ['normal', 'golden', 'signature'];

/** Kinds of packs that are so close to each other are equally good: nobody can tell them apart by so few trials. */
export const NEARLY = 0.97;

/**
 * Which packs to compare: those of the settings, or all packs of the shop by what they cost in a currency. The advice is
 * always for today.
 */
export type Scope = 'settings' | { currency: string };

export interface Offer {
  /** `Pack.id`. */
  id: string;
  /** Packs that the player already has. They cost nothing, so they come first. */
  own: number;
  /**
   * How much closer a pack brings the goal, as a part of what the best one of the list does. For the packs of the shop it
   * is the same money and not the same pack. All of them are 0 if none helps.
   */
  worth: number;
  /** What one pack costs if the player buys the largest bundle, as in `Bundle.price`. Null for the packs of the settings. */
  price: number | null;
  /** The next pack: the chance of a copy for the goal, and such copies and dust on average. */
  chance: number;
  copies: number;
  dust: number;
  /** Whether such a pack can have a copy for the goal at all. */
  hasCopies: boolean;
  /** Its regular copies do not count for a golden goal, but golden ones are cheaper to make from them. */
  hasUpgrades: boolean;
}

export interface GoalState {
  built: Built;
  missingCopies: number;
  /** With the dust for the copies that the mode gives up. */
  dust: number;
  /** For all missing copies, or for those that are enough for the percent of the goal. Null if they cannot be crafted. */
  craftCost: number | null;
}

export type Advised =
  | { kind: BuildError['kind'] }
  /** Nothing has to be opened any more. */
  | { kind: 'reached'; state: GoalState }
  /**
   * The best offer is the first one. `onlyDust` says that none of these packs has a missing card, but their dust brings
   * the goal closer, if only after many packs.
   */
  | { kind: 'open'; state: GoalState; offers: Offer[]; onlyDust: boolean };

export async function adviseOn(
  data: Data, runner: Pick<EngineRunner, 'advise'>, settings: Settings, scope: Scope, signal?: AbortSignal,
): Promise<Advised> {
  const requests = scope === 'settings' ? [settings] : shopOf(data, settings, scope.currency);
  const builts: Built[] = [];
  for (const request of requests) {
    const built = buildRequest(data, request, 'now');
    if (!('kind' in built)) builts.push(built);
    // The goal is the same for all of them.
    else if (scope === 'settings' || built.kind !== 'pack-not-available') return built;
  }
  if (builts.length === 0) return { kind: 'pack-not-available' };
  const advices = await Promise.all(builts.map(({ request }) => runner.advise(request, TRIALS, SEED, signal)));

  const [{ missingCopies, dust, craftCost, isReached }] = advices;
  const state = { built: builts[0], missingCopies, dust, craftCost };
  if (isReached) return { kind: 'reached', state };
  const offers = builts.flatMap((built, i) => offersOf(built, advices[i], scope !== 'settings'));
  const best = Math.max(...offers.map(({ worth }) => worth));
  return {
    kind: 'open',
    state,
    onlyDust: settings.dust !== 'off' && builts.every(({ onlyDust }) => onlyDust),
    offers: offers.map((offer) => ({ ...offer, worth: best > 0 ? Math.max(offer.worth, 0) / best : 0 }))
      .sort((a, b) => Number(isFree(b)) - Number(isFree(a)) || b.worth - a.worth),
  };
}

/** The player has such a pack, and it helps. */
function isFree({ own, worth }: Offer): boolean {
  return own > 0 && worth > 0;
}

/**
 * The offers that are as good as the first one, which is among them. Empty if none of the packs helps.
 */
export function bestOffers(offers: Offer[]): Offer[] {
  const [best] = offers;
  if (!best || best.worth === 0) return [];
  return offers.filter((offer) => isFree(offer) === isFree(best) && offer.worth >= NEARLY * best.worth);
}

/** The currencies that the shop takes today, if the price of any pack is known. */
export function currenciesOfShop(data: Data): string[] {
  return currenciesOf(data).filter((currency) =>
    isCurrencyUsed(data, currency, today(data).date) && packsWithPrice(data, currency).length > 0);
}

/** The types of packs that the shop sells for the currency today. */
function packsWithPrice(data: Data, currency: string): PackType[] {
  const { date } = today(data);
  return packTypesOf(data).filter((type) =>
    priceAt(data, { packType: type }, currency, date)?.bundles && packsToBuy(data, type, date).length > 0);
}

/** The settings for each of these types. */
function shopOf(data: Data, settings: Settings, currency: string): Settings[] {
  return packsWithPrice(data, currency)
    .map((mainPack) => ({ ...settings, mainPack, packClass: null, extraPacks: [], currencies: [currency] }));
}

/** `worth` is still in dust or copies, for a pack or for a unit of the currency. */
function offersOf({ request, packIds }: Built, { prospects }: Advice, isByPrice: boolean): Offer[] {
  return prospects.flatMap(({ stops, tries, helpful, copies, dust }, i) => {
    const bundles = isByPrice ? request.prices[0].bundles[i] : null;
    const price = bundles && Math.min(...bundles.map(({ price, packs }) => price / packs));
    // For this currency the shop does not sell the pack, or nobody knows the price.
    if (isByPrice && !price) return [];
    const perPack = Math.max(...stops.map(({ gain, packs }) => (packs === 0 ? 0 : gain / packs)));
    return [{
      id: packIds[i], own: request.packs[i].gift, worth: perPack / (price || 1), price,
      chance: helpful / tries, copies: copies / tries, dust: dust / tries, ...usesOf(request, i),
    }];
  });
}

/** What the copies in a pack are good for. */
function usesOf(request: EngineRequest, i: number): Pick<Offer, 'hasCopies' | 'hasUpgrades'> {
  const { packs, cards, goal, rules } = request;
  const { content } = packs[i];
  const inPack = content.kind === 'fixed' ? content.cards : content.slots.flat();
  const given = new Set<Quality>([content.kind === 'fixed' ? content.filler : 'normal', ...content.drops.map(({ quality }) => quality)]);
  const hasCopies = inPack.some((card) => QUALITIES.some((quality, q) =>
    given.has(quality) && cards[card].packQualities[q] && isNeeded(request, cards[card], quality)));
  return { hasCopies, hasUpgrades: !hasCopies && goal.quality === 'golden' && rules.goldenUpgrade && given.has('normal') };
}

/** Whether one more such copy of a card counts for the goal. */
function isNeeded({ goal, dust, rules }: EngineRequest, card: EngineCard, quality: Quality): boolean {
  const count = (more: number) => {
    const owned = card.owned.map((copies, q) => (QUALITIES[q] === quality ? copies + more : copies)) as EngineCard['owned'];
    return Math.min(countedCopies({ ...card, owned }, goal.quality, dust, rules), card.wanted);
  };
  return count(1) > count(0);
}

/** For each card of a pack whether the goal still needs it, one card after another. */
export function neededOf({ request, cardIds }: Built, drawn: Drawn[]): boolean[] {
  const owned = new Map(cardIds.map((id, i) =>
    [id, { ...request.cards[i], owned: request.cards[i].owned.slice() as EngineCard['owned'] }]));
  return drawn.map(({ id, quality }) => {
    const card = owned.get(id);
    if (!card) return false;
    const isGood = isNeeded(request, card, quality);
    card.owned[QUALITIES.indexOf(quality)] += 1;
    return isGood;
  });
}

/** Cards of the goal that the player lacks, with the number of copies. The most valuable ones come first. */
export function missingCards({ request, cardIds }: Built): { id: number; copies: number }[] {
  const { cards, goal, dust, rules } = request;
  const order = ['legendary', 'epic', 'rare', 'common'];
  return cards.map((card, i) => ({
    id: cardIds[i], rarity: card.rarity, copies: card.wanted - countedCopies(card, goal.quality, dust, rules),
  }))
    .filter(({ copies }) => copies > 0)
    .sort((a, b) => order.indexOf(a.rarity) - order.indexOf(b.rarity))
    .map(({ id, copies }) => ({ id, copies }));
}
