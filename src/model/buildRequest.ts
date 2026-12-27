// Turns the settings of the player into a request for the engine, which knows no names and no dates.

import {
  cardsAt, coreCopiesAt, isInStandard, isOnSale, isSold, type Moment, momentOf, packsAt, packsToBuy, priceAt, rulesAt,
} from './data.ts';
import type { Bundle, DustMode, EngineCard, EngineRequest, PackContent, Waited } from './engine.ts';
import { estimateKey } from './estimates.ts';
import { groupBy } from './groupBy.ts';
import type {
  CardSpan, CatchUpTable, Data, DropTable, EngineRules, Pack, PackType, PriceItem, Quality, Rarity, SetInfo, Sourced,
} from './types.ts';

export interface Collection {
  /** Normal, golden, diamond and signature copies by the number of the card. */
  cards: Record<number, [number, number, number, number]>;
  dust: number;
  /** What the player recorded about the packs of today, by `Pack.id`. A collection from HSReplay does not have it. */
  packs?: Record<string, PackRecord>;
}

/** The pity timers of the packs of one kind. */
export interface PackRecord {
  /** Whether the bonus of the first ten packs is still to come. */
  isNew: boolean;
  /** By `timerKey`. A row that is not here has not been counted yet. */
  waited: Record<string, Waited>;
}

/** `legendary-golden`, for example. */
export function timerKey({ rarity, quality }: { rarity: Rarity; quality: Quality }): string {
  return `${rarity}-${quality}`;
}

/** The engine takes no more free packs of one kind. */
export const MOST_EXTRA_PACKS = 100_000;

export interface Settings {
  /** `Version.id`. */
  version: string;
  goal: {
    /** Without any set only the single cards of `cards` are in the goal. */
    sets: 'all' | 'standard' | string[];
    rarities: Rarity[];
    /** `NEUTRAL` is one of them. */
    classes: 'all' | string[];
    quality: 'any' | 'golden' | 'signature';
    /** From 1 to 100. The engine checks it. */
    percent: number;
    /**
     * Single cards that differ from what the filters above say, by the number of the card. 1 or 2: the goal needs at
     * least so many copies. 0: it leaves the card out. -1: one copy fewer than the filters say. So a card does not
     * come into the goal just because the player wanted fewer copies of it.
     */
    cards: Record<number, number>;
  };
  /** The packs that the player buys. */
  mainPack: PackType;
  /** Only for the type `class`. Null means the packs of all classes. */
  packClass: string | null;
  /** Packs that the player already has, by `Pack.id`. At most `MOST_EXTRA_PACKS` of each. */
  extraPacks: { id: string; count: number }[];
  dust: DustMode;
  /**
   * Whether the player buys whole adventures. If not, their cards can only be crafted, and only after the
   * adventure left Standard.
   */
  buyAdventures: boolean;
  /**
   * Whether the player buys whole mini-sets. If not, their cards come from the packs of the set. The cards of
   * Path of Arthas, which the shop sold like a mini-set, can then only be crafted.
   */
  buyMiniSets: boolean;
  /** Free copies from the Core set count as copies of the original cards. */
  countCore: boolean;
  collection: Collection | null;
  /** As in `Price.currency`. */
  currencies: string[];
}

/**
 * Why an item has no price in a currency. `not-sold`: the shop does not sell it for this currency. `unknown`: it
 * does, but no source with the price was found.
 */
export type NoPrice = 'not-sold' | 'unknown';

export interface Built {
  /** Its `prices` have null for every missing price. `unpricedPacks` tells the reason. */
  request: EngineRequest;
  /** Number of each card in `request.cards`. */
  cardIds: number[];
  /**
   * `Pack.id` of each pack in `request.packs`, each one once: first the extra packs, then the packs that the
   * player only buys.
   */
  packIds: string[];
  /**
   * Whether no pack for sale holds a missing card of the goal, so the player opens them only for dust. Also true
   * if the goal has no missing cards.
   */
  onlyDust: boolean;
  /** What the player buys whole, apart from the packs. `prices` are by currency, the numbers as in `Bundle.price`. */
  fixed: { set: string; what: 'adventure' | 'mini-set'; prices: Record<string, number | NoPrice> }[];
  /** For each card of `request.cards` how many of its normal copies come with these purchases. */
  boughtCopies: number[];
  /**
   * For each currency why some of the packs to buy have no price, null if all of them have one. This is the reason
   * for a null in `Summary.costs`. If some packs are not sold and others have an unknown price, it is `not-sold`.
   */
  unpricedPacks: Record<string, NoPrice | null>;
  /** Keys of the estimates behind this request, see `estimates.ts`. */
  estimates: string[];
  /** Cards of the collection that are unknown or did not exist yet. */
  skippedCards: number;
}

export type BuildError = { kind: 'empty-goal' | 'unknown-version' | 'pack-not-available' };

const GOAL_QUALITY = { any: 'normal', golden: 'golden', signature: 'signature' } as const;

/** The engine counts copies in one byte. */
const MOST_COPIES = 255;

/** For the engine any number of packs above 0 means that the bonus of the first ten packs is used up. */
const BONUS_IS_USED_UP = 10;

/** A card that exists at the moment of the request. */
interface Entry {
  span: CardSpan;
  /** So many copies the goal needs. */
  wanted: number;
  packQualities: EngineCard['packQualities'];
  /** Another set whose own packs hold the card too, see `SignatureCard.packSet`. */
  guestOf: string | null;
  /** Whether the player has a copy before all purchases. Gifts do not count, they come from no pack. */
  isCollected: boolean;
  owned: EngineCard['owned'];
  locked: number;
  /** How many of the normal copies in `owned` come with a whole set. */
  bought: number;
}

/** What the shop may sell whole. */
interface WholeSet {
  set: SetInfo;
  what: 'adventure' | 'mini-set';
  cards: Entry[];
}

/** A pack of the request. `slots` has one list for each set of a Catch-Up pack, and one for any other pack. */
interface Offer {
  pack: Pack;
  gift: number;
  forSale: boolean;
  slots: Entry[][];
  /** Whether the player has a card that shows that such packs were opened before. */
  isOpened: boolean;
  record: PackRecord | undefined;
}

/**
 * The request for the rules, packs and prices on the day of the version (`then`) or for the current ones
 * (`now`). The goal is made of the same cards in both cases.
 */
export function buildRequest(data: Data, s: Settings, when: 'then' | 'now'): Built | BuildError {
  const chosen = momentOf(data, s.version, 'then');
  const moment = momentOf(data, s.version, when);
  if (!chosen || !moment) return { kind: 'unknown-version' };
  const goal = goalCards(data, s.goal, chosen);
  if (goal.size === 0) return { kind: 'empty-goal' };

  const { date } = moment;
  const quality = GOAL_QUALITY[s.goal.quality];
  const rules = rulesAt(data, date);
  // The records that shape the request go through these three functions.
  const estimates = new Set<string>([estimateKey.pityCurve]);
  const use = (key: string, record: Sourced) => {
    if (record.estimate) estimates.add(key);
  };
  const bundlesOf = (item: PriceItem, currency: string): Bundle[] | NoPrice => {
    const price = priceAt(data, item, currency, date);
    if (!price) return 'not-sold';
    if (!price.bundles) return 'unknown';
    use(estimateKey.price(item, currency), price);
    return price.bundles;
  };
  const useSignature = ({ span, packQualities }: Entry) => {
    const record = packQualities[2] && data.signature.find(({ id }) => id === span.id);
    if (record) use(estimateKey.signature(record), record);
  };
  for (const { version } of [chosen, moment]) use(estimateKey.version(data.versions[version]), data.versions[version]);
  use(estimateKey.rules(rules), rules);

  const sets = new Map(data.sets.map((set) => [set.id, set]));
  const entries = cardEntries(data, s, moment, goal);

  const wholeSets = buyWholeSets(data, s, date, rules.rules, entries);
  const bought = new Set(wholeSets.flatMap(({ cards }) => cards));
  const fixed = wholeSets.map(({ set: { id: set }, what }) => {
    const prices = s.currencies.map((currency) => {
      const bundles = bundlesOf({ set, what }, currency);
      return [currency, typeof bundles === 'string' ? bundles : bundles[0].price];
    });
    return { set, what, prices: Object.fromEntries(prices) };
  });

  const helps = (entry: Entry) =>
    countedCopies(entry, quality, s.dust, rules.rules) < entry.wanted
    // A card that comes only as a signature copy does not help with a golden goal.
    && (quality === 'normal' || entry.packQualities[quality === 'golden' ? 1 : 2]);
  const offers = offeredPacks(data, s, date, entries, helps);
  if (!offers) return { kind: 'pack-not-available' };

  // The mode `outside-goal` needs the cards outside the goal too.
  const inPacks = new Set(offers.flatMap(({ slots }) => slots.flat()));
  const listed = entries.filter((entry) =>
    entry.wanted > 0 || entry.isCollected || bought.has(entry) || inPacks.has(entry));
  const positions = new Map(listed.map((entry, position) => [entry, position]));

  const packs: EngineRequest['packs'] = [];
  for (const { pack, gift, forSale, slots, isOpened, record } of offers) {
    const table = rules.drops[pack.drops];
    if (!table) return { kind: 'pack-not-available' };
    use(estimateKey.pack(pack), pack);
    use(estimateKey.drops(pack.drops, rules), table);
    const content = contentOf(pack, table, slots, positions);
    if (content.drops.some((drop) => drop.quality === 'signature')) slots.flat().forEach(useSignature);
    const isBonusUsed = record ? !record.isNew : isOpened;
    packs.push({
      content, gift, forSale, openedBefore: isBonusUsed ? BONUS_IS_USED_UP : 0,
      ...(record && { waited: content.drops.map((drop) => record.waited[timerKey(drop)] ?? { count: 0, isExact: record.isNew }) }),
    });
  }

  // For each currency the bundles of each pack to buy, null for the others.
  const packPrices = s.currencies.map((currency) => offers.map(({ pack, forSale }) => {
    if (!forSale) return null;
    return isSold(pack, date, currency) ? bundlesOf({ packType: pack.type }, currency) : 'not-sold';
  }));
  if (quality === 'signature') entries.filter(({ wanted }) => wanted > 0).forEach(useSignature);

  return {
    request: {
      cards: listed.map((entry) => ({
        rarity: entry.span.rarity,
        wanted: entry.wanted,
        craftable: isCraftable(entry, quality, sets.get(entry.span.set)!, date),
        packQualities: entry.packQualities,
        owned: entry.owned,
        locked: entry.locked,
      })),
      packs,
      rules: rules.rules,
      goal: { quality, percent: s.goal.percent },
      dust: s.dust,
      startingDust: s.collection?.dust ?? 0,
      prices: packPrices.map((prices) =>
        ({ bundles: prices.map((bundles) => (typeof bundles === 'string' ? null : bundles)) })),
    },
    cardIds: listed.map(({ span }) => span.id),
    packIds: offers.map(({ pack }) => pack.id),
    onlyDust: !offers.some(({ forSale, slots }) => forSale && slots.flat().some(helps)),
    fixed,
    boughtCopies: listed.map(({ bought }) => bought),
    unpricedPacks: Object.fromEntries(s.currencies.map((currency, i) => [currency, missingPrice(packPrices[i])])),
    estimates: [...estimates],
    skippedCards: countSkipped(data, s.collection, entries),
  };
}

/** Why several items together have no price, null if every one of them has it. */
export function missingPrice(prices: unknown[]): NoPrice | null {
  return (['not-sold', 'unknown'] as const).find((reason) => prices.includes(reason)) ?? null;
}

/** The cards that the goal can ask for in this quality. `chosen` is the first day of the version in the settings. */
export function cardsForGoals(data: Data, quality: Settings['goal']['quality'], chosen: Moment): CardSpan[] {
  const others = new Set(data.sets.filter(({ kind }) => kind === 'free' || kind === 'reward').map(({ id }) => id));
  const signatures = new Set(data.signature.filter(({ from }) => from <= chosen.date).map(({ id }) => id));
  const comesIn = (card: CardSpan) =>
    (quality === 'signature' ? signatures.has(card.id) : !isGift(card, GOAL_QUALITY[quality]));
  // The goal is the same for `now`, so it leaves out the one card that the game does not have any more.
  const existing = new Set(cardsAt(data, data.versions.length - 1).map(({ id }) => id));
  return cardsAt(data, chosen.version).filter((card) => !others.has(card.set) && comesIn(card) && existing.has(card.id));
}

/** How many copies of each card the goal needs, by the number of the card. `chosen` is as in `cardsForGoals`. */
export function goalCards(data: Data, goal: Settings['goal'], chosen: Moment): Map<number, number> {
  const { sets, rarities, classes } = goal;
  const isChosen = (set: SetInfo) =>
    sets === 'all' || (sets === 'standard' ? isInStandard(set, chosen.date) : sets.includes(set.id));
  const chosenSets = new Set(data.sets.filter(isChosen).map(({ id }) => id));
  const wanted = (card: CardSpan) => {
    const isUsual = chosenSets.has(card.set) && rarities.includes(card.rarity)
      && (classes === 'all' || card.classes.some((name) => classes.includes(name)));
    const usual = isUsual ? playset(card) : 0;
    const change = goal.cards[card.id];
    if (change === undefined) return usual;
    return change > 0 ? Math.min(Math.max(change, usual), playset(card)) : change === 0 ? 0 : usual + change;
  };
  return new Map(cardsForGoals(data, goal.quality, chosen)
    .map((card): [number, number] => [card.id, wanted(card)])
    .filter(([, copies]) => copies > 0));
}

/** All cards at the moment of the request with the copies that the player has. */
function cardEntries(data: Data, s: Settings, { version, date }: Moment, goal: Map<number, number>): Entry[] {
  const signatures = new Map(data.signature.filter(({ from }) => from <= date).map((card) => [card.id, card]));
  const core = s.countCore ? coreCopiesAt(data, version) : new Set<number>();
  return cardsAt(data, version).map((span) => {
    const signature = signatures.get(span.id);
    const packQualities: Entry['packQualities'] = [
      !span.noPack && !isGift(span, 'normal'),
      !span.noPack && !isGift(span, 'golden'),
      signature !== undefined && (!span.noPack || signature.packSet !== undefined),
    ];
    // Caverns of Time packs give only the signature copy of a guest, but for the engine a card has the same
    // copies in all packs. That is right for the cards of adventures, which no other pack has. It does no harm
    // in a signature goal, where the other copies do not count. In all other goals these packs go without the
    // guests that have packs of their own.
    const isGuest = span.noPack || s.goal.quality === 'signature';

    const [normal, golden, diamond, signed] = s.collection?.cards[span.id] ?? [0, 0, 0, 0];
    // Diamond copies and gifts give no dust.
    const giftNormal = isGift(span, 'normal') ? normal : 0;
    const giftGolden = isGift(span, 'golden') ? golden : 0;
    const free = core.has(span.id) ? playset(span) : 0;
    const wanted = goal.get(span.id) ?? 0;
    // These copies do not count for a golden or signature goal. The engine would still take them for a part of
    // the playset and dust the normal copies, which are worth more as a part of the golden ones.
    const canLock = wanted === 0 || s.goal.quality === 'any';
    return {
      span,
      wanted,
      packQualities,
      guestOf: (isGuest && signature?.packSet) || null,
      isCollected: normal - giftNormal + golden - giftGolden + diamond + signed > 0,
      owned: [limited(normal - giftNormal), limited(golden - giftGolden), limited(signed)],
      locked: canLock ? limited(diamond + giftNormal + giftGolden + free) : 0,
      bought: 0,
    };
  });
}

/** Copies of a card that count for the goal. There can be more of them than the goal needs. */
export function countedCopies(
  { owned, locked }: Pick<EngineCard, 'owned' | 'locked'>, quality: Quality, dust: DustMode, rules: EngineRules,
): number {
  const [normal, golden, signature] = owned;
  if (quality === 'golden') return golden;
  if (quality === 'signature') return signature;
  // These modes dust the golden and signature copies at the start, even if the goal needs them.
  const dustsPremium = dust === 'extras-and-premium' || dust === 'outside-goal';
  const kept = (dustsPremium ? 0 : golden) + (dustsPremium && rules.signatureDust ? 0 : signature);
  return normal + kept + locked;
}

/**
 * Buys whole sets one after another, in the order of `data.sets`, until the goal is reached. Skips the ones that
 * do not help. Adds their copies to the entries and returns what was bought.
 */
function buyWholeSets(data: Data, s: Settings, date: string, rules: EngineRules, entries: Entry[]): WholeSet[] {
  const quality = GOAL_QUALITY[s.goal.quality];
  const inGoal = entries.filter(({ wanted }) => wanted > 0);
  const goalCopies = inGoal.reduce((sum, { wanted }) => sum + wanted, 0);
  // The engine counts and rounds in the same way.
  const neededCopies = Math.max(1, Math.ceil(goalCopies * s.goal.percent / 100));
  const missing = (entry: Entry) => Math.max(entry.wanted - countedCopies(entry, quality, s.dust, rules), 0);
  const isReached = () => goalCopies - inGoal.reduce((sum, entry) => sum + missing(entry), 0) >= neededCopies;

  const bought: WholeSet[] = [];
  for (const wholeSet of wholeSetsOf(data, s, entries)) {
    if (isReached()) break;
    const { set, what, cards } = wholeSet;
    const helps = cards.some((entry) => missing(entry) > 0
      && entry.owned[0] < usefulCopies(entry, set, s, rules, date));
    if (!helps || !isOnSale(data, { set: set.id, what }, date)) continue;
    for (const entry of cards) {
      entry.bought = Math.max(playset(entry.span) - entry.owned[0], 0);
      entry.owned[0] += entry.bought;
    }
    bought.push(wholeSet);
  }
  return bought;
}

/** The whole sets that the player wants to buy. Whether they are on sale is another question. */
function wholeSetsOf(data: Data, { buyAdventures, buyMiniSets }: Settings, entries: Entry[]): WholeSet[] {
  const bySet = groupBy(entries, ({ span }) => span.set);
  return data.sets.flatMap((set): WholeSet[] => {
    const cards = bySet.get(set.id) ?? [];
    if (set.kind === 'adventure') return buyAdventures ? [{ set, what: 'adventure', cards }] : [];
    if (!buyMiniSets) return [];
    // Path of Arthas has no mini-set. The shop sold the whole set like one.
    return [{ set, what: 'mini-set', cards: set.miniSetReleased ? cards.filter(({ span }) => span.mini) : cards }];
  });
}

/** How many normal copies of a card help with the goal. A whole set brings no other copies. */
function usefulCopies({ wanted }: Entry, set: SetInfo, s: Settings, rules: EngineRules, date: string): number {
  if (s.goal.quality === 'any') return wanted;
  // Normal copies help only to craft golden ones. Nobody can craft a signature copy.
  const hasDust = s.dust !== 'off' || (s.collection !== null && s.collection.dust > 0);
  if (s.goal.quality === 'signature' || !hasDust) return 0;
  if (rules.goldenUpgrade) return wanted;
  return isUnlockedByPurchase(set, date) ? 1 : 0;
}

/**
 * The extra packs and the packs to buy. Of these only the ones where `helps` is true for a card, or all if
 * there are none: they still give dust. A pack that is both comes once, because its bought packs go on where
 * the free ones stopped: the first ten packs guarantee a legendary card only once. Null if a pack is not
 * available.
 */
function offeredPacks(
  data: Data, s: Settings, date: string, entries: Entry[], helps: (entry: Entry) => boolean,
): Offer[] | null {
  const inPacks = entries.filter(({ packQualities }) => packQualities.includes(true));
  const ofSet = groupBy(inPacks.filter(({ span }) => !span.noPack), ({ span }) => span.set);
  const guestsOf = groupBy(inPacks, ({ guestOf }) => guestOf);
  const contents = (pack: Pack): Pick<Offer, 'slots' | 'isOpened'> => {
    const fits = ({ span, packQualities }: Entry) =>
      (pack.class === null || span.classes.includes(pack.class))
      // The engine counts every card of a slot when it looks how much of the set is collected.
      && (pack.type !== 'catch-up' || packQualities[0]);
    const sets = setsOf(data, pack, date);
    const own = sets.map((set) => (ofSet.get(set) ?? []).filter(fits));
    // Wild packs hold Caverns of Time too, but not its guests.
    const guests = Array.isArray(pack.sets) ? sets.flatMap((set) => guestsOf.get(set) ?? []).filter(fits) : [];
    return {
      slots: pack.type === 'catch-up' ? own : [[...own.flat(), ...guests]],
      // A guest shows nothing: the player got it from another pack or from an adventure.
      isOpened: own.flat().some(({ isCollected }) => isCollected),
    };
  };

  const available = packsAt(data, date);
  // The settings can name a pack twice.
  const gifts = new Map<Pack, number>();
  for (const { id, count } of s.extraPacks) {
    const pack = available.find((pack) => pack.id === id);
    if (!pack) return null;
    gifts.set(pack, (gifts.get(pack) ?? 0) + count);
  }

  const main = packsToBuy(data, s.mainPack, date)
    .filter((pack) => pack.type !== 'class' || s.packClass === null || pack.class === s.packClass);
  if (main.length === 0) return null;
  const helpful = main.filter((pack) => contents(pack).slots.flat().some(helps));

  const toBuy = new Set(helpful.length > 0 ? helpful : main);
  const extra = [...gifts.keys()].filter((pack) => gifts.get(pack) !== 0);
  return [...new Set([...extra, ...toBuy])].map((pack) =>
    ({ pack, gift: gifts.get(pack) ?? 0, forSale: toBuy.has(pack), record: s.collection?.packs?.[pack.id], ...contents(pack) }));
}

/** The sets that a pack holds on a day. */
export function setsOf(data: Data, { sets, joined = [] }: Pack, date: string): string[] {
  if (Array.isArray(sets)) return sets;
  const ofTheFormat = data.sets.filter((set) =>
    set.kind === 'pack' && set.released <= date && isInStandard(set, date) === (sets === 'standard'));
  return [...ofTheFormat.map(({ id }) => id), ...joined.filter(({ from }) => from <= date).map(({ set }) => set)];
}

function contentOf(
  pack: Pack, table: DropTable | CatchUpTable, slots: Entry[][], positions: Map<Entry, number>,
): PackContent {
  const numbers = slots.map((entries) => entries.map((entry) => positions.get(entry)!));
  const { rareShare } = table;
  if ('slotSizes' in table) {
    const size = table.slotSizes.find(({ sets }) => sets === slots.length);
    if (!size) throw new RangeError(`no slot sizes for the ${slots.length} sets of the pack ${pack.id}`);
    const { cap, base, slope } = size;
    return { kind: 'catch-up', slots: numbers, drops: table.drops, cap, base, slope, rareShare };
  }
  // The odds have a row for signature cards, but not every set has such cards.
  const hasSignatures = slots.flat().some(({ packQualities }) => packQualities[2]);
  const drops = hasSignatures ? table.drops : table.drops.filter((drop) => drop.quality !== 'signature');
  return { kind: 'fixed', cards: numbers.flat(), drops, filler: pack.drops === 'normal' ? 'normal' : 'golden', rareShare };
}

/** Whether the player can craft the copy that the goal asks for. */
function isCraftable({ span, owned }: Entry, quality: Quality, set: SetInfo, date: string): boolean {
  if (quality === 'signature' || isGift(span, quality)) return false;
  return !isUnlockedByPurchase(set, date) || owned[0] > 0;
}

/** While an adventure is in Standard, the player can craft a card only after getting it from the adventure. */
function isUnlockedByPurchase(set: SetInfo, date: string): boolean {
  return set.kind === 'adventure' && isInStandard(set, date);
}

/** Cards of the collection that are not in the request because nobody knows them at its moment. */
function countSkipped(data: Data, collection: Collection | null, entries: Entry[]): number {
  if (!collection) return 0;
  const free = new Set(data.sets.filter(({ kind }) => kind === 'free' || kind === 'reward').map(({ id }) => id));
  const known = new Set([
    ...entries.map(({ span }) => span.id),
    ...data.core.map(({ core }) => core),
    ...data.cards.filter(({ set }) => free.has(set)).map(({ id }) => id),
  ]);
  return Object.entries(collection.cards)
    .filter(([id, copies]) => copies.some((count) => count > 0) && !known.has(Number(id)))
    .length;
}

function isGift({ gift }: CardSpan, quality: 'normal' | 'golden'): boolean {
  return gift === 'both' || gift === quality;
}

/** Copies that fit in a deck, which is also what a goal usually asks for. */
export function playset({ rarity }: { rarity: Rarity }): number {
  return rarity === 'legendary' ? 1 : 2;
}

function limited(copies: number): number {
  return Math.min(copies, MOST_COPIES);
}
